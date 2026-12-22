
import { randomBytes } from "node:crypto";
import type { ClientSession, Types } from "mongoose";
import { PAYOUT_CURRENCY } from "@/lib/payouts/constants";

import PayoutBalance from "@/models/PayoutBalance";
import type { IPayoutBalance } from "@/models/PayoutBalance";

import type {
  IPayoutDestinationSnapshot,
  IPayoutStatusHistoryEntry,
} from "@/models/PayoutsRequest";

import type {
  PayoutCardBrand,
  PayoutDestinationType,
  PayoutRequestStatus,
  PayoutWalletProvider,
} from "@/lib/payouts/types";

/**
 * Minimal destination fields required to create an immutable snapshot.
 */
export interface PayoutDestinationSource {
  _id: Types.ObjectId;
  type: PayoutDestinationType;
  provider: "paymob";
  walletProvider?: PayoutWalletProvider;
  bankName?: string;
  cardBrand?: PayoutCardBrand;
  expiryMonth?: number;
  expiryYear?: number;
  maskedValue: string;
  label: string;
}

/**
 * Generate a unique, human-readable payout reference.
 */
export function generatePayoutReference(): string {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = randomBytes(5).toString("hex").toUpperCase();

  return `CREST-${timestamp}-${random}`;
}

/**
 * Create an immutable snapshot of the selected payout destination.
 *
 * This ensures that changing or deleting the original destination
 * does not change the details associated with an existing request.
 */
export function createDestinationSnapshot(
  destination: PayoutDestinationSource,
): IPayoutDestinationSnapshot {
  if (destination.provider !== "paymob") {
    throw new Error("Unsupported payout destination provider.");
  }

  return {
    id: destination._id,
    type: destination.type,
    provider: destination.provider,

    ...(destination.walletProvider
      ? { walletProvider: destination.walletProvider }
      : {}),

    ...(destination.bankName
      ? { bankName: destination.bankName }
      : {}),

    ...(destination.cardBrand
      ? { cardBrand: destination.cardBrand }
      : {}),

    ...(destination.expiryMonth !== undefined
      ? { expiryMonth: destination.expiryMonth }
      : {}),

    ...(destination.expiryYear !== undefined
      ? { expiryYear: destination.expiryYear }
      : {}),

    maskedValue: destination.maskedValue,
    label: destination.label,
  };
}

/**
 * Validate an amount expressed in minor currency units (piastres).
 */
function assertValidAmount(amountMinor: number): void {
  if (
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0
  ) {
    throw new Error("Invalid payout amount.");
  }
}

/**
 * Calculate the available internal payout balance.
 *
 * Available = Earned - Paid - Reserved.
 *
 * Creating a request never decreases earnedBalanceMinor.
 */
export function calculateAvailablePayoutBalanceMinor(
  balance: Pick<
    IPayoutBalance,
    "earnedBalanceMinor" | "reservedBalanceMinor" | "paidBalanceMinor"
  >,
): number {
  const {
    earnedBalanceMinor,
    reservedBalanceMinor,
    paidBalanceMinor,
  } = balance;

  const values = [
    earnedBalanceMinor,
    reservedBalanceMinor,
    paidBalanceMinor,
  ];

  if (
    values.some(
      (value) =>
        !Number.isSafeInteger(value) || value < 0,
    )
  ) {
    throw new Error("Invalid internal payout balance.");
  }

  const available =
    earnedBalanceMinor -
    paidBalanceMinor -
    reservedBalanceMinor;

  if (available < 0) {
    throw new Error(
      "Payout balance invariant violated: reserved and paid funds exceed earned funds.",
    );
  }

  return available;
}

/**
 * Retrieve a user's internal payout balance.
 *
 * The session is optional for read-only operations.
 */
export async function getPayoutBalance(
  userId: Types.ObjectId,
  session?: ClientSession,
) {
  let query = PayoutBalance.findOne({ userId });

  if (session) {
    query = query.session(session);
  }

  return query.lean().exec();
};

/**
 * Detect MongoDB duplicate-key errors.
 */
function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === 11000
  );
}

/**
 * Ensure that an administrator has an internal payout balance.
 *
 * A new balance starts at zero.
 * Existing balances are never overwritten.
 *
 * The unique userId index protects against duplicate records.
 */
export async function ensurePayoutBalance(
  userId: Types.ObjectId,
) {
  try {
    const balance = await PayoutBalance.findOneAndUpdate(
      { userId },
      {
        $setOnInsert: {
          userId,
          currency: PAYOUT_CURRENCY,
          earnedBalanceMinor: 0,
          reservedBalanceMinor: 0,
          paidBalanceMinor: 0,
        },
      },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
        runValidators: true,
      },
    )
      .lean()
      .exec();

    if (!balance) {
      throw new Error(
        "MongoDB did not return the payout balance after initialization.",
      );
    }

    return balance;
  } catch (error) {
    // Another request may have created the balance simultaneously.
    // Retrieve that document instead of failing.
    if (!isDuplicateKeyError(error)) {
      const message =
        error instanceof Error ? error.message : "Unknown database error.";
      throw new Error(`Unable to initialize the payout balance: ${message}`);
    }

    try {
      const existingBalance = await PayoutBalance.findOne({ userId })
        .lean()
        .exec();

      if (existingBalance) {
        return existingBalance;
      }
    } catch (lookupError) {
      const message =
        lookupError instanceof Error
          ? lookupError.message
          : "Unknown database error.";
      throw new Error(
        `Unable to retrieve the payout balance after a concurrent initialization: ${message}`,
      );
    }

    throw new Error(
      "Payout balance initialization conflicted, but the existing balance could not be retrieved.",
    );
  }
}

