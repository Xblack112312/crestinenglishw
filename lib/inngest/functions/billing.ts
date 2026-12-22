import { Resend } from "resend";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";

import { inngest } from "@/lib/inngest/client";
import { connectToDatabase } from "@/lib/database";
import {
  deadlineSkipReason,
  invoiceBelongsToEnrollment,
  shouldMoveReminderToManualReview,
} from "@/lib/billing/renewal-guards";

import { decryptPaymobToken } from "@/lib/paymob-token-crypto";

import Payment from "@/models/Payment";
import SavedPaymentMethod from "@/models/SavedPaymentMethod";

import BillingInvoice from "@/models/BillingInvoice";
import Enrollment from "@/models/Enrollment";
import User from "@/models/User";
import Course from "@/models/Course";
import { createAndScheduleNextBillingInvoice } from "@/lib/schedule-next-invoice";

type BillingEventData = {
  invoiceId: string;
  periodVersion: number;
};

type MitChargeEventData = BillingEventData & {
  attemptNumber: number;
};

type MitChargeClaim =
  | {
      kind: "claimed";
      paymentId: string;
      claimToken: string;
      savedPaymentMethodId: string;
      phoneNumber: string;
      studentName: string;
      studentEmail: string;
      courseTitle: string;
      courseDescription: string;
      userId: string;
      enrollmentId: string;
      courseId: string;
      checkoutReference: string;
      amountMinor: number;
      currency: string;
    }
  | {
      kind: "skipped";
      reason: string;
    };

function createInitialMitChargeClaim(): MitChargeClaim {
  return {
    kind: "skipped",
    reason: "claim-not-acquired",
  };
}

const MIT_CLAIM_LEASE_MS = 5 * 60 * 1000;
const MIT_REQUEST_TIMEOUT_MS = 20_000;
const PAYMOB_TEST_MOTO_INTEGRATION_ID = 6078022;

// One initial charge attempt plus two retries.
const MAX_MIT_CHARGE_ATTEMPTS = 3;

function isValidMitChargeEventData(
  value: unknown,
): value is MitChargeEventData {
  if (typeof value !== "object" || value === null) return false;

  const data = value as Record<string, unknown>;

  return (
    typeof data.invoiceId === "string" &&
    /^[a-f\d]{24}$/i.test(data.invoiceId) &&
    typeof data.periodVersion === "number" &&
    Number.isSafeInteger(data.periodVersion) &&
    data.periodVersion >= 1 &&
    typeof data.attemptNumber === "number" &&
    Number.isSafeInteger(data.attemptNumber) &&
    data.attemptNumber >= 1
  );
}

function getMitNameParts(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const firstName = parts.shift() || "Student";

  return {
    firstName,
    lastName: parts.join(" ") || firstName,
  };
}

function getMitRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`Missing environment variable: ${name}`);
  }

  return value;
}

function readProviderId(value: unknown): string | null {
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }

  return null;
}

async function readProviderResponse(
  response: Response,
): Promise<Record<string, unknown> | null> {
  const value: unknown = await response.json().catch(() => null);

  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
}

const REMINDER_LEASE_MS = 15 * 60 * 1000;
const RESEND_IDEMPOTENCY_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_REMINDER_ATTEMPTS = 5;

function reminderRetryAt(attempt: number, now = new Date()) {
  // 5m, 10m, 20m, 40m, capped at 2h.
  const delay = Math.min(
    5 * 60_000 * 2 ** Math.max(0, attempt - 1),
    2 * 60 * 60_000,
  );
  return new Date(now.getTime() + delay);
}

function resendErrorKind(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "");

  if (message.includes("concurrent_idempotent_requests")) {
    return "concurrent";
  }

  if (
    message.includes("invalid_idempotency_key") ||
    message.includes("invalid_idempotent_request")
  ) {
    return "permanent";
  }

  return "transient";
}

function isValidEventData(value: unknown): value is BillingEventData {
  if (typeof value !== "object" || value === null) return false;

  const data = value as Record<string, unknown>;

  return (
    typeof data.invoiceId === "string" &&
    /^[a-f\d]{24}$/i.test(data.invoiceId) &&
    typeof data.periodVersion === "number" &&
    Number.isSafeInteger(data.periodVersion) &&
    data.periodVersion >= 1
  );
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatBillingDate(date: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "long",
    timeZone: "Africa/Cairo",
  }).format(date);
}

/* -------------------------------------------------------------------------- */
/* FIVE-DAY RENEWAL REMINDER                                                  */
/* -------------------------------------------------------------------------- */

export const sendRenewalReminder = inngest.createFunction(
  {
    id: "billing-send-renewal-reminder",
    retries: 5,
    triggers: {
      event: "billing/renewal.reminder",
    },
  },
  async ({ event, step }) => {
    if (!isValidEventData(event.data)) {
      throw new Error("Invalid billing reminder event.");
    }

    const { invoiceId, periodVersion } = event.data;

    return await step.run("send-renewal-reminder-email", async () => {
      await connectToDatabase();

      const invoice = await BillingInvoice.findOne({
        _id: invoiceId,
        periodVersion,
      }).lean();

      if (!invoice || invoice.status !== "open") {
        return { skipped: true, reason: "invoice-not-open" };
      }

      const enrollment = await Enrollment.findOne({
        _id: invoice.enrollmentId,
        userId: invoice.userId,
        courseId: invoice.courseId,
        periodVersion,
        status: "active",
        cancelAtPeriodEnd: false,
        cancelledAt: null,
      }).lean();

      if (!enrollment || !invoiceBelongsToEnrollment(invoice, enrollment)) {
        return { skipped: true, reason: "enrollment-not-active" };
      }

      if (
        enrollment.reminderSentForPeriodVersion >= periodVersion ||
        invoice.reminderStatus === "sent" ||
        invoice.reminderStatus === "manual_review"
      ) {
        return { skipped: true, reason: "already-reminded" };
      }

      const now = new Date();
      const leaseExpiredAt = new Date(now.getTime() - REMINDER_LEASE_MS);

      // The first-attempt timestamp is permanent across failed attempts and
      // lease reclaims. Never reset it when a new worker takes ownership.
      // Without a provider message ID, a request older than Resend's
      // idempotency-retention window has an ambiguous outcome.
      if (
        shouldMoveReminderToManualReview({
          status: invoice.reminderStatus,
          providerMessageId: invoice.reminderProviderMessageId,
          firstAttemptAt: invoice.reminderFirstAttemptAt,
          now,
          idempotencyWindowMs: RESEND_IDEMPOTENCY_WINDOW_MS,
        })
      ) {
        const manualReviewFilter = {
          _id: invoice._id,
          status: "open",
          reminderStatus: invoice.reminderStatus,
          reminderProviderMessageId: null,
          reminderFirstAttemptAt: invoice.reminderFirstAttemptAt,
          ...(invoice.reminderStatus === "sending"
            ? { reminderClaimToken: invoice.reminderClaimToken }
            : {}),
        };

        const manualReviewUpdate = await BillingInvoice.updateOne(
          manualReviewFilter,
          {
            $set: {
              reminderStatus: "manual_review",
              reminderError:
                "Reminder outcome is unknown after the Resend idempotency window.",
              reminderNextAttemptAt: null,
            },
            $unset: {
              reminderClaimedAt: 1,
              reminderClaimToken: 1,
            },
          },
        );

        if (manualReviewUpdate.matchedCount !== 1) {
          return { skipped: true, reason: "reminder-state-changed" };
        }

        return {
          skipped: true,
          reason: "manual-reconciliation-required",
        };
      }

      const [student, course] = await Promise.all([
        User.findById(invoice.userId).select("name email").lean(),
        Course.findById(invoice.courseId).select("title").lean(),
      ]);

      if (!student?.email) {
        throw new Error("Student email address was not found.");
      }

      if (!course?.title) {
        throw new Error("Course information was not found.");
      }

      const apiKey = process.env.RESEND_API_KEY;
      const from = process.env.RESEND_FROM_EMAIL;
      const appUrl = process.env.APP_URL;

      if (!apiKey || !from || !appUrl) {
        throw new Error("Billing email configuration is incomplete.");
      }

      const studentName =
        typeof student.name === "string" ? student.name : "Student";
      const courseTitle = course.title;
      const dueDate = formatBillingDate(invoice.dueAt);
      const isWallet = invoice.paymentMethod === "wallet";

      const subject = isWallet
        ? `Your ${courseTitle} course renews in 5 days`
        : `Your ${courseTitle} subscription renews in 5 days`;

      const message = isWallet
        ? `
          Your mobile wallet subscription is due for renewal on
          <strong>${escapeHtml(dueDate)}</strong>.
          Please complete your payment before the renewal deadline
          to maintain uninterrupted course access.
        `
        : `
          Your card subscription is scheduled for automatic renewal on
          <strong>${escapeHtml(dueDate)}</strong>.
          CrestInEnglish will initiate your renewal through Paymob using your saved card.
          Please make sure your card is valid and has sufficient funds.
        `;

      const accountUrl = new URL("/my-courses", appUrl).toString();
      const claimToken = randomUUID();

      // Claim atomically. The first-attempt timestamp is deliberately not
      // reset here; it is persisted with the exact payload immediately below,
      // before any network request is made.
      const claimedInvoice = await BillingInvoice.findOneAndUpdate(
        {
          _id: invoice._id,
          userId: invoice.userId,
          courseId: invoice.courseId,
          enrollmentId: enrollment._id,
          periodVersion,
          status: "open",
          reminderAttempts: { $lt: MAX_REMINDER_ATTEMPTS },
          $or: [
            { reminderStatus: "pending" },
            {
              reminderStatus: "failed",
              reminderNextAttemptAt: { $lte: now },
            },
            {
              reminderStatus: "sending",
              reminderClaimedAt: { $lte: leaseExpiredAt },
            },
          ],
        },
        {
          $set: {
            reminderStatus: "sending",
            reminderError: null,
            reminderClaimedAt: now,
            reminderClaimToken: claimToken,
            reminderNextAttemptAt: null,
          },
          $inc: {
            reminderAttempts: 1,
          },
        },
        { new: true },
      );

      if (!claimedInvoice) {
        return { skipped: true, reason: "reminder-already-claimed" };
      }

      const html = `
        <!DOCTYPE html>
        <html>
          <body style="margin:0;padding:32px;background:#f7f6f2;font-family:Arial,sans-serif;color:#1b1a17">
            <div style="max-width:560px;margin:auto;background:white;padding:36px">
              <h1 style="font-size:26px;margin-top:0">Your course renewal is approaching</h1>
              <p>Hello ${escapeHtml(studentName)},</p>
              <p>Your subscription for <strong>${escapeHtml(courseTitle)}</strong> is due in five days.</p>
              <p>${message}</p>
              <p><strong>Renewal date:</strong> ${escapeHtml(dueDate)}</p>
              <a href="${escapeHtml(accountUrl)}" style="display:inline-block;background:#1b1a17;color:white;padding:14px 24px;text-decoration:none;margin-top:16px">Open my courses</a>
              <p style="margin-top:36px;font-size:12px;color:#777">CrestInEnglish<br />Think in English. Speak with Confidence. Get High Grades.</p>
            </div>
          </body>
        </html>
      `;

      const reminderPayload = claimedInvoice.reminderPayload ?? {
        from,
        to: student.email,
        subject,
        html,
      };
      const reminderFirstAttemptAt =
        claimedInvoice.reminderFirstAttemptAt ?? now;

      // Persist the exact delivery intent before calling Resend. The claim
      // token ensures only the current lease owner can persist it.
      const savedIntent = await BillingInvoice.updateOne(
        {
          _id: invoice._id,
          status: "open",
          reminderStatus: "sending",
          reminderClaimToken: claimToken,
        },
        {
          $set: {
            reminderPayload,
            reminderFirstAttemptAt,
          },
        },
      );

      if (savedIntent.matchedCount !== 1) {
        throw new Error(
          "Could not persist the owned reminder delivery intent.",
        );
      }

      const resend = new Resend(apiKey);
      let data: { id?: string } | null = null;
      let error: { message: string } | null = null;

      try {
        ({ data, error } = await resend.emails.send(
          {
            from: reminderPayload.from,
            to: [reminderPayload.to],
            subject: reminderPayload.subject,
            html: reminderPayload.html,
          },
          {
            idempotencyKey: `billing-reminder/${invoice._id}/${periodVersion}`,
          },
        ));
      } catch (sendError) {
        error = {
          message:
            sendError instanceof Error
              ? sendError.message
              : "Reminder email failed.",
        };
      }

      if (error || !data?.id) {
        const errorMessage =
          error?.message ?? "Resend did not confirm the reminder email.";
        const kind = resendErrorKind(errorMessage);
        const terminal =
          kind === "permanent" ||
          claimedInvoice.reminderAttempts >= MAX_REMINDER_ATTEMPTS;

        const failedUpdate = await BillingInvoice.updateOne(
          {
            _id: invoice._id,
            userId: invoice.userId,
            courseId: invoice.courseId,
            enrollmentId: enrollment._id,
            periodVersion,
            status: "open",
            reminderStatus: "sending",
            reminderClaimToken: claimToken,
          },
          {
            $set: {
              reminderStatus: terminal ? "manual_review" : "failed",
              reminderError: errorMessage.slice(0, 1000),
              reminderNextAttemptAt: terminal
                ? null
                : reminderRetryAt(claimedInvoice.reminderAttempts),
            },
            $unset: {
              reminderClaimedAt: 1,
              reminderClaimToken: 1,
            },
          },
        );

        if (failedUpdate.matchedCount !== 1) {
          throw new Error(
            "Reminder send failed and the current claim could not be finalized; reconciliation is required.",
          );
        }

        throw new Error(errorMessage);
      }

      const sentAt = new Date();
      const session = await mongoose.startSession();

      try {
        await session.withTransaction(async () => {
          const finalized = await BillingInvoice.updateOne(
            {
              _id: invoice._id,
              userId: invoice.userId,
              courseId: invoice.courseId,
              enrollmentId: enrollment._id,
              periodVersion,
              status: "open",
              reminderStatus: "sending",
              reminderClaimToken: claimToken,
            },
            {
              $set: {
                reminderStatus: "sent",
                reminderSentAt: sentAt,
                reminderError: null,
                reminderProviderMessageId: data.id,
                reminderNextAttemptAt: null,
              },
              $unset: {
                reminderClaimedAt: 1,
                reminderClaimToken: 1,
              },
            },
            { session },
          );

          if (finalized.modifiedCount !== 1) {
            throw new Error("Could not finalize the owned reminder claim.");
          }

          // This marker is metadata; the invoice's sent state is authoritative.
          await Enrollment.updateOne(
            {
              _id: enrollment._id,
              userId: invoice.userId,
              courseId: invoice.courseId,
              periodVersion,
            },
            {
              $max: {
                reminderSentForPeriodVersion: periodVersion,
              },
            },
            { session },
          );
        });
      } finally {
        await session.endSession();
      }

      return {
        success: true,
        invoiceId: invoice._id.toString(),
        emailId: data.id,
      };
    });
  },
);

