import * as Sentry from "@sentry/nextjs";

import { getResendFromEmail, resend } from "@/lib/resend";
import {
  payoutWalletProviderLabel,
  type PayoutDestinationDto,
} from "@/lib/payouts/types";

const emailPattern = /^[^<>@\s]+@[^<>@\s]+\.[^<>@\s]+$/;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function configuredAdminEmails(): string[] {
  return (process.env.PAYOUT_ADMIN_NOTIFICATION_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter((email) => emailPattern.test(email));
}

function destinationLabel(destination: PayoutDestinationDto): string {
  if (destination.type === "wallet") {
    if (destination.walletProvider) {
      return payoutWalletProviderLabel(destination.walletProvider);
    }

    return "Mobile wallet";
  }

  return destination.bankName ? `${destination.bankName} bank card` : "Bank card";
}

function destinationDetails(destination: PayoutDestinationDto): string {
  return `${destinationLabel(destination)} · ${destination.maskedValue}`;
}

function savedDestinationHtml(
  recipientName: string,
  destination: PayoutDestinationDto,
  audience: "user" | "admin",
): string {
  const greeting = audience === "user" ? `Hello ${escapeHtml(recipientName)},` : "A payout method was added.";
  const intro =
    audience === "user"
      ? "Your payout method has been saved successfully."
      : "A new payout destination was saved in CrestInEnglish.";

  return `
    <!doctype html>
    <html lang="en">
      <body style="margin:0;padding:32px;background:#f7f6f2;font-family:Arial,sans-serif;color:#1b1a17;">
        <div style="max-width:520px;margin:0 auto;background:#fff;padding:36px;border:1px solid #e9e6df;">
          <p style="margin:0 0 24px;font-size:12px;letter-spacing:2px;font-weight:bold;text-transform:uppercase;color:#817b70;">CrestInEnglish</p>
          <h1 style="margin:0 0 16px;font-size:26px;font-weight:600;">Payout method saved</h1>
          <p style="font-size:15px;line-height:1.7;color:#514d46;">${greeting}</p>
          <p style="font-size:15px;line-height:1.7;color:#514d46;">${intro}</p>
          <div style="margin:24px 0;padding:18px;background:#f7f6f2;">
            <p style="margin:0 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:1.5px;color:#817b70;">Details</p>
            <p style="margin:0;font-size:15px;color:#1b1a17;">${escapeHtml(destinationDetails(destination))}</p>
          </div>
          ${audience === "user" ? "<p style=\"font-size:14px;line-height:1.7;color:#514d46;\">You can now use it for withdrawals.</p>" : ""}
          <hr style="margin:32px 0;border:0;border-top:1px solid #e9e6df;" />
          <p style="margin:0;font-size:12px;color:#817b70;">CrestInEnglish<br />Think in English. Speak with Confidence. Get High Grades.</p>
        </div>
      </body>
    </html>
  `;
}

export async function sendPayoutDestinationEmails(input: {
  user: { name: string; email: string };
  destination: PayoutDestinationDto;
}): Promise<{ userSent: boolean; adminSent: boolean }> {
  const from = getResendFromEmail();
  
  if (!from || !emailPattern.test(from) || !process.env.RESEND_API_KEY) {
    Sentry.captureMessage("Payout destination email configuration is incomplete.", "warning");
    return { userSent: false, adminSent: false };
  }

  const adminEmails = configuredAdminEmails();
  const userHtml = savedDestinationHtml(input.user.name || "there", input.destination, "user");
  const adminHtml = savedDestinationHtml(input.user.name || "Unknown user", input.destination, "admin");

  const [userResult, ...adminResults] = await Promise.allSettled([
    resend.emails.send(
      {
        from,
        to: [input.user.email],
        subject: "Your payout method has been saved successfully",
        html: userHtml,
      },
      { idempotencyKey: `payout-destination/${input.destination.id}/user` },
    ),
    ...adminEmails.map((email) =>
      resend.emails.send(
        {
          from,
          to: [email],
          subject: "New CrestInEnglish payout method",
          html: adminHtml,
        },
        { idempotencyKey: `payout-destination/${input.destination.id}/admin/${email}` },
      ),
    ),
  ]);

  const userSent =
    userResult.status === "fulfilled" && !userResult.value.error && Boolean(userResult.value.data?.id);
  const adminSent =
    adminEmails.length > 0 &&
    adminResults.length === adminEmails.length &&
    adminResults.every(
      (result) => result.status === "fulfilled" && !result.value.error && Boolean(result.value.data?.id),
    );

  if (!userSent || (adminEmails.length > 0 && !adminSent)) {
    Sentry.captureMessage("Payout destination email delivery was incomplete.", "warning");
  }

  return { userSent, adminSent };
}
