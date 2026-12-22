import mongoose from "mongoose";
import { getServerSession } from "next-auth";
import { z } from "zod";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { connectToDatabase } from "@/lib/database";
import { enforceRateLimit, rateLimiters } from "@/lib/rate-limit";
import {
  verifyPasswordChangeOtp,
  PASSWORD_CHANGE_OTP_MAX_ATTEMPTS,
} from "@/lib/password-change-otp";
import PasswordChangeChallenge from "@/models/PasswordChangeChallenge";
import User from "@/models/User";

const verifySchema = z
  .object({
    otp: z.string().regex(/^\d{6}$/),
  })
  .strict();

const invalidCodeResponse = {
  error: "Invalid or expired verification code. Please request a new code.",
};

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

class StalePasswordChangeSessionError extends Error {
  constructor() {
    super("The account session version has changed.");
    this.name = "StalePasswordChangeSessionError";
  }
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

  if (typeof userId !== "string" || !mongoose.isValidObjectId(userId)) {
    return NextResponse.json(
      { error: "You must be signed in." },
      { status: 401 },
    );
  }

  const ipLimitResponse = await enforceRateLimit(
    request,
    rateLimiters.passwordChangeVerify,
  );

  if (ipLimitResponse) {
    return ipLimitResponse;
  }

  const userLimitResponse = await enforceRateLimit(
    request,
    rateLimiters.passwordChangeVerify,
    `user:${userId}`,
  );

  if (userLimitResponse) {
    return userLimitResponse;
  }

  const parsed = verifySchema.safeParse(await request.json().catch(() => null));

  if (!parsed.success) {
    return NextResponse.json(invalidCodeResponse, { status: 400 });
  }

  try {
    await connectToDatabase();

    const challenge = await PasswordChangeChallenge.findOne({
      userId,
    }).select("+otpDigest +newPasswordHash");

    const now = new Date();

    if (
      !challenge ||
      challenge.consumedAt ||
      !challenge.emailSentAt ||
      challenge.expiresAt <= now
    ) {
      return NextResponse.json(invalidCodeResponse, { status: 400 });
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

    const otpIsValid = verifyPasswordChangeOtp({
      userId: String(challenge.userId),
      sessionVersion: challenge.sessionVersion,
      otpGeneration: challenge.otpGeneration,
      otp: parsed.data.otp,
      expectedDigest: challenge.otpDigest,
    });

    if (!otpIsValid) {
      // Increment attempts atomically. The generation and digest conditions
      // prevent an incorrect attempt against an older code affecting a
      // challenge that has since been replaced.
      const attemptUpdate = await PasswordChangeChallenge.updateOne(
        {
          _id: challenge._id,
          otpGeneration: challenge.otpGeneration,
          otpDigest: challenge.otpDigest,
          consumedAt: null,
          emailSentAt: { $ne: null },
          expiresAt: { $gt: now },
          attempts: { $lt: PASSWORD_CHANGE_OTP_MAX_ATTEMPTS },
        },
        { $inc: { attempts: 1 } },
      );

      if (attemptUpdate.matchedCount !== 1) {
        return NextResponse.json(invalidCodeResponse, { status: 400 });
      }

      const attemptsAfterThisRequest = challenge.attempts + 1;

      if (attemptsAfterThisRequest >= PASSWORD_CHANGE_OTP_MAX_ATTEMPTS) {
        return NextResponse.json(
          {
            error:
              "Too many incorrect codes. Start a new password change request.",
          },
          { status: 429 },
        );
      }

      return NextResponse.json(
        { error: "The verification code is incorrect." },
        { status: 400 },
      );
    }

    // Consume the challenge and update the password in one transaction.
    // This prevents concurrent verification requests from changing the
    // password more than once.

    const mongoSession = await mongoose.startSession();

    let outcome: "success" | "invalid";

    try {
      outcome = await mongoSession.withTransaction(async () => {
        const consumeResult = await PasswordChangeChallenge.updateOne(
          {
            _id: challenge._id,
            userId,
            sessionVersion: challenge.sessionVersion,
            otpGeneration: challenge.otpGeneration,
            otpDigest: challenge.otpDigest,
            consumedAt: null,
            emailSentAt: { $ne: null },
            expiresAt: { $gt: new Date() },
            attempts: { $lt: PASSWORD_CHANGE_OTP_MAX_ATTEMPTS },
          },
          { $set: { consumedAt: new Date() } },
          { session: mongoSession },
        );

        if (consumeResult.matchedCount !== 1) {
          return "invalid";
        }

        const userUpdate = await User.updateOne(
          {
            _id: userId,
            provider: "credentials",
            sessionVersion: challenge.sessionVersion,
          },
          {
            $set: { password: challenge.newPasswordHash },
            $inc: { sessionVersion: 1 },
          },
          { session: mongoSession },
        );

        if (userUpdate.matchedCount !== 1) {
          throw new StalePasswordChangeSessionError();
        }

        return "success";
      });
    } catch (error) {
      if (error instanceof StalePasswordChangeSessionError) {
        return NextResponse.json(
          {
            error:
              "Your session has changed. Sign in again and restart the password change.",
          },
          { status: 401 },
        );
      }

      throw error;
    } finally {
      await mongoSession.endSession();
    }

    if (outcome !== "success") {
      return NextResponse.json(invalidCodeResponse, { status: 400 });
    }

    return NextResponse.json({
      ok: true,
      message: "Your password has been changed successfully.",
    });
  } catch (error) {
    Sentry.captureException(error, {
      tags: {
        api: "account/change-password/verify",
        operation: "password-change-verification",
      },
    });

    return NextResponse.json(
      { error: "Unable to verify the code. Please try again." },
      { status: 500 },
    );
  }
}