async function markMitManualReview(input: {
  invoiceId: string;
  paymentId: string;
  claimToken: string;
  code: string;
  message: string;
}) {
  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      const paymentUpdate = await Payment.updateOne(
        {
          _id: input.paymentId,
          status: "pending",
          mitClaimId: input.claimToken,
          mitSubmissionCount: 0,
          mitSubmissionStartedAt: null,
        },
        {
          $set: {
            mitAttemptStatus: "manual_review",
            mitLastErrorCode: input.code,
            mitLastErrorMessage: input.message.slice(0, 500),
            mitClaimId: null,
            mitClaimedAt: null,
            mitClaimExpiresAt: null,
          },
        },
        { session },
      );

      if (paymentUpdate.matchedCount !== 1) {
        throw new Error("Could not move the claimed Payment to manual review.");
      }

      const invoiceUpdate = await BillingInvoice.updateOne(
        {
          _id: input.invoiceId,
          status: "open",
          mitCurrentPaymentId: input.paymentId,
          mitChargeStatus: "processing",
          mitClaimToken: input.claimToken,
        },
        {
          $set: {
            mitChargeStatus: "manual_review",
            mitNextAttemptAt: null,
            mitLastErrorCode: input.code,
            mitLastErrorMessage: input.message.slice(0, 500),
            mitClaimToken: null,
            mitClaimedAt: null,
            mitClaimExpiresAt: null,
          },
        },
        { session },
      );

      if (invoiceUpdate.matchedCount !== 1) {
        throw new Error("Could not move the claimed invoice to manual review.");
      }
    });
  } finally {
    await session.endSession();
  }
}

async function releaseMitClaimBeforeSubmission(input: {
  invoiceId: string;
  paymentId: string;
  claimToken: string;
  code: string;
  message: string;
}) {
  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      const paymentUpdate = await Payment.updateOne(
        {
          _id: input.paymentId,
          status: "pending",
          mitClaimId: input.claimToken,
          mitSubmissionCount: 0,
          mitSubmissionStartedAt: null,
        },
        {
          $set: {
            mitAttemptStatus: "ready",
            mitLastErrorCode: input.code,
            mitLastErrorMessage: input.message.slice(0, 500),
            mitClaimId: null,
            mitClaimedAt: null,
            mitClaimExpiresAt: null,
            paymobIntentionId: null,
            paymobOrderId: null,
          },
        },
        { session },
      );

      if (paymentUpdate.matchedCount !== 1) {
        throw new Error(
          "Could not release the claimed Payment before MIT submission.",
        );
      }

      const invoiceUpdate = await BillingInvoice.updateOne(
        {
          _id: input.invoiceId,
          status: "open",
          mitCurrentPaymentId: input.paymentId,
          mitChargeStatus: "processing",
          mitClaimToken: input.claimToken,
        },
        {
          $set: {
            mitChargeStatus: "scheduled",
            mitNextAttemptAt: new Date(),
            mitLastErrorCode: input.code,
            mitLastErrorMessage: input.message.slice(0, 500),
            mitClaimToken: null,
            mitClaimedAt: null,
            mitClaimExpiresAt: null,
          },
        },
        { session },
      );

      if (invoiceUpdate.matchedCount !== 1) {
        throw new Error(
          "Could not release the claimed invoice before MIT submission.",
        );
      }
    });
  } finally {
    await session.endSession();
  }
}

async function markMitOutcomeUnknown(input: {
  invoiceId: string;
  paymentId: string;
  claimToken: string;
  code: string;
  message: string;
}) {
  const now = new Date();
  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      const paymentUpdate = await Payment.updateOne(
        {
          _id: input.paymentId,
          status: "pending",
          mitSubmissionCount: 1,
          mitSubmissionStartedAt: { $ne: null },
          mitClaimId: input.claimToken,
          mitAttemptStatus: {
            $in: ["submitting", "submitted"],
          },
        },
        {
          $set: {
            mitAttemptStatus: "outcome_unknown",
            mitOutcomeUnknownAt: now,
            mitLastErrorCode: input.code,
            mitLastErrorMessage: input.message.slice(0, 500),
            mitClaimId: null,
            mitClaimedAt: null,
            mitClaimExpiresAt: null,
          },
        },
        { session },
      );

      if (paymentUpdate.matchedCount !== 1) {
        throw new Error(
          "Could not mark the submitted Payment outcome as unknown.",
        );
      }

      const invoiceUpdate = await BillingInvoice.updateOne(
        {
          _id: input.invoiceId,
          status: "open",
          mitCurrentPaymentId: input.paymentId,
          mitChargeStatus: "processing",
          mitClaimToken: input.claimToken,
        },
        {
          $set: {
            mitChargeStatus: "outcome_unknown",
            mitOutcomeUnknownAt: now,
            mitNextAttemptAt: null,
            mitLastErrorCode: input.code,
            mitLastErrorMessage: input.message.slice(0, 500),
            mitClaimToken: null,
            mitClaimedAt: null,
            mitClaimExpiresAt: null,
          },
        },
        { session },
      );

      if (invoiceUpdate.matchedCount !== 1) {
        throw new Error("Could not mark the invoice outcome as unknown.");
      }
    });
  } finally {
    await session.endSession();
  }
}

/* -------------------------------------------------------------------------- */
/* RENEWAL DEADLINE                                                           */
/* -------------------------------------------------------------------------- */

