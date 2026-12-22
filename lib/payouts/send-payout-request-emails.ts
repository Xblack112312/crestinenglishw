import { Resend } from "resend";

import type {
  IPayoutDestinationSnapshot,
  PayoutNotificationStatus,
} from "@/models/PayoutsRequest";

interface PayoutRequestEmailInput {
  reference: string;
  requesterName: string;
  requesterEmail: string;
  currency: string;
  grossAmountMinor: number;
  netPayoutAmountMinor: number;
  destinationSnapshot: IPayoutDestinationSnapshot;
  expectedProcessingWindow: string;
  createdAt?: Date;
}

interface DeliveryResult {
  status: PayoutNotificationStatus;
  error: string | null;
  sentAt: Date | null;
}

const ADMIN_EMAIL = "moabedd05@gmail.com";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[character];
  });
}

function formatEGP(amountMinor: number): string {
  return new Intl.NumberFormat("en-EG", {
    style: "currency",
    currency: "EGP",
    minimumFractionDigits: 2,
  }).format(amountMinor / 100);
}

function getDestinationDescription(
  destination: IPayoutDestinationSnapshot,
): string {
  const masked = destination.maskedValue;

  if (destination.type === "wallet") {
    return `${destination.walletProvider ?? "Mobile"} wallet — ${masked}`;
  }

  return `${destination.bankName ?? "Bank"} card — ${masked}`;
}

async function deliverEmail(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<DeliveryResult> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;

  if (!apiKey || !from) {
    return {
      status: "not_configured",
      error: "Resend API key or sender address is not configured.",
      sentAt: null,
    };
  }

  try {
    const resend = new Resend(apiKey);

    const result = await resend.emails.send({
      from,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
    });

    if (result.error) {
      return {
        status: "failed",
        error: result.error.message,
        sentAt: null,
      };
    }

    return {
      status: "sent",
      error: null,
      sentAt: new Date(),
    };
  } catch (error) {
    return {
      status: "failed",
      error:
        error instanceof Error
          ? error.message
          : "Unknown email delivery error.",
      sentAt: null,
    };
  }
}

export async function sendPayoutRequestEmails(
  request: PayoutRequestEmailInput,
): Promise<{
  admin: DeliveryResult;
  requester: DeliveryResult;
}> {
  const reference = escapeHtml(request.reference);
  const name = escapeHtml(request.requesterName);
  const email = escapeHtml(request.requesterEmail);
  const amount = escapeHtml(formatEGP(request.grossAmountMinor));
  const destination = escapeHtml(
    getDestinationDescription(request.destinationSnapshot),
  );
  const label = escapeHtml(request.destinationSnapshot.label);
  const processingWindow = escapeHtml(
    request.expectedProcessingWindow,
  );

  const createdAt = escapeHtml(
    (request.createdAt ?? new Date()).toLocaleString("en-EG", {
      dateStyle: "full",
      timeStyle: "short",
      timeZone: "Africa/Cairo",
    }),
  );

  const destinationType = escapeHtml(
    request.destinationSnapshot.type === "wallet"
      ? "Mobile wallet"
      : "Bank card",
  );

  const adminHtml = `
    <div style="font-family:Arial,sans-serif;color:#292524;max-width:640px">
      <h2>New withdrawal request</h2>
      <p>A new withdrawal request has been submitted on CrestInEnglish.</p>

      <table style="width:100%;border-collapse:collapse">
        <tr><td>Reference</td><td><strong>${reference}</strong></td></tr>
        <tr><td>Requester</td><td>${name}</td></tr>
        <tr><td>Email</td><td>${email}</td></tr>
        <tr><td>Requested amount</td><td><strong>${amount}</strong></td></tr>
        <tr><td>Deduction</td><td>EGP 0.00</td></tr>
        <tr><td>Net payout</td><td><strong>${amount}</strong></td></tr>
        <tr><td>Destination type</td><td>${destinationType}</td></tr>
        <tr><td>Destination</td><td>${destination}</td></tr>
        <tr><td>Destination label</td><td>${label}</td></tr>
        <tr><td>Submission date</td><td>${createdAt}</td></tr>
        <tr><td>Status</td><td>Pending</td></tr>
        <tr><td>Expected processing</td><td>${processingWindow}</td></tr>
      </table>

      <p>Please review this request from the CrestInEnglish admin dashboard.</p>
    </div>
  `;

  const requesterHtml = `
    <div style="font-family:Arial,sans-serif;color:#292524;max-width:640px">
      <h2>Your withdrawal request has been received</h2>

      <p>Hello ${name},</p>

      <p>
        Your withdrawal request has been successfully recorded
        and is currently pending review.
      </p>

      <table style="width:100%;border-collapse:collapse">
        <tr><td>Reference</td><td><strong>${reference}</strong></td></tr>
        <tr><td>Requested amount</td><td><strong>${amount}</strong></td></tr>
        <tr><td>Destination</td><td>${destination}</td></tr>
        <tr><td>Status</td><td>Pending</td></tr>
        <tr><td>Expected processing</td><td>${processingWindow}</td></tr>
      </table>

      <p>
        Please allow approximately ${processingWindow} for processing
        and delivery of the funds. This timeframe is an estimate and
        is subject to request review.
      </p>

      <p>Thank you for using CrestInEnglish.</p>
      <p>CrestInEnglish Team</p>
    </div>
  `;

  const [admin, requester] = await Promise.all([
    deliverEmail({
      to: ADMIN_EMAIL,
      subject: `New Withdrawal Request — ${request.reference}`,
      html: adminHtml,
      text: [
        "New CrestInEnglish withdrawal request",
        `Reference: ${request.reference}`,
        `Requester: ${request.requesterName}`,
        `Email: ${request.requesterEmail}`,
        `Amount: ${formatEGP(request.grossAmountMinor)}`,
        `Deduction: EGP 0.00`,
        `Destination: ${getDestinationDescription(request.destinationSnapshot)}`,
        `Status: Pending`,
        `Date: ${createdAt}`,
      ].join("\n"),
    }),
    deliverEmail({
      to: request.requesterEmail,
      subject: `Your Withdrawal Request Has Been Received — ${request.reference}`,
      html: requesterHtml,
      text: [
        `Hello ${request.requesterName},`,
        "Your withdrawal request has been recorded and is pending review.",
        `Reference: ${request.reference}`,
        `Amount: ${formatEGP(request.netPayoutAmountMinor)}`,
        `Destination: ${getDestinationDescription(request.destinationSnapshot)}`,
        `Expected processing: ${request.expectedProcessingWindow}`,
      ].join("\n"),
    }),
  ]);

  return { admin, requester };
}