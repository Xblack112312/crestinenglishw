import mongoose, { Schema, Types, type Model } from "mongoose";

import { PAYOUT_CURRENCY } from "@/lib/payouts/constants";

export interface IPayoutBalance {
  userId: Types.ObjectId;
  currency: typeof PAYOUT_CURRENCY;

  // Total eligible earnings. Never reduced when a request is created.
  earnedBalanceMinor: number;

  // Money reserved by pending, approved, or processing requests.
  reservedBalanceMinor: number;

  // Money already paid out successfully.
  paidBalanceMinor: number;

  createdAt?: Date;
  updatedAt?: Date;
}

const payoutBalanceSchema = new Schema<IPayoutBalance>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    currency: {
      type: String,
      enum: [PAYOUT_CURRENCY],
      required: true,
      default: PAYOUT_CURRENCY,
    },
    earnedBalanceMinor: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    reservedBalanceMinor: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
    paidBalanceMinor: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
    collection: "payoutbalances",
    strict: "throw",
  },
);

payoutBalanceSchema.index(
  { userId: 1 },
  { unique: true, name: "unique_payout_balance_user" },
);

const PayoutBalance =
  (mongoose.models.PayoutBalance as Model<IPayoutBalance>) ||
  mongoose.model<IPayoutBalance>("PayoutBalance", payoutBalanceSchema);

export default PayoutBalance;