export const processRenewalDeadline = inngest.createFunction(
  {
    id: "billing-process-renewal-deadline",
    retries: 5,
    triggers: {
      event: "billing/renewal.deadline",
    },
  },
  async ({ event, step }) => {
    if (!isValidEventData(event.data)) {
      throw new Error("Invalid billing deadline event.");
    }

    const { invoiceId, periodVersion } = event.data;

    return await step.run("process-renewal-deadline", async () => {
      await connectToDatabase();

      let outcome: Record<string, unknown> = {
        skipped: true,
        reason: "unknown",
      };
      const session = await mongoose.startSession();

      try {
        // Payment settlement and deadline processing both transact over the
        // invoice/enrollment records. Verify behavior against a replica set.
        await session.withTransaction(async () => {
          const invoice = await BillingInvoice.findOne({
            _id: invoiceId,
            periodVersion,
          }).session(session);

          if (!invoice) {
            outcome = { skipped: true, reason: "invoice-not-found" };
            return;
          }

          const enrollment = await Enrollment.findOne({
            _id: invoice.enrollmentId,
            userId: invoice.userId,
            courseId: invoice.courseId,
          }).session(session);

          if (!enrollment || !invoiceBelongsToEnrollment(invoice, enrollment)) {
            outcome = {
              skipped: true,
              reason: "invoice-enrollment-mismatch",
            };
            return;
          }

          const now = new Date();
          const dueAt = new Date(invoice.dueAt);
          const skipReason = deadlineSkipReason({
            invoiceStatus: invoice.status,
            enrollmentStatus: enrollment.status,
            periodVersionMatches: enrollment.periodVersion === periodVersion,
            isCancelled: enrollment.cancelledAt != null,
            dueAt,
            currentDueAt:
              enrollment.nextBillingAt ?? enrollment.currentPeriodEnd,
            now,
          });

          if (skipReason === "deadline-not-arrived") {
            throw new Error("The renewal deadline has not arrived.");
          }

          if (skipReason) {
            outcome = { skipped: true, reason: skipReason };
            return;
          }

          const updatedInvoice = await BillingInvoice.updateOne(
            {
              _id: invoice._id,
              userId: enrollment.userId,
              courseId: enrollment.courseId,
              enrollmentId: enrollment._id,
              periodVersion,
              status: { $in: ["open", "overdue"] },
            },
            {
              $set: {
                status: "overdue",
                overdueAt: invoice.overdueAt ?? now,
              },
            },
            { session },
          );

          if (updatedInvoice.matchedCount !== 1) {
            outcome = { skipped: true, reason: "invoice-state-changed" };
            return;
          }

          const suspended = await Enrollment.updateOne(
            {
              _id: enrollment._id,
              userId: invoice.userId,
              courseId: invoice.courseId,
              periodVersion,
              status: { $in: ["active", "past_due"] },
              cancelledAt: null,
              ...(enrollment.nextBillingAt
                ? { nextBillingAt: dueAt }
                : { currentPeriodEnd: dueAt }),
            },
            {
              $set: {
                status: "suspended",
                accessRevokedAt: now,
              },
            },
            { session },
          );

          if (suspended.modifiedCount !== 1) {
            throw new Error("Could not atomically revoke enrollment access.");
          }

          outcome = {
            success: true,
            enrollmentId: enrollment._id.toString(),
            invoiceId: invoice._id.toString(),
            suspended: true,
          };
        });
      } finally {
        await session.endSession();
      }

      return outcome;
    });
  },
);

/* -------------------------------------------------------------------------- */
/* REMINDER RECOVERY                                                          */
/* -------------------------------------------------------------------------- */

export const recoverRenewalReminders = inngest.createFunction(
  {
    id: "billing-recover-renewal-reminders",
    retries: 3,
    triggers: { cron: "*/15 * * * *" },
  },
  async ({ step }) =>
    step.run("enqueue-recoverable-renewal-reminders", async () => {
      await connectToDatabase();

      const now = new Date();
      const recoveryBucket = Math.floor(now.getTime() / (15 * 60 * 1000));
      const leaseExpiredAt = new Date(now.getTime() - REMINDER_LEASE_MS);
      const invoices = await BillingInvoice.find({
        status: "open",
        reminderStatus: { $in: ["failed", "sending"] },
        $or: [
          { reminderStatus: "failed", reminderNextAttemptAt: { $lte: now } },
          {
            reminderStatus: "sending",
            reminderClaimedAt: { $lte: leaseExpiredAt },
          },
        ],
      })
        .sort({ reminderNextAttemptAt: 1, reminderClaimedAt: 1 })
        .limit(100)
        .lean();

      const events: Array<{
        id: string;
        name: "billing/renewal.reminder";
        data: BillingEventData;
      }> = [];

      for (const invoice of invoices) {
        if (invoice.reminderAttempts >= MAX_REMINDER_ATTEMPTS) {
          await BillingInvoice.updateOne(
            {
              _id: invoice._id,
              status: "open",
              reminderStatus: invoice.reminderStatus,
              reminderAttempts: invoice.reminderAttempts,

              ...(invoice.reminderStatus === "sending"
                ? {
                    reminderClaimToken: invoice.reminderClaimToken ?? null,
                    reminderClaimedAt: { $lte: leaseExpiredAt },
                  }
                : {
                    reminderNextAttemptAt: { $lte: now },
                  }),
            },
            {
              $set: {
                reminderStatus: "manual_review",
                reminderError:
                  "Reminder retry limit reached; manual review is required.",
                reminderNextAttemptAt: null,
              },
              $unset: {
                reminderClaimedAt: 1,
                reminderClaimToken: 1,
              },
            },
          );
          continue;
        }

        const enrollment = await Enrollment.findOne({
          _id: invoice.enrollmentId,
          userId: invoice.userId,
          courseId: invoice.courseId,
          periodVersion: invoice.periodVersion,
          status: "active",
          cancelAtPeriodEnd: false,
          cancelledAt: null,
        })
          .select("_id userId courseId periodVersion")
          .lean();

        if (!enrollment || !invoiceBelongsToEnrollment(invoice, enrollment)) {
          continue;
        }

        events.push({
          id: `billing-reminder-recovery-${invoice._id}-${invoice.reminderClaimToken ?? invoice.reminderAttempts}-${recoveryBucket}`,
          name: "billing/renewal.reminder",
          data: {
            invoiceId: invoice._id.toString(),
            periodVersion: invoice.periodVersion,
          },
        });
      }

      if (events.length > 0) {
        await inngest.send(events);
      }

      return { recovered: events.length };
    }),
);

/* -------------------------------------------------------------------------- */
/* BILLING EVENT SCHEDULE RECOVERY                                            */
/* -------------------------------------------------------------------------- */

export const recoverBillingSchedules = inngest.createFunction(
  {
    id: "billing-recover-event-schedules",
    retries: 3,
    triggers: { cron: "*/15 * * * *" },
  },
  async ({ step }) =>
    step.run("redispatch-unscheduled-billing-events", async () => {
      await connectToDatabase();

      const now = new Date();
      const staleBefore = new Date(now.getTime() - 15 * 60 * 1000);
      const invoices = await BillingInvoice.find({
        status: "open",
        $or: [
          { scheduleStatus: { $in: ["pending", "failed", null] } },
          {
            scheduleStatus: "scheduling",
            scheduleClaimedAt: { $lte: staleBefore },
          },
          { scheduleStatus: "scheduling", scheduleClaimedAt: null },
        ],
      })
        .select("_id enrollmentId")
        .sort({ updatedAt: 1 })
        .limit(100)
        .lean();

      let recovered = 0;

      for (const invoice of invoices) {
        try {
          const result = await createAndScheduleNextBillingInvoice(
            invoice.enrollmentId.toString(),
          );

          if (result) recovered += 1;
        } catch (error) {
          console.error("[BILLING SCHEDULE RECOVERY] Invoice retry failed.", {
            invoiceId: invoice._id.toString(),
            error: error instanceof Error ? error.message : "Unknown error",
          });
        }
      }

      return { scanned: invoices.length, recovered };
    }),
);

/* -------------------------------------------------------------------------- */
/* RECURRING CARD CHARGE RECOVERY                                             */
/* -------------------------------------------------------------------------- */

