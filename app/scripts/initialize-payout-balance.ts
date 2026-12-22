import { Types } from "mongoose";

import { connectToDatabase } from "@/lib/database";
import { PAYOUT_CURRENCY } from "@/lib/payouts/constants";
import PayoutBalance from "@/models/PayoutBalance";

async function main() {
  const userIdValue = process.env.PAYOUT_OWNER_USER_ID;
  const initialEarnedMinor = Number(
    process.env.PAYOUT_INITIAL_EARNED_MINOR,
  );

  if (!userIdValue || !Types.ObjectId.isValid(userIdValue)) {
    throw new Error("A valid PAYOUT_OWNER_USER_ID is required.");
  }

  if (
    !Number.isSafeInteger(initialEarnedMinor) ||
    initialEarnedMinor < 0
  ) {
    throw new Error("Invalid initial payout balance.");
  }

  await connectToDatabase();

  const userId = new Types.ObjectId(userIdValue);

  const balance = await PayoutBalance.findOneAndUpdate(
    { userId },
    {
      $setOnInsert: {
        userId,
        currency: PAYOUT_CURRENCY,
        earnedBalanceMinor: initialEarnedMinor,
        reservedBalanceMinor: 0,
        paidBalanceMinor: 0,
      },
    },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    },
  );

  if (!balance) {
    throw new Error("Unable to initialize payout balance.");
  }

  console.log("Payout balance initialized or already exists.");
  console.log({
    userId: balance.userId.toString(),
    earnedBalanceMinor: balance.earnedBalanceMinor,
    reservedBalanceMinor: balance.reservedBalanceMinor,
    paidBalanceMinor: balance.paidBalanceMinor,
    currency: balance.currency,
  });
}

main().catch((error) => {
  console.error("Payout balance initialization failed:", error);
  process.exitCode = 1;
});