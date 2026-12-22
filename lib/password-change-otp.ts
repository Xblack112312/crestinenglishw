
import "server-only";

import {
  createHmac,
  randomInt,
  timingSafeEqual,
} from "node:crypto";

import { resend } from "@/lib/resend";

export const PASSWORD_CHANGE_OTP_LENGTH = 6;
export const PASSWORD_CHANGE_OTP_TTL_MS = 10 * 60 * 1000;
export const PASSWORD_CHANGE_OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const PASSWORD_CHANGE_OTP_MAX_ATTEMPTS = 5;

function getOtpSecret(): string {
  const secret = process.env.PASSWORD_CHANGE_OTP_SECRET;

  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error(
      "PASSWORD_CHANGE_OTP_SECRET must contain at least 32 bytes.",
    );
  }

  return secret;
}

/**
 * Generates a cryptographically secure six-digit OTP.
 * Leading zeroes are preserved.
 */
export function generatePasswordChangeOtp(): string {
  return randomInt(0, 1_000_000)
    .toString()
    .padStart(PASSWORD_CHANGE_OTP_LENGTH, "0");
}

/**
 * Creates an HMAC-SHA256 digest bound to the user, session version,
 * and OTP generation. The plaintext OTP is never persisted.
 */
export function createPasswordChangeOtpDigest(input: {
  userId: string;
  sessionVersion: number;
  otpGeneration: number;
  otp: string;
}): string {
  const payload = [
    input.userId,
    input.sessionVersion,
    input.otpGeneration,
    input.otp,
  ].join(":");

  return createHmac("sha256", getOtpSecret())
    .update(payload, "utf8")
    .digest("hex");
}

/**
 * Verifies the OTP using a timing-safe comparison.
 */
export function verifyPasswordChangeOtp(input: {
  userId: string;
  sessionVersion: number;
  otpGeneration: number;
  otp: string;
  expectedDigest: string;
}): boolean {
  if (!/^\d{6}$/.test(input.otp)) {
    return false;
  }

  if (!/^[a-f\d]{64}$/i.test(input.expectedDigest)) {
    return false;
  }

  const actualDigest = createPasswordChangeOtpDigest({
    userId: input.userId,
    sessionVersion: input.sessionVersion,
    otpGeneration: input.otpGeneration,
    otp: input.otp,
  });

  const actualBuffer = Buffer.from(actualDigest, "hex");
  const expectedBuffer = Buffer.from(input.expectedDigest, "hex");

  return (
    actualBuffer.length === expectedBuffer.length &&
    timingSafeEqual(actualBuffer, expectedBuffer)
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

interface SendPasswordChangeOtpEmailInput {
  email: string;
  name: string;
  otp: string;
  idempotencyKey: string;
}

interface SendPasswordChangeOtpEmailResult {
  messageId: string;
  sentAt: Date;
}

/**
 * Sends a password-change verification email through the existing Resend
 * client. Never logs or returns the OTP.
 */
export async function sendPasswordChangeOtpEmail(
  input: SendPasswordChangeOtpEmailInput,
): Promise<SendPasswordChangeOtpEmailResult> {
  if (!/^\d{6}$/.test(input.otp)) {
    throw new Error("Invalid password-change verification code.");
  }

  const from = process.env.RESEND_FROM_EMAIL?.trim();

  if (!from) {
    throw new Error("Password-change email configuration is incomplete.");
  }

  const studentName = escapeHtml(input.name || "Student");

  const html = `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>Password change verification</title>
      </head>

      <body style="margin:0;padding:32px;background:#f7f6f2;font-family:Arial,sans-serif;color:#1b1a17;">
        <div style="max-width:520px;margin:0 auto;background:#ffffff;padding:36px;border:1px solid #e9e6df;">
          <p style="margin:0 0 24px;font-size:12px;letter-spacing:2px;font-weight:bold;text-transform:uppercase;color:#817b70;">
            CrestInEnglish
          </p>

          <h1 style="margin:0 0 16px;font-size:26px;font-weight:600;">
            Verify your password change
          </h1>

          <p style="font-size:15px;line-height:1.7;color:#514d46;">
            Hello ${studentName},
          </p>

          <p style="font-size:15px;line-height:1.7;color:#514d46;">
            We received a request to change the password associated with your CrestInEnglish account.
            Enter the verification code below to continue.
          </p>

          <div style="margin:28px 0;padding:24px;background:#f7f6f2;text-align:center;">
            <p style="margin:0 0 12px;font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#817b70;">
              Your verification code
            </p>

            <p style="margin:0;font-size:36px;font-weight:700;letter-spacing:10px;color:#1b1a17;">
              ${input.otp}
            </p>
          </div>

          <p style="font-size:14px;line-height:1.7;color:#514d46;">
            This code expires in <strong>10 minutes</strong> and can only be used once.
          </p>

          <p style="font-size:14px;line-height:1.7;color:#514d46;">
            Never share this code with anyone. CrestInEnglish will never ask you to disclose it.
          </p>

          <p style="margin-top:32px;font-size:13px;line-height:1.7;color:#817b70;">
            Didn't request a password change? You can safely ignore this email.
            Your current password has not been changed.
          </p>

          <hr style="margin:32px 0;border:0;border-top:1px solid #e9e6df;" />

          <p style="margin:0;font-size:12px;color:#817b70;">
            CrestInEnglish<br />
            Think in English. Speak with Confidence. Get High Grades.
          </p>
        </div>
      </body>
    </html>
  `;

  let result;

  try {
    result = await resend.emails.send(
      {
        from,
        to: [input.email],
        subject: "Your CrestInEnglish password change code",
        html,
      },
      {
        idempotencyKey: input.idempotencyKey,
      },
    );
  } catch {
    throw new Error("Unable to send the verification email.");
  }

  if (result.error || !result.data?.id) {
    throw new Error("Unable to send the verification email.");
  }

  return {
    messageId: result.data.id,
    sentAt: new Date(),
  };
}