export const recoverRecurringCardCharges = inngest.createFunction(
  {
    id: "billing-recover-recurring-card-charges",
    retries: 3,
    triggers: {
      cron: "*/5 * * * *",
    },
  },
  async ({ step }) =>
    step.run("enqueue-recoverable-recurring-card-charges", async () => {
      await connectToDatabase();

      const now = new Date();

      const invoices = await BillingInvoice.find({
        status: "open",
        billingType: "recurring",
        paymentMethod: "card",
        dueAt: { $gt: now },

        $or: [
          {
            mitChargeStatus: {
              $in: ["scheduled", "retry_scheduled"],
            },
            mitNextAttemptAt: { $lte: now },
          },
          {
            mitChargeStatus: "processing",
            $or: [
              { mitClaimExpiresAt: { $lte: now } },
              { mitClaimExpiresAt: null },
            ],
          },
        ],
      })
        .select("+mitClaimToken")
        .sort({
          mitNextAttemptAt: 1,
          mitClaimExpiresAt: 1,
        })
        .limit(100)
        .lean();

      const events: Array<{
        id: string;
        name: "billing/renewal.charge";
        data: MitChargeEventData;
      }> = [];

      // A five-minute bucket gives concurrent recovery runs the same
      // event ID while allowing later recovery attempts to be dispatched.
      const recoveryBucket = Math.floor(now.getTime() / (5 * 60 * 1000));

      for (const invoice of invoices) {
        if (
          !Number.isSafeInteger(invoice.periodVersion) ||
          invoice.periodVersion < 1 ||
          !Number.isSafeInteger(invoice.mitChargeAttempts) ||
          invoice.mitChargeAttempts < 0
        ) {
          console.warn("[BILLING MIT RECOVERY] Invalid invoice counters.", {
            invoiceId: invoice._id.toString(),
          });

          continue;
        }

        let attemptNumber: number;

        if (invoice.mitChargeStatus === "processing") {
          // A processing invoice must already have a Payment and
          // at least one recorded charge attempt.
          if (!invoice.mitCurrentPaymentId || invoice.mitChargeAttempts < 1) {
            console.error(
              "[BILLING MIT RECOVERY] Processing invoice has no valid current Payment.",
              { invoiceId: invoice._id.toString() },
            );

            const manualReview = await BillingInvoice.updateOne(
              {
                _id: invoice._id,
                status: "open",
                mitChargeStatus: "processing",
                mitClaimToken: invoice.mitClaimToken ?? null,
                mitClaimExpiresAt: invoice.mitClaimExpiresAt ?? null,
                mitCurrentPaymentId: invoice.mitCurrentPaymentId ?? null,
              },
              {
                $set: {
                  mitChargeStatus: "manual_review",
                  mitNextAttemptAt: null,
                  mitLastErrorCode: "RECOVERY_PAYMENT_LINK_MISSING",
                  mitLastErrorMessage:
                    "An expired processing invoice has no valid current Payment.",
                  mitClaimToken: null,
                  mitClaimedAt: null,
                  mitClaimExpiresAt: null,
                },
              },
            );

            if (manualReview.matchedCount === 1) {
              console.warn(
                "[BILLING MIT RECOVERY] Invoice moved to manual review.",
                { invoiceId: invoice._id.toString() },
              );
            }

            continue;
          }

          // The worker must inspect the existing Payment before deciding
          // whether it can resume or needs reconciliation.
          attemptNumber = invoice.mitChargeAttempts;
        } else {
          // A previously declined Payment requires a new attempt.
          // A safe, unsubmitted Payment released before submission
          // must instead be reused with the existing attempt number.
          const existingPayment = invoice.mitCurrentPaymentId
            ? await Payment.findOne({
                _id: invoice.mitCurrentPaymentId,
                billingInvoiceId: invoice._id,
                userId: invoice.userId,
                enrollmentId: invoice.enrollmentId,
                courseId: invoice.courseId,
                kind: "renewal",
                billingType: "recurring",
                paymentMethod: "card",
                provider: "paymob",
              })
                .select(
                  "status mitSubmissionCount mitSubmissionStartedAt mitAttemptStatus",
                )
                .lean()
            : null;

          const brokenPaymentReference =
            Boolean(invoice.mitCurrentPaymentId) && !existingPayment;

          const missingPreviousAttempt =
            invoice.mitChargeAttempts > 0 && !invoice.mitCurrentPaymentId;

          if (brokenPaymentReference || missingPreviousAttempt) {
            // Move the invoice to manual_review using a conditional update.
            // Clear its MIT claim and disable automatic retries.
            continue;
          }

          const reusableUnsubmittedPayment =
            existingPayment !== null &&
            existingPayment.status === "pending" &&
            existingPayment.mitSubmissionCount === 0 &&
            existingPayment.mitSubmissionStartedAt == null &&
            ["ready", "creating_intention", "intention_created"].includes(
              existingPayment.mitAttemptStatus,
            );

          // Reusing an already-created, unsubmitted Payment does not
          // consume another attempt.
          const needsNewPayment = !reusableUnsubmittedPayment;

          if (
            needsNewPayment &&
            invoice.mitChargeAttempts >= MAX_MIT_CHARGE_ATTEMPTS
          ) {
            const exhausted = await BillingInvoice.updateOne(
              {
                _id: invoice._id,
                status: "open",
                periodVersion: invoice.periodVersion,
                mitChargeStatus: invoice.mitChargeStatus,
                mitChargeAttempts: invoice.mitChargeAttempts,
                mitClaimToken: invoice.mitClaimToken ?? null,
                mitClaimExpiresAt: invoice.mitClaimExpiresAt ?? null,
                dueAt: { $gt: now },
                mitNextAttemptAt: { $lte: now },
              },
              {
                $set: {
                  mitChargeStatus: "manual_review",
                  mitNextAttemptAt: null,
                  mitLastErrorCode: "MIT_RETRY_LIMIT_REACHED",
                  mitLastErrorMessage: `The maximum of ${MAX_MIT_CHARGE_ATTEMPTS} MIT attempts has been reached.`,
                  mitClaimToken: null,
                  mitClaimedAt: null,
                  mitClaimExpiresAt: null,
                },
              },
            );

            if (exhausted.matchedCount === 1) {
              console.warn("[BILLING MIT RECOVERY] Retry limit reached.", {
                invoiceId: invoice._id.toString(),
              });
            }

            continue;
          }

          attemptNumber = reusableUnsubmittedPayment
            ? invoice.mitChargeAttempts
            : invoice.mitChargeAttempts + 1;
        }

        if (!Number.isSafeInteger(attemptNumber) || attemptNumber < 1) {
          console.warn(
            "[BILLING MIT RECOVERY] Invalid recovery attempt number.",
            {
              invoiceId: invoice._id.toString(),
              attemptNumber,
            },
          );

          continue;
        }

        const invoiceId = invoice._id.toString();

        events.push({
          id: `billing-charge-recovery-${invoiceId}-attempt-${attemptNumber}-${recoveryBucket}`,
          name: "billing/renewal.charge",
          data: {
            invoiceId,
            periodVersion: invoice.periodVersion,
            attemptNumber,
          },
        });
      }

      // ----------------------------------------------------------------------
      // Recover expired processing claims after the billing deadline.
      // Never dispatch another MIT charge for these invoices.
      // ----------------------------------------------------------------------

      const overdueProcessingInvoices = await BillingInvoice.find({
        status: { $in: ["open", "overdue"] },
        billingType: "recurring",
        paymentMethod: "card",
        dueAt: { $lte: now },
        mitChargeStatus: "processing",
        $or: [
          { mitClaimExpiresAt: { $lte: now } },
          { mitClaimExpiresAt: null },
        ],
      })
        .select("+mitClaimToken")
        .sort({ dueAt: 1 })
        .limit(100)
        .lean();

      let overdueReconciled = 0;

      for (const candidate of overdueProcessingInvoices) {
        let reconciledThisInvoice = false;

        const session = await mongoose.startSession();

        try {
          await session.withTransaction(async () => {
            reconciledThisInvoice = false;
            const invoice = await BillingInvoice.findOne({
              _id: candidate._id,
              periodVersion: candidate.periodVersion,
              status: { $in: ["open", "overdue"] },
              billingType: "recurring",
              paymentMethod: "card",
              dueAt: { $lte: now },
              mitChargeStatus: "processing",
              mitClaimToken: candidate.mitClaimToken ?? null,
              mitClaimExpiresAt: candidate.mitClaimExpiresAt ?? null,
              mitCurrentPaymentId: candidate.mitCurrentPaymentId ?? null,
              $or: [
                { mitClaimExpiresAt: { $lte: now } },
                { mitClaimExpiresAt: null },
              ],
            })
              .select("+mitClaimToken")
              .session(session);

            // Another worker may have completed or reclaimed this invoice.
            if (!invoice) return;

            let nextChargeStatus: "outcome_unknown" | "manual_review" =
              "manual_review";

            let errorCode = "OVERDUE_MIT_REQUIRES_RECONCILIATION";

            let errorMessage =
              "The billing deadline passed while the MIT charge was processing. Automatic submission is prohibited.";

            if (invoice.mitCurrentPaymentId) {
              const payment = await Payment.findOne({
                _id: invoice.mitCurrentPaymentId,
                billingInvoiceId: invoice._id,
                userId: invoice.userId,
                enrollmentId: invoice.enrollmentId,
                courseId: invoice.courseId,
                kind: "renewal",
                billingType: "recurring",
                paymentMethod: "card",
              }).session(session);

              if (!payment) {
                errorCode = "OVERDUE_MIT_PAYMENT_NOT_FOUND";
                errorMessage =
                  "The overdue processing invoice has no matching renewal Payment.";
              } else {
                const validSubmissionMarker =
                  payment.mitSubmissionCount === 1 &&
                  payment.mitSubmissionStartedAt instanceof Date &&
                  !Number.isNaN(payment.mitSubmissionStartedAt.getTime());

                const validPendingSubmission =
                  payment.status === "pending" &&
                  validSubmissionMarker &&
                  ["submitting", "submitted", "outcome_unknown"].includes(
                    payment.mitAttemptStatus,
                  );

                const safeUnsubmittedPayment =
                  payment.status === "pending" &&
                  payment.mitSubmissionCount === 0 &&
                  payment.mitSubmissionStartedAt == null &&
                  ["ready", "creating_intention", "intention_created"].includes(
                    payment.mitAttemptStatus,
                  );

                if (validPendingSubmission) {
                  // The MIT request may have reached Paymob.
                  // Preserve the pending Payment and require reconciliation.
                  const paymentUpdate = await Payment.updateOne(
                    {
                      _id: payment._id,
                      status: "pending",
                      mitSubmissionCount: 1,
                      mitSubmissionStartedAt: {
                        $ne: null,
                      },
                      mitAttemptStatus: {
                        $in: ["submitting", "submitted", "outcome_unknown"],
                      },
                    },
                    {
                      $set: {
                        mitAttemptStatus: "outcome_unknown",
                        mitOutcomeUnknownAt: now,
                        mitLastErrorCode:
                          "OVERDUE_MIT_SUBMISSION_OUTCOME_UNKNOWN",
                        mitLastErrorMessage:
                          "The billing deadline passed before the submitted MIT transaction could be reconciled.",
                        mitClaimId: null,
                        mitClaimedAt: null,
                        mitClaimExpiresAt: null,
                      },
                    },
                    { session },
                  );

                  if (paymentUpdate.matchedCount !== 1) {
                    throw new Error(
                      "Could not mark the overdue MIT Payment outcome as unknown.",
                    );
                  }

                  nextChargeStatus = "outcome_unknown";
                  errorCode = "OVERDUE_MIT_SUBMISSION_OUTCOME_UNKNOWN";
                  errorMessage =
                    "An MIT submission may have reached Paymob before the deadline. Reconciliation is required.";
                } else if (safeUnsubmittedPayment) {
                  // No MIT submission was started. Since the deadline has passed,
                  // this Payment must not be resumed or submitted.
                  const paymentUpdate = await Payment.updateOne(
                    {
                      _id: payment._id,
                      status: "pending",
                      mitSubmissionCount: 0,
                      mitSubmissionStartedAt: null,
                      mitAttemptStatus: {
                        $in: [
                          "ready",
                          "creating_intention",
                          "intention_created",
                        ],
                      },
                    },
                    {
                      $set: {
                        mitAttemptStatus: "manual_review",
                        mitLastErrorCode: "OVERDUE_MIT_NOT_SUBMITTED",
                        mitLastErrorMessage:
                          "The billing deadline passed before the MIT request was submitted.",
                        mitClaimId: null,
                        mitClaimedAt: null,
                        mitClaimExpiresAt: null,
                      },
                    },
                    { session },
                  );

                  if (paymentUpdate.matchedCount !== 1) {
                    throw new Error(
                      "Could not move the unsubmitted overdue Payment to manual review.",
                    );
                  }

                  errorCode = "OVERDUE_MIT_NOT_SUBMITTED";
                  errorMessage =
                    "The billing deadline passed before the MIT request was submitted. Manual review is required.";
                } else if (payment.status === "successful") {
                  errorCode = "OVERDUE_MIT_SETTLEMENT_INCONSISTENT";
                  errorMessage =
                    "The renewal Payment is successful but the invoice is not paid. Reconciliation is required.";
                } else if (
                  payment.status === "failed" &&
                  payment.mitAttemptStatus === "declined"
                ) {
                  errorCode = "OVERDUE_MIT_DECLINED";
                  errorMessage =
                    "The MIT Payment was declined and its billing deadline has passed. No further automatic retry is permitted.";
                } else {
                  errorCode = "OVERDUE_MIT_PAYMENT_STATE_INVALID";
                  errorMessage =
                    "The overdue MIT Payment has an unexpected state. Manual reconciliation is required.";
                }
              }
            } else {
              errorCode = "OVERDUE_MIT_PAYMENT_LINK_MISSING";
              errorMessage =
                "The overdue processing invoice has no linked MIT Payment.";
            }

            const invoiceUpdate = await BillingInvoice.updateOne(
              {
                _id: invoice._id,
                periodVersion: invoice.periodVersion,
                status: { $in: ["open", "overdue"] },
                mitChargeStatus: "processing",
                mitCurrentPaymentId: invoice.mitCurrentPaymentId ?? null,
                mitClaimToken: invoice.mitClaimToken ?? null,
                mitClaimExpiresAt: invoice.mitClaimExpiresAt ?? null,
                dueAt: { $lte: now },
              },
              {
                $set: {
                  mitChargeStatus: nextChargeStatus,
                  mitNextAttemptAt: null,
                  mitOutcomeUnknownAt:
                    nextChargeStatus === "outcome_unknown" ? now : null,
                  mitLastErrorCode: errorCode,
                  mitLastErrorMessage: errorMessage,
                  mitClaimToken: null,
                  mitClaimedAt: null,
                  mitClaimExpiresAt: null,
                },
              },
              { session },
            );

            if (invoiceUpdate.matchedCount !== 1) {
              throw new Error(
                "Could not finalize overdue MIT invoice recovery.",
              );
            }

            reconciledThisInvoice = true;
          });
        } finally {
          await session.endSession();
        }

        if (reconciledThisInvoice) {
          overdueReconciled += 1;
        }
      }

      if (events.length > 0) {
        await inngest.send(events);
      }

      console.info("[BILLING MIT RECOVERY] Recovery scan completed.", {
        scanned: invoices.length,
        dispatched: events.length,
        overdueReconciled,
      });

      return {
        scanned: invoices.length,
        dispatched: events.length,
        overdueReconciled,
      };
    }),
);