/**
 * Reconcile newly discovered earnings into the internal ledger.
 *
 * The update is monotonic: it can credit newly discovered earnings, but it
 * never lowers an existing earned balance or touches reserved/paid funds.
 * Refunds and historical corrections therefore require an explicit financial
 * reconciliation instead of an implicit balance reset during a page load.
 */
export async function reconcilePayoutBalanceEarnedMinor(
  userId: Types.ObjectId,
  earnedBalanceMinor: number,
) {
  if (!Number.isSafeInteger(earnedBalanceMinor) || earnedBalanceMinor < 0) {
    throw new Error("Invalid reconciled payout earnings.");
  }

  const balance = await PayoutBalance.findOneAndUpdate(
    { userId },
    { $max: { earnedBalanceMinor } },
    { new: true, runValidators: true },
  )
    .lean()
    .exec();

  if (!balance) {
    throw new Error(
      "Unable to reconcile payout earnings because the balance does not exist.",
    );
  }

  return balance;
}

/**
 * Get a user's available payout balance.
 *
 * Returns null when the user has no configured balance.
 */
export async function getAvailablePayoutBalanceMinor(
  userId: Types.ObjectId,
  session?: ClientSession,
): Promise<number | null> {
  const balance = await getPayoutBalance(userId, session);

  if (!balance) {
    return null;
  }

  return calculateAvailablePayoutBalanceMinor(balance);
}

/**
 * Atomically reserve funds for a withdrawal request.
 *
 * IMPORTANT:
 * This must be called inside the same MongoDB transaction
 * that creates the PayoutsRequest document.
 *
 * It never modifies earnedBalanceMinor or paidBalanceMinor.
 *
 * Returns false when the available balance is insufficient
 * or the balance record does not exist.
 */
export async function reservePayoutBalance(
  userId: Types.ObjectId,
  amountMinor: number,
  session: ClientSession,
): Promise<boolean> {
  assertValidAmount(amountMinor);

  const result = await PayoutBalance.updateOne(
    {
      userId,
      $expr: {
        $gte: [
          {
            $subtract: [
              {
                $subtract: [
                  "$earnedBalanceMinor",
                  "$paidBalanceMinor",
                ],
              },
              "$reservedBalanceMinor",
            ],
          },
          amountMinor,
        ],
      },
    },
    {
      $inc: {
        reservedBalanceMinor: amountMinor,
      },
    },
    { session },
  );

  return result.modifiedCount === 1;
}

/**
 * Release previously reserved funds.
 *
 * Use this when an administrator rejects or cancels
 * a withdrawal request.
 *
 * Must run inside the same transaction as the request
 * status update.
 */
export async function releasePayoutBalance(
  userId: Types.ObjectId,
  amountMinor: number,
  session: ClientSession,
): Promise<boolean> {
  assertValidAmount(amountMinor);

  const result = await PayoutBalance.updateOne(
    {
      userId,
      reservedBalanceMinor: {
        $gte: amountMinor,
      },
    },
    {
      $inc: {
        reservedBalanceMinor: -amountMinor,
      },
    },
    { session },
  );

  return result.modifiedCount === 1;
}

/**
 * Complete a reserved withdrawal.
 *
 * Moves the amount from reservedBalanceMinor
 * to paidBalanceMinor.
 *
 * Does not decrease earnedBalanceMinor.
 *
 * Must run inside the same transaction as the request
 * status update to successful.
 */
export async function completePayoutBalance(
  userId: Types.ObjectId,
  amountMinor: number,
  session: ClientSession,
): Promise<boolean> {
  assertValidAmount(amountMinor);

  const result = await PayoutBalance.updateOne(
    {
      userId,
      reservedBalanceMinor: {
        $gte: amountMinor,
      },
    },
    {
      $inc: {
        reservedBalanceMinor: -amountMinor,
        paidBalanceMinor: amountMinor,
      },
    },
    { session },
  );

  return result.modifiedCount === 1;
}

/**
 * Reverse a payout that was previously marked successful.
 *
 * This restores the successfully paid amount to the available internal
 * balance when the provider later reports a reversal.
 */
export async function reverseCompletedPayoutBalance(
  userId: Types.ObjectId,
  amountMinor: number,
  session: ClientSession,
): Promise<boolean> {
  assertValidAmount(amountMinor);

  const result = await PayoutBalance.updateOne(
    {
      userId,
      paidBalanceMinor: {
        $gte: amountMinor,
      },
    },
    {
      $inc: {
        paidBalanceMinor: -amountMinor,
      },
    },
    { session },
  );

  return result.modifiedCount === 1;
}

/**
 * Build a status history entry.
 */
export function createPayoutStatusHistoryEntry(input: {
  status: PayoutRequestStatus;
  description: string;
  actorType: "user" | "admin" | "system";
  actorId?: Types.ObjectId;
}): IPayoutStatusHistoryEntry {
  return {
    status: input.status,
    description: input.description,
    actorType: input.actorType,
    ...(input.actorId ? { actorId: input.actorId } : {}),
    createdAt: new Date(),
  };
}
