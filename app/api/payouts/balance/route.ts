import { connection, NextResponse } from "next/server";
import * as Sentry from "@sentry/nextjs";

import { AuthorizationError, requireAdmin } from "@/lib/server";
import { connectToDatabase } from "@/lib/database";
import { PAYOUT_CURRENCY } from "@/lib/payouts/constants";
import { resolvePayoutBalanceSource } from "@/lib/payouts/earnings-service";
import { enforceRateLimit, rateLimiters } from "@/lib/rate-limit";
import {
  calculateAvailablePayoutBalanceMinor,
  ensurePayoutBalance,
  reconcilePayoutBalanceEarnedMinor,
} from "@/lib/payouts/payout-service";

const noStoreHeaders = { "Cache-Control": "private, no-store" };

function json(body: Record<string, unknown>, status = 200): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: noStoreHeaders,
  });
}

export async function GET(request: Request): Promise<NextResponse> {
  await connection();

  try {
    const ipLimit = await enforceRateLimit(
      request,
      rateLimiters.payoutBalanceRead,
    );
    if (ipLimit) {
      return ipLimit;
    }

    const admin = await requireAdmin();
    const userLimit = await enforceRateLimit(
      request,
      rateLimiters.payoutBalanceRead,
      `user:${admin._id.toString()}`,
    );
    if (userLimit) {
      return userLimit;
    }

    await connectToDatabase();

    await ensurePayoutBalance(admin._id);
    const source = await resolvePayoutBalanceSource(admin._id);
    const balance = await reconcilePayoutBalanceEarnedMinor(
      admin._id,
      source.earnedBalanceMinor,
    );
    const availableBalanceMinor =
      calculateAvailablePayoutBalanceMinor(balance);

    return json({
      success: true,
      currency: balance.currency ?? PAYOUT_CURRENCY,
      availableBalanceMinor,
      source: source.source,
      sourceCheckedAt: source.checkedAt.toISOString(),
      earnings: {
        grossEarningsMinor: source.grossEarningsMinor,
        taxDeductionMinor: source.taxDeductionMinor,
        netEarningsMinor: source.netEarningsMinor,
        paidPaymentCount: source.paidPaymentCount,
        enrollmentCount: source.enrollmentCount,
      },
      summary: {
        earnedBalanceMinor: balance.earnedBalanceMinor,
        reservedBalanceMinor: balance.reservedBalanceMinor,
        paidBalanceMinor: balance.paidBalanceMinor,
      },
      lastUpdated: balance.updatedAt?.toISOString() ?? null,
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return json(
        { success: false, error: error.message },
        error.status,
      );
    }

    Sentry.captureException(error, {
      tags: { domain: "payouts", operation: "balance-read" },
    });
    console.error("[payout balance] GET failed", error);

    return json(
      {
        success: false,
        code: "PAYOUT_BALANCE_UNAVAILABLE",
        error: "Unable to load your internal payout balance.",
      },
      500,
    );
  }
}