export const processRecurringCardCharge = inngest.createFunction(
  {
    id: "billing-process-recurring-card-charge",
    retries: 3,
    triggers: {
      event: "billing/renewal.charge",
    },
  },
  async ({ event, step }) => {
    if (!isValidMitChargeEventData(event.data)) {
      throw new Error("Invalid recurring card charge event.");
    }

    const { invoiceId, periodVersion, attemptNumber } = event.data;

    return await step.run("process-recurring-card-mit-charge", async () => {
      await connectToDatabase();

      // ---------------------------------------------------------------
      // 1. Keep Paymob test and production credentials strictly separate.
      // Development and automated tests may only use the documented test MOTO
      // integration. Production must reject that ID so a deployment cannot
      // accidentally send live traffic through a sandbox integration.
      // ---------------------------------------------------------------

      const secretKey = getMitRequiredEnv("PAYMOB_SECRET_KEY");

      const integrationId = Number(
        getMitRequiredEnv("PAYMOB_CARD_MOTO_INTEGRATION_ID"),
      );

      const isProduction = process.env.NODE_ENV === "production";
      const isValidIntegration =
        Number.isSafeInteger(integrationId) &&
        integrationId > 0 &&
        (isProduction
          ? integrationId !== PAYMOB_TEST_MOTO_INTEGRATION_ID
          : integrationId === PAYMOB_TEST_MOTO_INTEGRATION_ID);

      if (!isValidIntegration) {
        throw new Error(
          isProduction
            ? "Production MIT worker must not use the Paymob test MOTO integration."
            : "Non-production MIT worker is restricted to test MOTO integration 6078022.",
        );
      }

      const notificationUrl = new URL(
        getMitRequiredEnv("PAYMOB_NOTIFICATION_URL"),
      );

      if (notificationUrl.protocol !== "https:") {
        throw new Error("PAYMOB_NOTIFICATION_URL must use HTTPS.");
      }

      // ---------------------------------------------------------------
      // 2. Atomically claim the invoice and create/reuse its Payment
      // ---------------------------------------------------------------

      const now = new Date();
      const claimToken = randomUUID();
      const claimExpiresAt = new Date(now.getTime() + MIT_CLAIM_LEASE_MS);
      const newCheckoutReference = `crest_mit_${randomUUID()}`;

      const claimRef: { current: MitChargeClaim } = {
        current: createInitialMitChargeClaim(),
      };

      const session = await mongoose.startSession();

      try {
        await session.withTransaction(async () => {
          claimRef.current = createInitialMitChargeClaim();

          const invoice = await BillingInvoice.findOne({
            _id: invoiceId,
            periodVersion,
          })
            .select("+mitClaimToken")
            .session(session);

          if (!invoice) {
            claimRef.current = {
              kind: "skipped",
              reason: "invoice-not-found",
            };
            return;
          }

          if (invoice.status !== "open") {
            claimRef.current = {
              kind: "skipped",
              reason: "invoice-not-open",
            };
            return;
          }

          if (
            invoice.billingType !== "recurring" ||
            invoice.paymentMethod !== "card"
          ) {
            claimRef.current = {
              kind: "skipped",
              reason: "not-a-recurring-card-invoice",
            };
            return;
          }

          if (
            invoice.mitChargeStatus === "paid" ||
            invoice.mitChargeStatus === "outcome_unknown" ||
            invoice.mitChargeStatus === "manual_review" ||
            invoice.mitOutcomeUnknownAt != null
          ) {
            claimRef.current = {
              kind: "skipped",
              reason: "charge-requires-no-automatic-submission",
            };
            return;
          }

          if (
            !["scheduled", "retry_scheduled", "processing"].includes(
              invoice.mitChargeStatus,
            )
          ) {
            claimRef.current = {
              kind: "skipped",
              reason: "invoice-charge-not-scheduled",
            };
            return;
          }

          const currentClaimIsActive =
            invoice.mitClaimToken != null &&
            invoice.mitClaimExpiresAt != null &&
            invoice.mitClaimExpiresAt.getTime() > now.getTime();

          if (currentClaimIsActive) {
            claimRef.current = {
              kind: "skipped",
              reason: "invoice-already-claimed",
            };
            return;
          }

          if (invoice.dueAt.getTime() <= now.getTime()) {
            await BillingInvoice.updateOne(
              {
                _id: invoice._id,
                status: "open",
                periodVersion,
                mitChargeStatus: invoice.mitChargeStatus,
                mitClaimToken: invoice.mitClaimToken ?? null,
                mitClaimExpiresAt: invoice.mitClaimExpiresAt ?? null,
              },
              {
                $set: {
                  mitChargeStatus: "manual_review",
                  mitNextAttemptAt: null,
                  mitLastErrorCode: "MIT_BILLING_DEADLINE_REACHED",
                  mitLastErrorMessage:
                    "The billing deadline has passed. No further automatic MIT submission is permitted.",
                  mitClaimToken: null,
                  mitClaimedAt: null,
                  mitClaimExpiresAt: null,
                },
              },
              { session },
            );

            claimRef.current = {
              kind: "skipped",
              reason: "billing-deadline-reached",
            };

            return;
          }

          if (
            invoice.mitNextAttemptAt &&
            invoice.mitNextAttemptAt.getTime() > now.getTime()
          ) {
            claimRef.current = {
              kind: "skipped",
              reason: "charge-not-due-yet",
            };
            return;
          }

          if (
            !Number.isSafeInteger(invoice.amountMinor) ||
            invoice.amountMinor < 1 ||
            invoice.currency !== "EGP"
          ) {
            await BillingInvoice.updateOne(
              { _id: invoice._id },
              {
                $set: {
                  mitChargeStatus: "manual_review",
                  mitNextAttemptAt: null,
                  mitLastErrorCode: "INVALID_INVOICE_AMOUNT",
                  mitLastErrorMessage:
                    "Recurring invoice amount or currency is invalid.",
                  mitClaimToken: null,
                  mitClaimedAt: null,
                  mitClaimExpiresAt: null,
                },
              },
              { session },
            );

            claimRef.current = {
              kind: "skipped",
              reason: "invalid-invoice-amount",
            };
            return;
          }

          // -----------------------------------------------------------
          // Verify the current enrollment
          // -----------------------------------------------------------

          const enrollment = await Enrollment.findOne({
            _id: invoice.enrollmentId,
            userId: invoice.userId,
            courseId: invoice.courseId,
            status: "active",
            periodVersion,
            billingType: "recurring",
            paymentMethod: "card",
            cancelAtPeriodEnd: false,
            cancelledAt: null,
            savedPaymentMethodId: { $ne: null },
          }).session(session);

          if (!enrollment) {
            await BillingInvoice.updateOne(
              { _id: invoice._id },
              {
                $set: {
                  mitChargeStatus: "manual_review",
                  mitNextAttemptAt: null,
                  mitLastErrorCode: "ENROLLMENT_NOT_ELIGIBLE",
                  mitLastErrorMessage:
                    "Enrollment is not eligible for automatic recurring card billing.",
                  mitClaimToken: null,
                  mitClaimedAt: null,
                  mitClaimExpiresAt: null,
                },
              },
              { session },
            );

            claimRef.current = {
              kind: "skipped",
              reason: "enrollment-not-eligible",
            };
            return;
          }

          // -----------------------------------------------------------
          // Verify the active saved card
          // -----------------------------------------------------------

          const savedMethod = await SavedPaymentMethod.findOne({
            _id: enrollment.savedPaymentMethodId,
            userId: enrollment.userId,
            provider: "paymob",
            status: "active",
            revokedAt: null,
          }).session(session);

          if (!savedMethod) {
            await BillingInvoice.updateOne(
              { _id: invoice._id },
              {
                $set: {
                  mitChargeStatus: "manual_review",
                  mitNextAttemptAt: null,
                  mitLastErrorCode: "SAVED_METHOD_UNAVAILABLE",
                  mitLastErrorMessage:
                    "The enrollment's saved payment method is not active.",
                  mitClaimToken: null,
                  mitClaimedAt: null,
                  mitClaimExpiresAt: null,
                },
              },
              { session },
            );

            claimRef.current = {
              kind: "skipped",
              reason: "saved-payment-method-unavailable",
            };
            return;
          }

          // -----------------------------------------------------------
          // Verify the original customer-initiated payment and consent
          // -----------------------------------------------------------

          const originalPayment = await Payment.findOne({
            _id: savedMethod.initialPaymentId,
            userId: enrollment.userId,
            courseId: enrollment.courseId,
            enrollmentId: enrollment._id,
            kind: "initial",
            billingType: "recurring",
            paymentMethod: "card",
            provider: "paymob",
            status: "successful",
            paymobOrderId: savedMethod.initialPaymobOrderId,
            recurringConsentAt: { $ne: null },
            recurringConsentVersion: { $ne: null },
          }).session(session);

          const phoneNumber = originalPayment?.billingPhoneNumber?.trim();

          if (
            !originalPayment ||
            !phoneNumber ||
            !/^\+201[0125]\d{8}$/.test(phoneNumber)
          ) {
            await BillingInvoice.updateOne(
              { _id: invoice._id },
              {
                $set: {
                  mitChargeStatus: "manual_review",
                  mitNextAttemptAt: null,
                  mitLastErrorCode: "INITIAL_PAYMENT_DATA_INVALID",
                  mitLastErrorMessage:
                    "The original consented payment or its billing phone number could not be verified.",
                  mitClaimToken: null,
                  mitClaimedAt: null,
                  mitClaimExpiresAt: null,
                },
              },
              { session },
            );

            claimRef.current = {
              kind: "skipped",
              reason: "initial-payment-data-invalid",
            };
            return;
          }

          // -----------------------------------------------------------
          // Load customer and course details
          // -----------------------------------------------------------

          const [student, course] = await Promise.all([
            User.findById(enrollment.userId)
              .select("name email")
              .session(session)
              .lean(),

            Course.findById(enrollment.courseId)
              .select("title shortDescription")
              .session(session)
              .lean(),
          ]);

          if (
            !student ||
            typeof student.email !== "string" ||
            !course ||
            typeof course.title !== "string" ||
            !course.title.trim()
          ) {
            await BillingInvoice.updateOne(
              { _id: invoice._id },
              {
                $set: {
                  mitChargeStatus: "manual_review",
                  mitNextAttemptAt: null,
                  mitLastErrorCode: "CUSTOMER_OR_COURSE_DATA_MISSING",
                  mitLastErrorMessage:
                    "Customer or course billing information is unavailable.",
                  mitClaimToken: null,
                  mitClaimedAt: null,
                  mitClaimExpiresAt: null,
                },
              },
              { session },
            );

            claimRef.current = {
              kind: "skipped",
              reason: "customer-or-course-data-missing",
            };
            return;
          }

          // -----------------------------------------------------------
          // Find an existing pre-submission Payment, if any
          // -----------------------------------------------------------

          let existingPayment = invoice.mitCurrentPaymentId
            ? await Payment.findById(invoice.mitCurrentPaymentId).session(
                session,
              )
            : null;

          let reuseExistingPayment = false;

          if (existingPayment) {
            const previousDeclineEligibleForRetry =
              invoice.mitChargeStatus === "retry_scheduled" &&
              existingPayment.status === "failed" &&
              existingPayment.mitAttemptStatus === "declined";

            if (previousDeclineEligibleForRetry) {
              existingPayment = null;
            } else {
              const submissionAlreadyStarted =
                existingPayment.mitSubmissionCount === 1 ||
                existingPayment.mitSubmissionStartedAt != null ||
                [
                  "submitting",
                  "submitted",
                  "outcome_unknown",
                  "succeeded",
                  "declined",
                ].includes(existingPayment.mitAttemptStatus);

              if (submissionAlreadyStarted) {
                if (existingPayment.status === "successful") {
                  await BillingInvoice.updateOne(
                    { _id: invoice._id },
                    {
                      $set: {
                        mitChargeStatus: "manual_review",
                        mitNextAttemptAt: null,
                        mitLastErrorCode: "PAYMENT_SETTLEMENT_INCONSISTENT",
                        mitLastErrorMessage:
                          "Payment is successful but its invoice is not settled. Reconciliation is required.",
                        mitClaimToken: null,
                        mitClaimedAt: null,
                        mitClaimExpiresAt: null,
                      },
                    },
                    { session },
                  );
                } else {
                  await Payment.updateOne(
                    {
                      _id: existingPayment._id,
                      status: "pending",
                    },
                    {
                      $set: {
                        mitAttemptStatus: "outcome_unknown",
                        mitOutcomeUnknownAt: now,
                        mitLastErrorCode: "WORKER_RECLAIM_AFTER_SUBMISSION",
                        mitLastErrorMessage:
                          "A previous worker had already started the MIT request. Automatic resubmission is prohibited.",
                        mitClaimId: null,
                        mitClaimedAt: null,
                        mitClaimExpiresAt: null,
                      },
                    },
                    { session },
                  );

                  await BillingInvoice.updateOne(
                    { _id: invoice._id },
                    {
                      $set: {
                        mitChargeStatus: "outcome_unknown",
                        mitOutcomeUnknownAt: now,
                        mitNextAttemptAt: null,
                        mitLastErrorCode: "WORKER_RECLAIM_AFTER_SUBMISSION",
                        mitLastErrorMessage:
                          "A previous MIT submission may have reached Paymob. Reconciliation is required.",
                        mitClaimToken: null,
                        mitClaimedAt: null,
                        mitClaimExpiresAt: null,
                      },
                    },
                    { session },
                  );
                }

                claimRef.current = {
                  kind: "skipped",
                  reason: "previous-mit-submission-requires-reconciliation",
                };
                return;
              }

              if (
                existingPayment.status !== "pending" ||
                existingPayment.mitSubmissionCount !== 0 ||
                !["ready", "creating_intention", "intention_created"].includes(
                  existingPayment.mitAttemptStatus,
                )
              ) {
                await BillingInvoice.updateOne(
                  { _id: invoice._id },
                  {
                    $set: {
                      mitChargeStatus: "manual_review",
                      mitNextAttemptAt: null,
                      mitLastErrorCode: "EXISTING_PAYMENT_STATE_INVALID",
                      mitLastErrorMessage:
                        "Existing renewal Payment cannot safely be reused.",
                      mitClaimToken: null,
                      mitClaimedAt: null,
                      mitClaimExpiresAt: null,
                    },
                  },
                  { session },
                );

                claimRef.current = {
                  kind: "skipped",
                  reason: "existing-payment-state-invalid",
                };
                return;
              }

              reuseExistingPayment = true;
            }
          }

          if (
            !reuseExistingPayment &&
            invoice.mitChargeAttempts >= MAX_MIT_CHARGE_ATTEMPTS
          ) {
            await BillingInvoice.updateOne(
              {
                _id: invoice._id,
                status: "open",
                periodVersion,
                mitChargeStatus: invoice.mitChargeStatus,
                mitChargeAttempts: invoice.mitChargeAttempts,
                mitClaimToken: invoice.mitClaimToken ?? null,
              },
              {
                $set: {
                  mitChargeStatus: "manual_review",
                  mitNextAttemptAt: null,
                  mitLastErrorCode: "MIT_RETRY_LIMIT_REACHED",
                  mitLastErrorMessage: `The maximum of ${MAX_MIT_CHARGE_ATTEMPTS} MIT attempts has been reached.`,
                  mitClaimToken: null,
                  mitClaimedAt: null,
                  mitClaimExpiresAt: null,
                },
              },
              { session },
            );

            claimRef.current = {
              kind: "skipped",
              reason: "mit-retry-limit-reached",
            };

            return;
          }

          const expectedAttemptNumber = reuseExistingPayment
            ? invoice.mitChargeAttempts
            : invoice.mitChargeAttempts + 1;

          if (attemptNumber !== expectedAttemptNumber) {
            claimRef.current = {
              kind: "skipped",
              reason: "stale-or-unexpected-attempt-number",
            };
            return;
          }

          // -----------------------------------------------------------
          // Atomically claim the invoice
          // -----------------------------------------------------------

          const invoiceClaim = await BillingInvoice.updateOne(
            {
              _id: invoice._id,
              status: "open",
              periodVersion,
              mitChargeStatus: invoice.mitChargeStatus,
              mitClaimToken: invoice.mitClaimToken ?? null,
              mitClaimExpiresAt: invoice.mitClaimExpiresAt ?? null,
            },
            {
              $set: {
                mitChargeStatus: "processing",
                mitClaimToken: claimToken,
                mitClaimedAt: now,
                mitClaimExpiresAt: claimExpiresAt,
                mitNextAttemptAt: null,
              },
            },
            { session },
          );

          if (invoiceClaim.modifiedCount !== 1) {
            claimRef.current = {
              kind: "skipped",
              reason: "invoice-claim-race",
            };
            return;
          }

          // -----------------------------------------------------------
          // Create a fresh Payment or reuse a safe pre-submission one
          // -----------------------------------------------------------

          let paymentId: string;
          let checkoutReference: string;

          if (reuseExistingPayment && existingPayment) {
            paymentId = existingPayment._id.toString();
            checkoutReference = existingPayment.checkoutReference;

            const paymentClaim = await Payment.updateOne(
              {
                _id: existingPayment._id,
                status: "pending",
                mitSubmissionCount: 0,
                mitSubmissionStartedAt: null,
              },
              {
                $set: {
                  mitAttemptStatus: "creating_intention",
                  mitClaimId: claimToken,
                  mitClaimedAt: now,
                  mitClaimExpiresAt: claimExpiresAt,
                  paymobIntentionId: null,
                  paymobOrderId: null,
                  mitLastErrorCode: null,
                  mitLastErrorMessage: null,
                },
              },
              { session },
            );

            if (paymentClaim.modifiedCount !== 1) {
              throw new Error(
                "Could not safely reclaim the pre-submission Payment.",
              );
            }
          } else {
            checkoutReference = newCheckoutReference;

            const renewalPayment = new Payment({
              userId: enrollment.userId,
              courseId: enrollment.courseId,
              enrollmentId: enrollment._id,

              kind: "renewal",
              billingType: "recurring",
              paymentMethod: "card",
              billingInvoiceId: invoice._id,

              provider: "paymob",
              amountMinor: invoice.amountMinor,
              currency: invoice.currency,
              status: "pending",

              checkoutReference,
              idempotencyKey: checkoutReference,

              billingPhoneNumber: phoneNumber,
              savedPaymentMethodId: savedMethod._id,

              mitAttemptStatus: "creating_intention",
              mitSubmissionCount: 0,
              mitClaimId: claimToken,
              mitClaimedAt: now,
              mitClaimExpiresAt: claimExpiresAt,
              mitIntentionCreatedAt: null,
              mitSubmissionStartedAt: null,
              mitResponseReceivedAt: null,
              mitOutcomeUnknownAt: null,

              billingPeriodStart: invoice.billingPeriodStart,
              billingPeriodEnd: invoice.billingPeriodEnd,

              paidAt: null,
              failedAt: null,
              expiresAt: null,

              recurringConsentAt: null,
              recurringConsentVersion: null,
            });

            await renewalPayment.save({ session });

            paymentId = renewalPayment._id.toString();

            const paymentLinked = await BillingInvoice.updateOne(
              {
                _id: invoice._id,
                status: "open",
                periodVersion,
                mitClaimToken: claimToken,
                mitChargeStatus: "processing",
              },
              {
                $set: {
                  mitCurrentPaymentId: renewalPayment._id,
                },
                $inc: {
                  mitChargeAttempts: 1,
                },
              },
              { session },
            );

            if (paymentLinked.matchedCount !== 1) {
              throw new Error(
                "Could not link the newly created renewal Payment to its invoice.",
              );
            }
          }

          claimRef.current = {
            kind: "claimed",
            paymentId,
            claimToken,
            savedPaymentMethodId: savedMethod._id.toString(),
            phoneNumber,
            studentName:
              typeof student.name === "string" ? student.name : "Student",
            studentEmail: student.email.trim().toLowerCase(),
            userId: enrollment.userId.toString(),
            enrollmentId: enrollment._id.toString(),
            courseId: enrollment.courseId.toString(),
            courseTitle: course.title.trim(),
            courseDescription:
              typeof course.shortDescription === "string"
                ? course.shortDescription
                : course.title,
            checkoutReference,
            amountMinor: invoice.amountMinor,
            currency: invoice.currency,
          };
        });
      } finally {
        await session.endSession();
      }

      const claim = claimRef.current;

      if (claim.kind !== "claimed") {
        console.info("[BILLING MIT] Charge skipped.", {
          invoiceId,
          periodVersion,
          attemptNumber,
          reason: claim.reason,
        });

        return {
          skipped: true,
          reason: claim.reason,
        };
      }

      // ---------------------------------------------------------------
      // 3. Decrypt the saved card token
      // ---------------------------------------------------------------

      const savedMethod = await SavedPaymentMethod.findOne({
        _id: claim.savedPaymentMethodId,
        userId: claim.userId,
        provider: "paymob",
        status: "active",
        revokedAt: null,
      })
        .select("+encryptedToken")
        .lean();

      if (
        !savedMethod ||
        !savedMethod.encryptedToken ||
        !Number.isSafeInteger(savedMethod.encryptionKeyVersion) ||
        savedMethod.encryptionKeyVersion < 1
      ) {
        await markMitManualReview({
          invoiceId,
          paymentId: claim.paymentId,
          claimToken: claim.claimToken,
          code: "SAVED_TOKEN_UNAVAILABLE",
          message: "Encrypted saved-card token could not be loaded.",
        });

        return {
          skipped: true,
          reason: "saved-token-unavailable",
        };
      }

      let rawSavedCardToken: string;

      try {
        rawSavedCardToken = decryptPaymobToken(
          savedMethod.encryptedToken,
          savedMethod.encryptionKeyVersion,
        );
      } catch (error) {
        await markMitManualReview({
          invoiceId,
          paymentId: claim.paymentId,
          claimToken: claim.claimToken,
          code: "SAVED_TOKEN_DECRYPTION_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "Saved-card token decryption failed.",
        });

        return {
          skipped: true,
          reason: "saved-token-decryption-failed",
        };
      }

      // ---------------------------------------------------------------
      // 4. Create the MOTO Intention
      // ---------------------------------------------------------------

      const { firstName, lastName } = getMitNameParts(claim.studentName);

      const intentionPayload = {
        amount: claim.amountMinor,
        currency: claim.currency,
        payment_methods: [integrationId],

        items: [
          {
            name: claim.courseTitle.slice(0, 255),
            amount: claim.amountMinor,
            description: claim.courseDescription.slice(0, 255),
            quantity: 1,
          },
        ],

        billing_data: {
          apartment: "NA",
          first_name: firstName,
          last_name: lastName,
          street: "NA",
          building: "NA",
          phone_number: claim.phoneNumber,
          city: "Cairo",
          country: "EGY",
          email: claim.studentEmail,
          floor: "NA",
          postal_code: "NA",
          state: "Cairo",
        },

        extras: {
          crest_payment_id: claim.paymentId,
          crest_enrollment_id: (
            await Payment.findById(claim.paymentId)
              .select("enrollmentId")
              .lean()
          )?.enrollmentId?.toString(),
          crest_invoice_id: invoiceId,
          crest_period_version: periodVersion,
          billing_type: "recurring",
          payment_method: "card",
        },

        special_reference: claim.checkoutReference,
        expiration: 1800,
        notification_url: notificationUrl.toString(),
      };

      let intentionResponse: Response;

      try {
        intentionResponse = await fetch(
          "https://accept.paymob.com/v1/intention/",
          {
            method: "POST",
            headers: {
              Authorization: `Token ${secretKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify(intentionPayload),
            cache: "no-store",
            signal: AbortSignal.timeout(MIT_REQUEST_TIMEOUT_MS),
          },
        );
      } catch (error) {
        // Intention creation does not itself submit the card charge.
        // Releasing this claim is safe because mitSubmissionStartedAt
        // has not been written.
        await releaseMitClaimBeforeSubmission({
          invoiceId,
          paymentId: claim.paymentId,
          claimToken: claim.claimToken,
          code: "MOTO_INTENTION_REQUEST_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "Could not contact Paymob to create the MOTO intention.",
        });

        throw error;
      }

      const intentionData = await readProviderResponse(intentionResponse);

      if (!intentionResponse.ok) {
        const message =
          typeof intentionData?.message === "string"
            ? intentionData.message
            : `Paymob MOTO Intention returned HTTP ${intentionResponse.status}.`;

        if (intentionResponse.status >= 400 && intentionResponse.status < 500) {
          await markMitManualReview({
            invoiceId,
            paymentId: claim.paymentId,
            claimToken: claim.claimToken,
            code: `MOTO_INTENTION_${intentionResponse.status}`,
            message,
          });

          return {
            skipped: true,
            reason: "moto-intention-rejected",
          };
        }

        await releaseMitClaimBeforeSubmission({
          invoiceId,
          paymentId: claim.paymentId,
          claimToken: claim.claimToken,
          code: `MOTO_INTENTION_${intentionResponse.status}`,
          message,
        });

        throw new Error(message);
      }

      const paymentKeys = Array.isArray(intentionData?.payment_keys)
        ? intentionData.payment_keys
        : [];

      const firstPaymentKey = paymentKeys[0];

      const motoPaymentKey =
        typeof firstPaymentKey === "object" &&
        firstPaymentKey !== null &&
        !Array.isArray(firstPaymentKey) &&
        typeof (firstPaymentKey as Record<string, unknown>).key === "string"
          ? String((firstPaymentKey as Record<string, unknown>).key)
          : "";

      const paymobIntentionId = readProviderId(intentionData?.id);

      const paymobOrderId =
        readProviderId(intentionData?.intention_order_id) ??
        (typeof firstPaymentKey === "object" &&
        firstPaymentKey !== null &&
        !Array.isArray(firstPaymentKey)
          ? readProviderId(
              (firstPaymentKey as Record<string, unknown>).order_id,
            )
          : null);

      if (!motoPaymentKey || !paymobIntentionId || !paymobOrderId) {
        await markMitManualReview({
          invoiceId,
          paymentId: claim.paymentId,
          claimToken: claim.claimToken,
          code: "MOTO_INTENTION_RESPONSE_INCOMPLETE",
          message:
            "Paymob did not return the required intention ID, order ID, and payment key.",
        });

        return {
          skipped: true,
          reason: "moto-intention-response-incomplete",
        };
      }

      // The payment key stays in memory. We do not persist it or log it.
      const intentionSaved = await Payment.updateOne(
        {
          _id: claim.paymentId,
          status: "pending",
          mitClaimId: claim.claimToken,
          mitSubmissionCount: 0,
          mitSubmissionStartedAt: null,
        },
        {
          $set: {
            paymobIntentionId,
            paymobOrderId,
            mitAttemptStatus: "intention_created",
            mitIntentionCreatedAt: new Date(),
          },
        },
      );

      if (intentionSaved.modifiedCount !== 1) {
        // The claim may have been lost. Crucially, do not submit the
        // payment request without confirming local ownership.
        return {
          skipped: true,
          reason: "payment-claim-lost-before-submission",
        };
      }

      // ---------------------------------------------------------------
      // 5. Persist the one-time submission marker atomically
      // ---------------------------------------------------------------

      let submissionAuthorized = false;
      const submissionAt = new Date();
      const submissionLeaseExpiry = new Date(
        submissionAt.getTime() + MIT_CLAIM_LEASE_MS,
      );

      const submissionSession = await mongoose.startSession();

      try {
        await submissionSession.withTransaction(async () => {
          const [
            currentInvoice,
            currentPayment,
            currentEnrollment,
            currentMethod,
          ] = await Promise.all([
            // Verify the exact invoice being charged.
            BillingInvoice.findOne({
              _id: invoiceId,
              userId: claim.userId,
              enrollmentId: claim.enrollmentId,
              courseId: claim.courseId,
              periodVersion,
              status: "open",
              billingType: "recurring",
              paymentMethod: "card",
              amountMinor: claim.amountMinor,
              currency: claim.currency,
              dueAt: { $gt: submissionAt },
              mitChargeStatus: "processing",
              mitCurrentPaymentId: claim.paymentId,
              mitClaimToken: claim.claimToken,
            }).session(submissionSession),

            // Verify the exact renewal Payment belonging to this invoice.
            Payment.findOne({
              _id: claim.paymentId,
              userId: claim.userId,
              enrollmentId: claim.enrollmentId,
              courseId: claim.courseId,
              billingInvoiceId: invoiceId,
              savedPaymentMethodId: claim.savedPaymentMethodId,
              kind: "renewal",
              billingType: "recurring",
              paymentMethod: "card",
              amountMinor: claim.amountMinor,
              currency: claim.currency,
              status: "pending",
              mitClaimId: claim.claimToken,
              mitAttemptStatus: "intention_created",
              mitSubmissionCount: 0,
              mitSubmissionStartedAt: null,
              paymobOrderId,
              paymobIntentionId,
            }).session(submissionSession),

            // Verify the exact enrollment associated with this invoice.
            Enrollment.findOne({
              _id: claim.enrollmentId,
              userId: claim.userId,
              courseId: claim.courseId,
              savedPaymentMethodId: claim.savedPaymentMethodId,
              status: "active",
              periodVersion,
              billingType: "recurring",
              paymentMethod: "card",
              cancelAtPeriodEnd: false,
              cancelledAt: null,
            }).session(submissionSession),

            // Verify that the exact saved card is still active and belongs to the student.
            SavedPaymentMethod.findOne({
              _id: claim.savedPaymentMethodId,
              userId: claim.userId,
              provider: "paymob",
              status: "active",
              revokedAt: null,
            }).session(submissionSession),
          ]);

          if (
            !currentInvoice ||
            !currentPayment ||
            !currentEnrollment ||
            !currentMethod
          ) {
            const invoiceManualReview = await BillingInvoice.updateOne(
              {
                _id: invoiceId,
                mitCurrentPaymentId: claim.paymentId,
                mitClaimToken: claim.claimToken,
                status: "open",
              },
              {
                $set: {
                  mitChargeStatus: "manual_review",
                  mitNextAttemptAt: null,
                  mitLastErrorCode: "MIT_PRE_SUBMISSION_VALIDATION_FAILED",
                  mitLastErrorMessage:
                    "Invoice, Payment, enrollment, or saved card changed before the MIT submission.",
                  mitClaimToken: null,
                  mitClaimedAt: null,
                  mitClaimExpiresAt: null,
                },
              },
              { session: submissionSession },
            );

            const paymentManualReview = await Payment.updateOne(
              {
                _id: claim.paymentId,
                status: "pending",
                mitClaimId: claim.claimToken,
                mitSubmissionStartedAt: null,
                mitSubmissionCount: 0,
              },
              {
                $set: {
                  mitAttemptStatus: "manual_review",
                  mitLastErrorCode: "MIT_PRE_SUBMISSION_VALIDATION_FAILED",
                  mitLastErrorMessage:
                    "The saved payment method or enrollment changed before the MIT submission.",
                  mitClaimId: null,
                  mitClaimedAt: null,
                  mitClaimExpiresAt: null,
                },
              },
              { session: submissionSession },
            );

            if (
              invoiceManualReview.matchedCount !== 1 ||
              paymentManualReview.matchedCount !== 1
            ) {
              throw new Error(
                "Could not atomically move the invoice and Payment to manual review.",
              );
            }

            return;
          }

          const paymentStarted = await Payment.updateOne(
            {
              _id: currentPayment._id,
              status: "pending",
              mitClaimId: claim.claimToken,
              mitAttemptStatus: "intention_created",
              mitSubmissionCount: 0,
              mitSubmissionStartedAt: null,
            },
            {
              $set: {
                mitAttemptStatus: "submitting",
                mitSubmissionStartedAt: submissionAt,
                mitClaimExpiresAt: submissionLeaseExpiry,
              },
              $inc: {
                mitSubmissionCount: 1,
              },
            },
            { session: submissionSession },
          );

          const invoiceStarted = await BillingInvoice.updateOne(
            {
              _id: currentInvoice._id,
              status: "open",
              mitChargeStatus: "processing",
              mitCurrentPaymentId: currentPayment._id,
              mitClaimToken: claim.claimToken,
            },
            {
              $set: {
                mitLastAttemptAt: submissionAt,
                mitClaimExpiresAt: submissionLeaseExpiry,
              },
            },
            { session: submissionSession },
          );

          if (
            paymentStarted.modifiedCount !== 1 ||
            invoiceStarted.modifiedCount !== 1
          ) {
            throw new Error(
              "Could not atomically record the MIT submission marker.",
            );
          }

          submissionAuthorized = true;
        });
      } finally {
        await submissionSession.endSession();
      }

      if (!submissionAuthorized) {
        return {
          skipped: true,
          reason: "mit-submission-not-authorized",
        };
      }

      // ---------------------------------------------------------------
      // 6. Execute the MIT request exactly once
      // ---------------------------------------------------------------

      let payResponse: Response;

      try {
        // Paymob's saved-card MIT Pay request uses the MOTO payment key.
        // The official collection specifies Content-Type but no separate
        // Authorization header for this endpoint.
        payResponse = await fetch(
          "https://accept.paymob.com/api/acceptance/payments/pay",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              source: {
                identifier: rawSavedCardToken,
                subtype: "TOKEN",
              },
              payment_token: motoPaymentKey,
            }),
            cache: "no-store",
            signal: AbortSignal.timeout(MIT_REQUEST_TIMEOUT_MS),
          },
        );
      } catch (error) {
        // The request may have reached Paymob even though we did not receive
        // a response. Never retry this Payment automatically.
        await markMitOutcomeUnknown({
          invoiceId,
          paymentId: claim.paymentId,
          claimToken: claim.claimToken,
          code: "MIT_REQUEST_OUTCOME_UNKNOWN",
          message:
            error instanceof Error
              ? error.message
              : "The Paymob MIT request ended without a confirmed response.",
        });

        return {
          submitted: true,
          outcome: "unknown",
          reconciliationRequired: true,
        };
      } finally {
        // Do not retain the decrypted token in any persistent record.
        rawSavedCardToken = "";
      }

      const payResponseData = await readProviderResponse(payResponse);

      if (
        !payResponse.ok ||
        !payResponseData ||
        (typeof payResponseData.success !== "boolean" &&
          typeof payResponseData.pending !== "boolean")
      ) {
        await markMitOutcomeUnknown({
          invoiceId,
          paymentId: claim.paymentId,
          claimToken: claim.claimToken,
          code: `MIT_RESPONSE_UNCONFIRMED_${payResponse.status}`,
          message:
            "Paymob did not return a recognizable final MIT response. Reconciliation is required before another attempt.",
        });

        return {
          submitted: true,
          outcome: "unknown",
          reconciliationRequired: true,
        };
      }

      // ---------------------------------------------------------------
      // 7. Record the response, but do not settle the Payment here
      // ---------------------------------------------------------------

      const responseReceivedAt = new Date();

      const providerMessage =
        typeof payResponseData.data === "object" &&
        payResponseData.data !== null &&
        !Array.isArray(payResponseData.data) &&
        typeof (payResponseData.data as Record<string, unknown>).message ===
          "string"
          ? String(
              (payResponseData.data as Record<string, unknown>).message,
            ).slice(0, 500)
          : null;

      const providerResponseCode =
        typeof payResponseData.txn_response_code === "string"
          ? payResponseData.txn_response_code.slice(0, 100)
          : null;

      const paymentResponseUpdate = await Payment.updateOne(
        {
          _id: claim.paymentId,
          status: "pending",
          mitClaimId: claim.claimToken,
          mitSubmissionCount: 1,
          mitSubmissionStartedAt: { $ne: null },
          mitAttemptStatus: "submitting",
        },
        {
          $set: {
            // A response is recorded as submitted. The verified transaction
            // webhook remains authoritative for success or decline.
            mitAttemptStatus: "submitted",
            mitResponseReceivedAt: responseReceivedAt,
            mitLastErrorCode:
              payResponseData.success === false
                ? (providerResponseCode ?? "PAYMOB_REPORTED_FAILURE")
                : null,
            mitLastErrorMessage:
              payResponseData.success === false
                ? (providerMessage ??
                  "Paymob reported an unsuccessful response.")
                : null,
          },
        },
      );

      if (paymentResponseUpdate.modifiedCount !== 1) {
        const latestPayment = await Payment.findById(claim.paymentId)
          .select("status mitAttemptStatus")
          .lean();

        if (
          latestPayment?.status === "successful" &&
          latestPayment.mitAttemptStatus === "succeeded"
        ) {
          return {
            submitted: true,
            outcome: "already-settled-by-webhook",
          };
        }

        // A response was received after local ownership changed.
        // Do not submit again or overwrite a newer state.
        return {
          submitted: true,
          outcome: "state-changed",
          reconciliationRequired: true,
        };
      }

      console.info("[BILLING MIT] Paymob response received.", {
        invoiceId,
        paymentId: claim.paymentId,
        periodVersion,
        attemptNumber,
        httpStatus: payResponse.status,
        providerSuccess: payResponseData.success ?? null,
        providerPending: payResponseData.pending ?? null,
        providerResponseCode,
      });

      return {
        submitted: true,
        outcome:
          payResponseData.success === true
            ? "awaiting-verified-webhook"
            : payResponseData.pending === true
              ? "pending"
              : "awaiting-decline-webhook",
        paymentId: claim.paymentId,
      };
    });
  },
);

export const billingFunctions = [
  sendRenewalReminder,
  processRenewalDeadline,
  recoverRenewalReminders,
  recoverBillingSchedules,
  recoverRecurringCardCharges,
  processRecurringCardCharge,
];
