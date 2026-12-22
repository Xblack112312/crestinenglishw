import mongoose, { Schema, Types, type Model } from "mongoose";

import {
  PAYOUT_CARD_BRANDS,
  PAYOUT_DESTINATION_TYPES,
  PAYOUT_WALLET_PROVIDERS,
  type PayoutCardBrand,
  type PayoutDestinationType,
  type PayoutWalletProvider,
} from "@/lib/payouts/types";

export const PAYOUT_DESTINATION_STATUSES = ["active", "revoked"] as const;
export type PayoutDestinationStatus = (typeof PAYOUT_DESTINATION_STATUSES)[number];

export interface IPayoutDestination {
  userId: Types.ObjectId;
  type: PayoutDestinationType;
  provider: "paymob";
  walletProvider?: PayoutWalletProvider;
  bankCode?: string;
  bankName?: string;
  accountHolderName?: string;
  cardBrand?: PayoutCardBrand;
  expiryMonth?: number;
  expiryYear?: number;
  maskedValue: string;
  label: string;
  secretCiphertext?: string;
  secretKeyVersion?: number;
  fingerprint: string;
  status: PayoutDestinationStatus;
  metadata?: Record<string, string>;
  createdAt?: Date;
  updatedAt?: Date;
}

const payoutDestinationSchema = new Schema<IPayoutDestination>(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    type: { type: String, enum: PAYOUT_DESTINATION_TYPES, required: true, immutable: true },
    provider: { type: String, enum: ["paymob"], required: true, default: "paymob", immutable: true },
    walletProvider: {
      type: String,
      enum: PAYOUT_WALLET_PROVIDERS,
      immutable: true,
      required: function (this: IPayoutDestination): boolean {
        return this.type === "wallet";
      },
    },
    bankCode: {
      type: String,
      trim: true,
      immutable: true,
      required: function (this: IPayoutDestination): boolean {
        return this.type === "bank_card";
      },
    },
    bankName: {
      type: String,
      trim: true,
      immutable: true,
      required: function (this: IPayoutDestination): boolean {
        return this.type === "bank_card";
      },
    },
    accountHolderName: {
      type: String,
      trim: true,
      immutable: true,
      required: function (this: IPayoutDestination): boolean {
        return this.type === "bank_card";
      },
    },
    cardBrand: {
      type: String,
      enum: PAYOUT_CARD_BRANDS,
      immutable: true,
      required: function (this: IPayoutDestination): boolean {
        return this.type === "bank_card";
      },
    },
    expiryMonth: {
      type: Number,
      min: 1,
      max: 12,
      immutable: true,
      required: function (this: IPayoutDestination): boolean {
        return this.type === "bank_card";
      },
    },
    expiryYear: {
      type: Number,
      min: 2000,
      max: 2200,
      immutable: true,
      required: function (this: IPayoutDestination): boolean {
        return this.type === "bank_card";
      },
    },
    maskedValue: { type: String, required: true, trim: true, immutable: true },
    label: { type: String, required: true, trim: true, maxlength: 60 },
    secretCiphertext: { type: String, select: false },
    secretKeyVersion: { type: Number, min: 1, select: false },
    fingerprint: { type: String, required: true, select: false, immutable: true },
    status: { type: String, enum: PAYOUT_DESTINATION_STATUSES, default: "active", required: true },
    metadata: { type: Schema.Types.Mixed, default: undefined },
  },
  { timestamps: true, strict: "throw" },
);

payoutDestinationSchema.index({ userId: 1, fingerprint: 1 }, { unique: true });
payoutDestinationSchema.index({ userId: 1, status: 1, createdAt: -1 });

const PayoutDestination =
  (mongoose.models.PayoutDestination as Model<IPayoutDestination>) ||
  mongoose.model<IPayoutDestination>("PayoutDestination", payoutDestinationSchema);

export default PayoutDestination;
