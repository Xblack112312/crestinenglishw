
import mongoose from "mongoose";
import { getServerSession } from "next-auth";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { connectToDatabase } from "@/lib/database";
import { enforceRateLimit, rateLimiters } from "@/lib/rate-limit";
import {
  createPasswordChangeOtpDigest,
  generatePasswordChangeOtp,
  sendPasswordChangeOtpEmail,
  PASSWORD_CHANGE_OTP_MAX_ATTEMPTS,
  PASSWORD_CHANGE_OTP_RESEND_COOLDOWN_MS,
  PASSWORD_CHANGE_OTP_TTL_MS,
} from "@/lib/password-change-otp";
import PasswordChangeChallenge from "@/models/PasswordChangeChallenge";
import User from "@/models/User";

function hasValidOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");

  if (!origin) {
    return false;
  }

  try {
    const expectedOrigin = process.env.NEXTAUTH_URL
      ? new URL(process.env.NEXTAUTH_URL).origin
      : new URL(request.url).origin;

    return new URL(origin).origin === expectedOrigin;
  } catch {
    return false;
  }
}

const invalidChallengeResponse = {
  error: "This password change request is invalid or expired. Start again.",
};

export async function POST(request: Request) {
  if (!hasValidOrigin(request)) {
    return NextResponse.json(
      { error: "Invalid request origin." },
      { status: 403 },
    );
  }

  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;

  if (
    typeof userId !== "string" ||
    !mongoose.isValidObjectId(userId)
  ) {
    return NextResponse.json(
      { error: "You must be signed in." },
      { status: 401 },
    );
  }

  const ipLimitResponse = await enforceRateLimit(
    request,
    rateLimiters.passwordChangeResend,
  );

  if (ipLimitResponse) {
    return ipLimitResponse;
  }

  const userLimitResponse = await enforceRateLimit(
    request,
    rateLimiters.passwordChangeResend,
    `user:${userId}`,
  );

  if (userLimitResponse) {
    return userLimitResponse;
  }

  try {
    await connectToDatabase();

    const user = await User.findById(userId).select("+sessionVersion");

    if (!user) {
      return NextResponse.json(
        { error: "Your session is no longer valid." },
        { status: 401 },
      );
    }

    if (user.provider !== "credentials") {
      return NextResponse.json(
        {
          error:
            "This account uses Google sign-in. Manage your password through your Google Account.",
        },
        { status: 400 },
      );
    }

    const challenge = await PasswordChangeChallenge.findOne({
      userId: user._id,
    });

    const now = new Date();

    if (
      !challenge ||
      challenge.consumedAt ||
      challenge.expiresAt <= now
    ) {
      return NextResponse.json(invalidChallengeResponse, {
        status: 400,
      });
    }

    if (challenge.sessionVersion !== user.sessionVersion) {
      await PasswordChangeChallenge.updateOne(
        {
          _id: challenge._id,
          consumedAt: null,
        },
        { $set: { consumedAt: now } },
      );

      return NextResponse.json(
        {
          error:
            "Your session has changed. Sign in again and restart the password change.",
        },
        { status: 401 },
      );
    }

    if (challenge.attempts >= PASSWORD_CHANGE_OTP_MAX_ATTEMPTS) {
      return NextResponse.json(
        {
          error:
            "Too many incorrect codes. Start a new password change request.",
        },
        { status: 429 },
      );
    }

    if (challenge.resendAvailableAt > now) {
      const retryAfter = Math.max(
        1,
        Math.ceil(
          (challenge.resendAvailableAt.getTime() - now.getTime()) / 1000,
        ),
      );

      return NextResponse.json(
        { error: "Please wait before requesting another code." },
        {
          status: 429,
          headers: {
            "Retry-After": String(retryAfter),
          },
        },
      );
    }

    const otpGeneration = challenge.otpGeneration + 1;
    const otp = generatePasswordChangeOtp();

    const otpDigest = createPasswordChangeOtpDigest({
      userId: String(user._id),
      sessionVersion: challenge.sessionVersion,
      otpGeneration,
      otp,
    });

    const emailIdempotencyKey =
      `password-change/${String(user._id)}/${otpGeneration}`;

    const expiresAt = new Date(
      now.getTime() + PASSWORD_CHANGE_OTP_TTL_MS,
    );

    const resendAvailableAt = new Date(
      now.getTime() + PASSWORD_CHANGE_OTP_RESEND_COOLDOWN_MS,
    );

    // Atomically replace the previous OTP. The attempts field is deliberately
    // not changed, so resending cannot reset the five-attempt limit.
    const updateResult = await PasswordChangeChallenge.updateOne(
      {
        _id: challenge._id,
        userId: user._id,
        sessionVersion: challenge.sessionVersion,
        otpGeneration: challenge.otpGeneration,
        consumedAt: null,
        expiresAt: { $gt: now },
        resendAvailableAt: { $lte: now },
        attempts: { $lt: PASSWORD_CHANGE_OTP_MAX_ATTEMPTS },
      },
      {
        $set: {
          otpDigest,
          otpGeneration,
          expiresAt,
          resendAvailableAt,
          emailSentAt: null,
          emailIdempotencyKey,
        },
      },
      { runValidators: true },
    );

    if (updateResult.matchedCount !== 1) {
      return NextResponse.json(
        {
          error:
            "Your request has changed. Please try again.",
        },
        { status: 409 },
      );
    }

    let sentAt: Date;

    try {
      const emailResult = await sendPasswordChangeOtpEmail({
        email: user.email,
        name: user.name,
        otp,
        idempotencyKey: emailIdempotencyKey,
      });

      sentAt = emailResult.sentAt;
    } catch (error) {
      // Do not leave an unconfirmed email challenge usable.
      await PasswordChangeChallenge.updateOne(
        {
          _id: challenge._id,
          otpGeneration,
          otpDigest,
          consumedAt: null,
        },
        { $set: { consumedAt: new Date() } },
      ).catch((cleanupError) => {
        Sentry.captureException(cleanupError, {
          tags: {
            api: "account/change-password/resend",
            operation: "challenge-cleanup",
          },
        });
      });

      throw error;
    }

    // Activate the new code only after Resend accepts the email.
    const deliveryUpdate = await PasswordChangeChallenge.updateOne(
      {
        _id: challenge._id,
        userId: user._id,
        otpGeneration,
        otpDigest,
        consumedAt: null,
      },
      { $set: { emailSentAt: sentAt } },
    );

    if (deliveryUpdate.matchedCount !== 1) {
      return NextResponse.json(
        {
          error:
            "Your request has changed. Please start a new password change.",
        },
        { status: 409 },
      );
    }

    return NextResponse.json({
      ok: true,
      message: "A new verification code has been sent to your account email.",
    });
  } catch (error) {
    Sentry.captureException(error, {
      tags: {
        api: "account/change-password/resend",
        operation: "password-change-resend",
      },
    });

    return NextResponse.json(
      { error: "Unable to resend the verification code. Please try again." },
      { status: 500 },
    );
  }
}
