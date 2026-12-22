import { getPayoutBudget } from "@/lib/paymob-payout";
import {
  PAYOUT_CURRENCY,
  PAYOUT_EARNINGS_TAX_RATE_BPS,
} from "@/lib/payouts/constants";
import Course from "@/models/Course";
import Payment from "@/models/Payment";
import type { Types } from "mongoose";

export type PayoutBalanceSource = "paymob" | "paid_enrollments";

export interface PaidEnrollmentEarnings {
  source: "paid_enrollments";
  grossEarningsMinor: number;
  taxDeductionMinor: number;
  netEarningsMinor: number;
  paidPaymentCount: number;
  enrollmentCount: number;
  checkedAt: Date;
}

export interface PayoutBalanceSourceResult {
  source: PayoutBalanceSource;
  earnedBalanceMinor: number;
  grossEarningsMinor: number | null;
  taxDeductionMinor: number | null;
  netEarningsMinor: number | null;
  paidPaymentCount: number | null;
  enrollmentCount: number | null;
  checkedAt: Date;
}

interface PaidPaymentAggregation {
  _id: null;
  grossEarningsMinor: number;
  paidPaymentCount: number;
  enrollmentIds: unknown[];
}

function assertSafeMinorAmount(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Invalid ${label}.`);
  }
}

export function calculatePaidEnrollmentEarnings(input: {
  grossEarningsMinor: number;
  paidPaymentCount: number;
  enrollmentCount: number;
  checkedAt?: Date;
}): PaidEnrollmentEarnings {
  assertSafeMinorAmount(input.grossEarningsMinor, "gross enrollment earnings");
  assertSafeMinorAmount(input.paidPaymentCount, "paid payment count");
  assertSafeMinorAmount(input.enrollmentCount, "enrollment count");

  const taxDeductionMinor = Math.round(
    (input.grossEarningsMinor * PAYOUT_EARNINGS_TAX_RATE_BPS) / 10_000,
  );
  const netEarningsMinor = input.grossEarningsMinor - taxDeductionMinor;

  return {
    source: "paid_enrollments",
    grossEarningsMinor: input.grossEarningsMinor,
    taxDeductionMinor,
    netEarningsMinor,
    paidPaymentCount: input.paidPaymentCount,
    enrollmentCount: input.enrollmentCount,
    checkedAt: input.checkedAt ?? new Date(),
  };
}

export async function calculatePaidEnrollmentEarningsFromDatabase(
  ownerId: Types.ObjectId,
): Promise<PaidEnrollmentEarnings> {
  const [aggregation] = await Payment.aggregate<PaidPaymentAggregation>([
    {
      $match: {
        status: "successful",
        currency: PAYOUT_CURRENCY,
      },
    },
    {
      $lookup: {
        from: Course.collection.name,
        localField: "courseId",
        foreignField: "_id",
        as: "course",
      },
    },
    {
      $unwind: "$course",
    },
    {
      $match: {
        "course.createdBy": ownerId,
      },
    },
    {
      $group: {
        _id: null,
        grossEarningsMinor: { $sum: "$amountMinor" },
        paidPaymentCount: { $sum: 1 },
        enrollmentIds: { $addToSet: "$enrollmentId" },
      },
    },
  ]);

  return calculatePaidEnrollmentEarnings({
    grossEarningsMinor: aggregation?.grossEarningsMinor ?? 0,
    paidPaymentCount: aggregation?.paidPaymentCount ?? 0,
    enrollmentCount: aggregation?.enrollmentIds.length ?? 0,
  });
}

export async function resolvePayoutBalanceSource(
  ownerId: Types.ObjectId,
): Promise<PayoutBalanceSourceResult> {
  try {
    const providerBudget = await getPayoutBudget();

    return {
      source: "paymob",
      earnedBalanceMinor: providerBudget.budgetMinor,
      grossEarningsMinor: null,
      taxDeductionMinor: null,
      netEarningsMinor: null,
      paidPaymentCount: null,
      enrollmentCount: null,
      checkedAt: providerBudget.checkedAt,
    };
  } catch (error) {
    console.warn(
      "[payout balance] Paymob budget unavailable; calculating from paid enrollments.",
      error instanceof Error ? error.message : error,
    );
  }

  const earnings = await calculatePaidEnrollmentEarningsFromDatabase(ownerId);

  return {
    source: earnings.source,
    earnedBalanceMinor: earnings.netEarningsMinor,
    grossEarningsMinor: earnings.grossEarningsMinor,
    taxDeductionMinor: earnings.taxDeductionMinor,
    netEarningsMinor: earnings.netEarningsMinor,
    paidPaymentCount: earnings.paidPaymentCount,
    enrollmentCount: earnings.enrollmentCount,
    checkedAt: earnings.checkedAt,
  };
}
