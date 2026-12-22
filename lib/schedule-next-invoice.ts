import { randomUUID } from "node:crypto";
import { Types } from "mongoose";

import { connectToDatabase } from "@/lib/database";
import { inngest } from "@/lib/inngest/client";

import Enrollment from "@/models/Enrollment";
import BillingInvoice from "@/models/BillingInvoice";
import SavedPaymentMethod from "@/models/SavedPaymentMethod";
import Payment from "@/models/Payment";

const FIVE_DAYS_MS = 5 * 24 * 60 * 60 * 1000;

// Initiate automatic card renewal 15 minutes before the invoice deadline.
// This gives the provider time to process the charge before access expires.
const MIT_CHARGE_LEAD_MS = 15 * 60 * 1000;

const VALID_BILLING_INTERVALS = [7, 15, 30, 60, 90, 180, 360];
const SCHEDULE_LEASE_MS = 15 * 60 * 1000;

export async function createAndScheduleNextBillingInvoice(
  enrollmentId: string,
) {
  if (!Types.ObjectId.isValid(enrollmentId)) {
    throw new Error("Invalid enrollment ID.");
  }

  await connectToDatabase();

  const enrollment = await Enrollment.findById(enrollmentId).lean();

  if (!enrollment || enrollment.status !== "active") {
    return null;
  }

  if (enrollment.cancelAtPeriodEnd || enrollment.cancelledAt != null) {
    return null;
  }

  if (enrollment.periodVersion < 1) {
    throw new Error("Enrollment has no confirmed billing period.");
  }

  if (
    !Number.isSafeInteger(enrollment.amountMinor) ||
    enrollment.amountMinor < 1 ||
    enrollment.currency !== "EGP"
  ) {
    throw new Error("Enrollment has invalid billing amount or currency.");
  }

  if (!VALID_BILLING_INTERVALS.includes(enrollment.billingIntervalDays)) {
    throw new Error("Enrollment has an invalid billing interval.");
  }

  const isRecurringCard =
    enrollment.billingType === "recurring" &&
    enrollment.paymentMethod === "card";

  // ---------------------------------------------------------------
  // 1. Validate the billing method
  // ---------------------------------------------------------------

  if (isRecurringCard) {
    // Do not automatically charge locally while an old Paymob
    // Subscription Module subscription could still be charging.
    if (
      enrollment.paymobSubscriptionId ||
      ["pending", "active", "past_due"].includes(
        enrollment.paymobSubscriptionStatus,
      )
    ) {
      console.warn(
        "[BILLING] Local MIT scheduling skipped for a legacy Paymob subscription.",
        { enrollmentId },
      );

      return null;
    }

    if (!enrollment.savedPaymentMethodId) {
      console.warn(
        "[BILLING] Card invoice not scheduled: no saved payment method is linked.",
        { enrollmentId },
      );

      // The token callback must call this function again after activation.
      return null;
    }

    const savedMethod = await SavedPaymentMethod.findOne({
      _id: enrollment.savedPaymentMethodId,
      userId: enrollment.userId,
      provider: "paymob",
      status: "active",
      revokedAt: null,
    }).lean();

    if (!savedMethod) {
      throw new Error(
        "Enrollment references an unavailable or inactive saved payment method.",
      );
    }

    const initialPayment = await Payment.findOne({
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
    })
      .select("_id")
      .lean();

    if (!initialPayment) {
      throw new Error(
        "Saved payment method is not linked to a successful consented initial payment.",
      );
    }
  } else if (
    enrollment.billingType !== "manual" ||
    enrollment.paymentMethod !== "wallet"
  ) {
    throw new Error("Unsupported enrollment billing configuration.");
  }

  // ---------------------------------------------------------------
  // 2. Determine the next billing period
  // ---------------------------------------------------------------

  const dueDateSource = enrollment.nextBillingAt ?? enrollment.currentPeriodEnd;

  if (!dueDateSource) {
    throw new Error("Enrollment has no next billing date.");
  }

  const dueAt = new Date(dueDateSource);

  if (Number.isNaN(dueAt.getTime())) {
    throw new Error("Enrollment has an invalid next billing date.");
  }

  const periodStart = new Date(dueAt);
  const periodEnd = new Date(dueAt);

  periodEnd.setUTCDate(periodEnd.getUTCDate() + enrollment.billingIntervalDays);

  if (periodEnd.getTime() <= periodStart.getTime()) {
    throw new Error("Calculated billing period is invalid.");
  }

  const now = new Date();

  const mitChargeAt = new Date(
    Math.max(now.getTime(), dueAt.getTime() - MIT_CHARGE_LEAD_MS),
  );

  // ---------------------------------------------------------------
  // 3. Create or retrieve the immutable invoice snapshot
  // ---------------------------------------------------------------

  const invoice = await BillingInvoice.findOneAndUpdate(
    {
      enrollmentId: enrollment._id,
      periodVersion: enrollment.periodVersion,
    },
    {
      $setOnInsert: {
        userId: enrollment.userId,
        courseId: enrollment.courseId,
        enrollmentId: enrollment._id,

        periodVersion: enrollment.periodVersion,

        billingType: enrollment.billingType,
        paymentMethod: enrollment.paymentMethod,

        amountMinor: enrollment.amountMinor,
        currency: enrollment.currency,

        billingPeriodStart: periodStart,
        billingPeriodEnd: periodEnd,
        dueAt,

        // New recurring-card invoices start in the scheduled state.
        mitChargeStatus: isRecurringCard ? "scheduled" : "not_applicable",
        mitChargeAttempts: 0,
        mitCurrentPaymentId: null,
        mitClaimToken: null,
        mitClaimedAt: null,
        mitClaimExpiresAt: null,
        mitNextAttemptAt: isRecurringCard ? mitChargeAt : null,
        mitLastAttemptAt: null,
        mitOutcomeUnknownAt: null,
        mitLastErrorCode: null,
        mitLastErrorMessage: null,

        scheduleStatus: "pending",
        scheduleAttempts: 0,
        scheduleClaimToken: null,
        scheduleClaimedAt: null,
        scheduleError: null,
      },
    },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    },
  );

  if (!invoice) {
    throw new Error("Unable to create the billing invoice.");
  }

  if (invoice.status !== "open") {
    return invoice;
  }

  // ---------------------------------------------------------------
  // 4. Safely initialize older recurring-card invoices
  // ---------------------------------------------------------------

  if (isRecurringCard) {
    const previousRenewalPayment = await Payment.exists({
      billingInvoiceId: invoice._id,
      kind: "renewal",
      billingType: "recurring",
      paymentMethod: "card",
    });

    if (previousRenewalPayment) {
      // An older renewal Payment exists without the new MIT lifecycle
      // being established. Do not risk submitting another charge.
      await BillingInvoice.updateOne(
        {
          _id: invoice._id,
          status: "open",
          mitChargeStatus: { $in: ["not_applicable", null] },
        },
        {
          $set: {
            mitChargeStatus: "manual_review",
            mitNextAttemptAt: null,
            mitLastErrorCode: "LEGACY_RENEWAL_PAYMENT_EXISTS",
            mitLastErrorMessage:
              "An existing renewal payment requires reconciliation before local MIT scheduling.",
          },
        },
      );
    } else {
      // Migrate invoices created before MIT scheduling fields existed.
      // This only initializes invoices that have never had a charge attempt.
      await BillingInvoice.updateOne(
        {
          _id: invoice._id,
          status: "open",
          mitChargeStatus: { $in: ["not_applicable", null] },
          mitChargeAttempts: { $in: [0, null] },
          mitCurrentPaymentId: null,
          mitOutcomeUnknownAt: null,
        },
        {
          $set: {
            mitChargeStatus: "scheduled",
            mitNextAttemptAt: mitChargeAt,
          },
        },
      );

      // Recover a scheduled invoice missing its next-attempt timestamp.
      await BillingInvoice.updateOne(
        {
          _id: invoice._id,
          status: "open",
          mitChargeStatus: { $in: ["scheduled", "retry_scheduled"] },
          mitNextAttemptAt: null,
          mitOutcomeUnknownAt: null,
        },
        {
          $set: {
            mitNextAttemptAt: mitChargeAt,
          },
        },
      );
    }
  }

  const currentInvoice = await BillingInvoice.findById(invoice._id);

  if (!currentInvoice) {
    throw new Error("Billing invoice disappeared after scheduling.");
  }

  if (currentInvoice.status !== "open") {
    return currentInvoice;
  }

  if (currentInvoice.scheduleStatus === "scheduled") {
    return currentInvoice;
  }

  // ---------------------------------------------------------------
  // 5. Prepare reminder and deadline events
  // ---------------------------------------------------------------

  const invoiceId = currentInvoice._id.toString();
  const periodVersion = currentInvoice.periodVersion;

  const reminderAt = currentInvoice.dueAt.getTime() - FIVE_DAYS_MS;

  const reminderEvent = {
    id: `billing-reminder-${invoiceId}`,
    name: "billing/renewal.reminder" as const,
    ts: Math.max(Date.now(), reminderAt),
    data: {
      invoiceId,
      periodVersion,
    },
  };

  const deadlineEvent = {
    id: `billing-deadline-${invoiceId}`,
    name: "billing/renewal.deadline" as const,
    ts: currentInvoice.dueAt.getTime(),
    data: {
      invoiceId,
      periodVersion,
    },
  };

  // ---------------------------------------------------------------
  // 6. Prepare the MIT charge event
  // ---------------------------------------------------------------

  const dispatchNow = Date.now();

  const shouldDispatchMitCharge =
    isRecurringCard &&
    currentInvoice.dueAt.getTime() > dispatchNow &&
    (currentInvoice.mitChargeStatus === "scheduled" ||
      currentInvoice.mitChargeStatus === "retry_scheduled") &&
    currentInvoice.mitOutcomeUnknownAt == null &&
    currentInvoice.mitNextAttemptAt != null &&
    currentInvoice.mitNextAttemptAt.getTime() < currentInvoice.dueAt.getTime();

  const scheduleClaimToken = randomUUID();
  const scheduleNow = new Date();
  const scheduleLeaseExpiredAt = new Date(
    scheduleNow.getTime() - SCHEDULE_LEASE_MS,
  );
  const claimedInvoice = await BillingInvoice.findOneAndUpdate(
    {
      _id: currentInvoice._id,
      status: "open",
      $or: [
        { scheduleStatus: { $in: ["pending", "failed", null] } },
        {
          scheduleStatus: "scheduling",
          scheduleClaimedAt: { $lte: scheduleLeaseExpiredAt },
        },
        { scheduleStatus: "scheduling", scheduleClaimedAt: null },
      ],
    },
    {
      $set: {
        scheduleStatus: "scheduling",
        scheduleClaimToken,
        scheduleClaimedAt: scheduleNow,
        scheduleError: null,
      },
      $inc: { scheduleAttempts: 1 },
    },
    { new: true },
  );

  if (!claimedInvoice) {
    return BillingInvoice.findById(currentInvoice._id);
  }

  try {
    if (shouldDispatchMitCharge) {
    const attemptNumber = (currentInvoice.mitChargeAttempts ?? 0) + 1;

    const chargeEvent = {
      id: `billing-charge-${invoiceId}-attempt-${attemptNumber}`,
      name: "billing/renewal.charge" as const,
      ts: Math.max(dispatchNow, currentInvoice.mitNextAttemptAt.getTime()),
      data: {
        invoiceId,
        periodVersion,
        attemptNumber,
      },
    };

    await inngest.send([reminderEvent, deadlineEvent, chargeEvent]);

    console.info("[BILLING] Recurring card invoice scheduled.", {
      invoiceId,
      enrollmentId,
      periodVersion,
      attemptNumber,
      dueAt: currentInvoice.dueAt.toISOString(),
      chargeAt: currentInvoice.mitNextAttemptAt!.toISOString(),
    });
  } else {
      await inngest.send([reminderEvent, deadlineEvent]);

    console.info("[BILLING] Renewal invoice scheduled.", {
      invoiceId,
      enrollmentId,
      periodVersion,
      billingType: currentInvoice.billingType,
      paymentMethod: currentInvoice.paymentMethod,
      mitChargeStatus: currentInvoice.mitChargeStatus,
      dueAt: currentInvoice.dueAt.toISOString(),
      reminderAt: new Date(reminderAt).toISOString(),
    });
    }

    const scheduled = await BillingInvoice.findOneAndUpdate(
      {
        _id: currentInvoice._id,
        status: "open",
        scheduleStatus: "scheduling",
        scheduleClaimToken,
      },
      {
        $set: { scheduleStatus: "scheduled" },
        $unset: { scheduleClaimToken: 1, scheduleClaimedAt: 1 },
      },
      { new: true },
    );

    if (!scheduled) {
      throw new Error("Billing schedule lease was lost before finalization.");
    }
  } catch (error) {
    await BillingInvoice.updateOne(
      {
        _id: currentInvoice._id,
        status: "open",
        scheduleStatus: "scheduling",
        scheduleClaimToken,
      },
      {
        $set: {
          scheduleStatus: "failed",
          scheduleError:
            error instanceof Error
              ? error.message.slice(0, 1000)
              : "Unable to dispatch billing events.",
        },
        $unset: { scheduleClaimToken: 1, scheduleClaimedAt: 1 },
      },
    );
    throw error;
  }

  return currentInvoice;
}
