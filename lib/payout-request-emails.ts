import * as Sentry from "@sentry/nextjs";

import { getResendFromEmail, resend } from "@/lib/resend";
import {
  renderPayoutEmail,
  type PayoutEmailEvent,
} from "@/lib/payout-email-templates";
import type { PayoutRequestDto } from "@/lib/payouts/types";
import PayoutsRequest from "@/models/PayoutsRequest";

const PRIMARY_PAYOUT_OWNER_EMAIL = "moabedd05@gmail.com";
const ADDITIONAL_PAYOUT_ADMIN_EMAIL = "ainaaabed@gmail.com";
const senderPattern = /^(?:[^<>@\r\n]+\s<)?[^<>@\s]+@[^<>@\s]+>?$/;

function configuredAdminEmails(): string[] {
  const configured = (process.env.PAYOUT_ADMIN_NOTIFICATION_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter((email) => senderPattern.test(email));
  const recipients = new Set([
    PRIMARY_PAYOUT_OWNER_EMAIL,
    ADDITIONAL_PAYOUT_ADMIN_EMAIL,
    ...configured,
  ]);

  return [...recipients];
}

function eventForRequest(request: PayoutRequestDto): PayoutEmailEvent {
  if (request.status === "successful") {
    return "successful";
  }

  if (request.status === "failed") {
    return "failed";
  }

  if (request.status === "reversed") {
    return "reversed";
  }

  if (request.status === "processing" || request.status === "submitted") {
    return "processing";
  }

  if (request.status === "requires_review" || request.status === "submission_unknown") {
    return "requires_review";
  }

  return "created";
}

function subjectForEvent(event: PayoutEmailEvent, reference: string): string {
  if (event === "created") {
    return `New withdrawal request — ${reference}`;
  }

  if (event === "processing") {
    return `Withdrawal processing update — ${reference}`;
  }

  if (event === "requires_review") {
    return `Withdrawal requires review — ${reference}`;
  }

  if (event === "successful") {
    return `Withdrawal completed — ${reference}`;
  }

  if (event === "reversed") {
    return `Withdrawal reversed — ${reference}`;
  }

  return `Withdrawal failed — ${reference}`;
}

function safeErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "Email delivery failed.";
  return message.replace(/(?:Bearer|token|secret|password)\s+[^\s]+/gi, "$1 [redacted]").slice(0, 1000);
}

async function sendEmail(input: {
  to: string;
  subject: string;
  request: PayoutRequestDto;
  event: PayoutEmailEvent;
  detailed: boolean;
  recipientName: string;
  from: string;
  idempotencyKey: string;
}): Promise<Date> {
  const content = await renderPayoutEmail({
    request: input.request,
    event: input.event,
    detailed: input.detailed,
    recipientName: input.recipientName,
  });
  const response = await resend.emails.send(
    {
      from: input.from,
      to: [input.to],
      subject: input.subject,
      html: content.html,
      text: content.text,
    },
    { idempotencyKey: input.idempotencyKey },
  );

  if (response.error || !response.data?.id) {
    throw new Error("Resend did not accept the payout notification.");
  }

  return new Date();
}

function deliveryResult(
  result: PromiseSettledResult<Date>,
): { status: "sent" | "failed"; error: string | null; sentAt: Date | null } {
  if (result.status === "fulfilled") {
    return { status: "sent", error: null, sentAt: result.value };
  }

  return {
    status: "failed",
    error: safeErrorMessage(result.reason),
    sentAt: null,
  };
}

export async function sendPayoutRequestNotifications(
  request: PayoutRequestDto,
): Promise<{
  adminStatus: "sent" | "failed" | "not_configured";
  requesterStatus: "sent" | "failed" | "not_configured";
  lastError: string | null;
}> {
  const from = getResendFromEmail();
  if (!process.env.RESEND_API_KEY || !from) {
    const error = "Resend email configuration is incomplete.";
    Sentry.captureMessage("Payout notification email configuration is incomplete.", {
      level: "error",
      extra: { requestId: request.id },
    });
    await PayoutsRequest.updateOne(
      { _id: request.id },
      {
        $set: {
          adminNotificationStatus: "not_configured",
          requesterNotificationStatus: "not_configured",
          adminNotificationError: error,
          requesterNotificationError: error,
          adminNotificationSentAt: null,
          requesterNotificationSentAt: null,
          lastNotificationError: error,
        },
      },
    );
    return {
      adminStatus: "not_configured",
      requesterStatus: "not_configured",
      lastError: error,
    };
  }

  const event = eventForRequest(request);
  const requesterSubject = event === "created"
    ? "Your withdrawal request is pending — CrestInEnglish"
    : subjectForEvent(event, request.reference);
  const adminEmails = configuredAdminEmails();
  const adminResults = await Promise.allSettled(
    adminEmails.map((email) =>
      sendEmail({
        to: email,
        subject: subjectForEvent(event, request.reference),
        request,
        event,
        detailed: email === PRIMARY_PAYOUT_OWNER_EMAIL,
        recipientName: email === PRIMARY_PAYOUT_OWNER_EMAIL ? "Payout owner" : "Administrator",
        from,
        idempotencyKey: `payout-request/${request.id}/${event}/admin/${email}`,
      }),
    ),
  );
  const requesterResult = await Promise.allSettled([
    sendEmail({
      to: request.requesterEmail,
      subject: requesterSubject,
      request,
      event,
      detailed: false,
      recipientName: request.requesterName,
      from,
      idempotencyKey: `payout-request/${request.id}/${event}/requester/${request.requesterEmail}`,
    }),
  ]);
  const errors = [...adminResults, ...requesterResult]
    .filter((result): result is PromiseRejectedResult => result.status === "rejected")
    .map((result) => safeErrorMessage(result.reason));
  const adminDelivery = adminResults.map(deliveryResult);
  const requesterDelivery = requesterResult.map(deliveryResult);
  const adminStatus = adminDelivery.every((result) => result.status === "sent") ? "sent" : "failed";
  const requesterStatus = requesterDelivery.every((result) => result.status === "sent") ? "sent" : "failed";
  const adminError = adminDelivery.find((result) => result.error)?.error ?? null;
  const requesterError = requesterDelivery.find((result) => result.error)?.error ?? null;
  const lastError = errors[0] ?? null;

  await PayoutsRequest.updateOne(
    { _id: request.id },
    {
      $set: {
        adminNotificationStatus: adminStatus,
        requesterNotificationStatus: requesterStatus,
        adminNotificationError: adminError,
        requesterNotificationError: requesterError,
        adminNotificationSentAt:
          adminStatus === "sent" ? new Date() : null,
        requesterNotificationSentAt:
          requesterStatus === "sent" ? new Date() : null,
        lastNotificationError: lastError,
      },
    },
  );

  if (lastError) {
    Sentry.captureMessage("Payout notification delivery was incomplete.", {
      level: "warning",
      extra: { requestId: request.id, event, error: lastError },
    });
  }

  return { adminStatus, requesterStatus, lastError };
}
