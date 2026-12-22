import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";
import { ipAddress } from "@vercel/functions";

const redis = Redis.fromEnv();

// Separate limits for different authentication operations.
export const rateLimiters = {
  login: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(20, "15 m"),
    analytics: true,
    prefix: "crest:login",
  }),

  register: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(5, "1 h"),
    analytics: true,
    prefix: "crest:register",
  }),
  passwordChangeRequest: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(5, "1 h"),
    analytics: true,
    prefix: "crest:password-change-request",
  }),

  passwordChangeVerify: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(10, "15 m"),
    analytics: true,
    prefix: "crest:password-change-verify",
  }),

  passwordChangeResend: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(5, "1 h"),
    analytics: true,
    prefix: "crest:password-change-resend",
  }),

  forgotPassword: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(5, "1 h"),
    analytics: true,
    prefix: "crest:forgot-password",
  }),

  resetPassword: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(5, "15 m"),
    analytics: true,
    prefix: "crest:reset-password",
  }),

  checkoutCreate: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(10, "15 m"),
    analytics: true,
    prefix: "crest:checkout-create",
  }),

  payoutMethodCreate: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(10, "15 m"),
    analytics: true,
    prefix: "crest:payout-method-create",
  }),

  payoutBalanceRead: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(60, "15 m"),
    analytics: true,
    prefix: "crest:payout-balance-read",
  }),

  payoutMethodsRead: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(60, "15 m"),
    analytics: true,
    prefix: "crest:payout-methods-read",
  }),

  payoutRequestsRead: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(60, "15 m"),
    analytics: true,
    prefix: "crest:payout-requests-read",
  }),

  payoutRequestReconcile: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(10, "15 m"),
    analytics: true,
    prefix: "crest:payout-request-reconcile",
  }),

  payoutWebhook: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(120, "1 m"),
    analytics: true,
    prefix: "crest:payout-webhook",
  }),

  payoutRequestCreate: new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(5, "15 m"),
    analytics: true,
    prefix: "crest:payout-request-create",
  }),
};

// Get the visitor's IP address.
// Trust forwarded headers only when your hosting proxy
// sanitizes and sets them correctly.
export function getClientIp(request: Request): string {
  // Production: use Vercel's trusted proxy-provided IP.
  if (process.env.VERCEL === "1") {
    return ipAddress(request) ?? "unknown";
  }

  // Local development: localhost usually has no public client IP.
  return request.headers.get("x-real-ip")?.trim() || "127.0.0.1";
}

// Reusable rate-limit checker.
export async function enforceRateLimit(
  request: Request,
  limiter: (typeof rateLimiters)[keyof typeof rateLimiters],
  identifier: string = getClientIp(request),
) {
  try {
    const { success, limit, remaining, reset } =
      await limiter.limit(identifier);

    if (success) {
      return null;
    }

    const retryAfter = Math.max(1, Math.ceil((reset - Date.now()) / 1000));

    return NextResponse.json(
      {
        success: false,
        error: "Too many requests. Please try again later.",
        message: "Too many requests. Please try again later.",
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(retryAfter),
          "X-RateLimit-Limit": String(limit),
          "X-RateLimit-Remaining": String(remaining),
          "X-RateLimit-Reset": String(Math.ceil(reset / 1000)),
        },
      },
    );
  } catch (error) {
    // Do not silently bypass rate limiting if Redis fails.
    Sentry.captureException(error);

    return NextResponse.json(
      {
        success: false,
        error: "Rate-limiting services are temporarily unavailable.",
        message: "Rate-limiting services are temporarily unavailable.",
      },
      { status: 503 },
    );
  }
}
