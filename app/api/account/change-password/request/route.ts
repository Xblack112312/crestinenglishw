
import argon2 from "argon2";
import { Types } from "mongoose";
import { getServerSession } from "next-auth";
import { z } from "zod";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { connectToDatabase } from "@/lib/database";
import { enforceRateLimit, rateLimiters } from "@/lib/rate-limit";
import {
  generatePasswordChangeOtp,
  createPasswordChangeOtpDigest,
  sendPasswordChangeOtpEmail,
  PASSWORD_CHANGE_OTP_TTL_MS,
  PASSWORD_CHANGE_OTP_RESEND_COOLDOWN_MS,
} from "@/lib/password-change-otp";
import {
  MAX_PASSWORD_LENGTH,
  passwordSchema,
} from "@/lib/validation/auth";
import PasswordChangeChallenge from "@/models/PasswordChangeChallenge";
import User from "@/models/User";

const requestSchema = z
  .object({
    currentPassword: z.string().min(1).max(MAX_PASSWORD_LENGTH),
    newPassword: passwordSchema,
    confirmPassword: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  })
  .strict()
  .superRefine((data, context) => {
    if (data.newPassword !== data.confirmPassword) {
      context.addIssue({
        code: "custom",
        path: ["confirmPassword"],
        message: "Passwords do not match.",
      });
    }
  });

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

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

export async function POST(request: Request) {
  if (!hasValidOrigin(request)) {
    return NextResponse.json(
      { error: "Invalid request origin." },
      { status: 403 },
    );
  }

  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;

  if (!userId || !Types.ObjectId.isValid(userId)) {
    return NextResponse.json(
      { error: "You must be signed in." },
      { status: 401 },
    );
  }

  // Apply both IP-based and authenticated-user-based rate limits.
  const ipLimitResponse = await enforceRateLimit(
    request,
    rateLimiters.passwordChangeRequest,
  );

  if (ipLimitResponse) {
    return ipLimitResponse;
  }

  const userLimitResponse = await enforceRateLimit(
    request,
    rateLimiters.passwordChangeRequest,
    `user:${userId}`,
  );

  if (userLimitResponse) {
    return userLimitResponse;
  }

  const parsed = requestSchema.safeParse(
    await request.json().catch(() => null),
  );

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please check your password details." },
      { status: 400 },
    );
  }

  try {
    await connectToDatabase();

    const user = await User.findById(userId).select(
      "+password +sessionVersion",
    );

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

    if (!user.password) {
      return NextResponse.json(
        { error: "Password authentication is unavailable for this account." },
        { status: 400 },
      );
    }

    const currentPasswordIsValid = await argon2.verify(
      user.password,
      parsed.data.currentPassword,
    );

    if (!currentPasswordIsValid) {
      return NextResponse.json(
        { error: "Your current password is incorrect." },
        { status: 400 },
      );
    }

    const newPasswordIsSame = await argon2.verify(
      user.password,
      parsed.data.newPassword,
    );

    if (newPasswordIsSame) {
      return NextResponse.json(
        {
          error: "Your new password must be different from your current password.",
        },
        { status: 400 },
      );
    }

    // Match the Argon2id configuration used by your reset-password endpoint.
    const newPasswordHash = await argon2.hash(parsed.data.newPassword, {
      type: argon2.argon2id,
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
      hashLength: 32,
    });

    const sessionVersion = Number.isInteger(user.sessionVersion)
      ? user.sessionVersion
      : 0;

    const existingChallenge = await PasswordChangeChallenge.findOne({
      userId: user._id,
    }).select("otpGeneration");

    const otpGeneration = (existingChallenge?.otpGeneration ?? 0) + 1;

    const otp = generatePasswordChangeOtp();

    const otpDigest = createPasswordChangeOtpDigest({
      userId: String(user._id),
      sessionVersion,
      otpGeneration,
      otp,
    });

    const now = new Date();

    const emailIdempotencyKey =
      `password-change/${String(user._id)}/${otpGeneration}`;

    const challengeData = {
      sessionVersion,
      otpDigest,
      newPasswordHash,
      attempts: 0,
      otpGeneration,
      expiresAt: new Date(now.getTime() + PASSWORD_CHANGE_OTP_TTL_MS),
      resendAvailableAt: new Date(
        now.getTime() + PASSWORD_CHANGE_OTP_RESEND_COOLDOWN_MS,
      ),
      emailSentAt: null,
      consumedAt: null,
      emailIdempotencyKey,
    };

    // Replace the existing challenge with a generation-based
    // conditional update to prevent concurrent requests overwriting
    // a newer challenge.
    if (existingChallenge) {
      const updateResult = await PasswordChangeChallenge.updateOne(
        {
          _id: existingChallenge._id,
          otpGeneration: existingChallenge.otpGeneration,
        },
        { $set: challengeData },
        { runValidators: true },
      );

      if (updateResult.matchedCount !== 1) {
        return NextResponse.json(
          { error: "A newer request was created. Please try again." },
          { status: 409 },
        );
      }
    } else {
      try {
        await PasswordChangeChallenge.create({
          userId: user._id,
          ...challengeData,
        });
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          return NextResponse.json(
            { error: "A request is already being processed. Please try again." },
            { status: 409 },
          );
        }

        throw error;
      }
    }

    // Never return success until Resend confirms the email was accepted.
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
      // Invalidate this challenge if email delivery fails.
      await PasswordChangeChallenge.updateOne(
        {
          userId: user._id,
          otpGeneration,
          consumedAt: null,
        },
        { $set: { consumedAt: new Date() } },
      ).catch((cleanupError) => {
        Sentry.captureException(cleanupError, {
          tags: {
            api: "account/change-password/request",
            operation: "challenge-cleanup",
          },
        });
      });

      throw error;
    }

    // Only make the challenge usable after successful email submission.
    const deliveryUpdate = await PasswordChangeChallenge.updateOne(
      {
        userId: user._id,
        otpGeneration,
        otpDigest,
        consumedAt: null,
      },
      { $set: { emailSentAt: sentAt } },
    );

    if (deliveryUpdate.matchedCount !== 1) {
      return NextResponse.json(
        { error: "Your request was replaced. Please request another code." },
        { status: 409 },
      );
    }

    return NextResponse.json({
      ok: true,
      message: "A verification code has been sent to your account email.",
    });
  } catch (error) {
    Sentry.captureException(error, {
      tags: {
        api: "account/change-password/request",
        operation: "password-change-request",
      },
    });

    console.log(error);

    return NextResponse.json(
      { error: "Unable to start the password change. Please try again." },
      { status: 500 },
    );
  }
}
