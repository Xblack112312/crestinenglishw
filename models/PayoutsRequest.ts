import mongoose, { Schema, Types, type Model } from "mongoose";

import {
  PAYOUT_CURRENCY,
  PAYOUT_EXPECTED_PROCESSING_WINDOW,
} from "@/lib/payouts/constants";

import {
  PAYOUT_REQUEST_STATUSES,
  type PayoutCardBrand,
  type PayoutDestinationType,
  type PayoutRequestStatus,
  type PayoutWalletProvider,
} from "@/lib/payouts/types";

export const PAYOUT_NOTIFICATION_STATUSES = [
  "pending",
  "sent",
  "failed",
  "not_configured",
] as const;

export type PayoutNotificationStatus =
  (typeof PAYOUT_NOTIFICATION_STATUSES)[number];

export type PayoutActorType = "user" | "admin" | "system";

export interface IPayoutDestinationSnapshot {
  id: Types.ObjectId;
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

export interface IPayoutStatusHistoryEntry {
  status: PayoutRequestStatus;
  description: string;
  actorType: PayoutActorType;
  actorId?: Types.ObjectId;
  providerStatus?: string | null;
  createdAt: Date;
}

export interface IPayoutsRequest {
  reference: string;
  idempotencyKey: string;

  // Request owner.
  userId: Types.ObjectId;
  requesterEmail: string;
  requesterName: string;

  // Present only while the user has an active request.
  activeRequestUserId?: Types.ObjectId;

  currency: typeof PAYOUT_CURRENCY;

  // No deductions: net amount always equals gross amount.
  grossAmountMinor: number;
  netPayoutAmountMinor: number;

  providerTransactionId?: string | null;
  providerReference?: string | null;
  providerStatus?: string | null;
  providerStatusDescription?: string | null;
  actualProviderFeeMinor?: number | null;

  destinationId: Types.ObjectId;
  destinationType: PayoutDestinationType;
  maskedDestination: string;
  destinationSnapshot: IPayoutDestinationSnapshot;

  status: PayoutRequestStatus;
  statusDescription: string;
  expectedProcessingWindow: string;

  adminNote?: string | null;
  rejectionReason?: string | null;

  reviewedBy?: Types.ObjectId | null;
  reviewedAt?: Date | null;
  processedAt?: Date | null;
  submittedAt?: Date | null;
  completedAt?: Date | null;

  adminNotificationStatus: PayoutNotificationStatus;
  requesterNotificationStatus: PayoutNotificationStatus;

  adminNotificationError?: string | null;
  requesterNotificationError?: string | null;

  adminNotificationSentAt?: Date | null;
  requesterNotificationSentAt?: Date | null;
  lastNotificationError?: string | null;

  lastUpdatedBy?: Types.ObjectId | null;

  statusHistory: IPayoutStatusHistoryEntry[];

  createdAt?: Date;
  updatedAt?: Date;
}

const destinationSnapshotSchema =
  new Schema<IPayoutDestinationSnapshot>(
    {
      id: {
        type: Schema.Types.ObjectId,
        required: true,
        immutable: true,
      },
      type: {
        type: String,
        enum: ["wallet", "bank_card"],
        required: true,
        immutable: true,
      },
      provider: {
        type: String,
        enum: ["paymob"],
        required: true,
        immutable: true,
      },
      walletProvider: {
        type: String,
        enum: ["vodafone", "etisalat", "orange"],
        immutable: true,
      },
      bankName: {
        type: String,
        trim: true,
        maxlength: 120,
        immutable: true,
      },
      cardBrand: {
        type: String,
        enum: ["visa", "mastercard", "meeza", "unknown"],
        immutable: true,
      },
      expiryMonth: {
        type: Number,
        min: 1,
        max: 12,
        immutable: true,
      },
      expiryYear: {
        type: Number,
        min: 2000,
        max: 2200,
        immutable: true,
      },
      maskedValue: {
        type: String,
        required: true,
        trim: true,
        maxlength: 64,
        immutable: true,
      },
      label: {
        type: String,
        required: true,
        trim: true,
        maxlength: 120,
        immutable: true,
      },
    },
    { _id: false, strict: "throw" },
  );

const statusHistorySchema =
  new Schema<IPayoutStatusHistoryEntry>(
    {
      status: {
        type: String,
        enum: PAYOUT_REQUEST_STATUSES,
        required: true,
      },
      description: {
        type: String,
        required: true,
        trim: true,
        maxlength: 500,
      },
      actorType: {
        type: String,
        enum: ["user", "admin", "system"],
        required: true,
      },
      actorId: {
        type: Schema.Types.ObjectId,
        ref: "User",
      },
      providerStatus: {
        type: String,
        trim: true,
        maxlength: 120,
        default: null,
      },
      createdAt: {
        type: Date,
        required: true,
        default: Date.now,
      },
    },
    { _id: false, strict: "throw" },
  );

const payoutsRequestSchema = new Schema<IPayoutsRequest>(
  {
    reference: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
    },
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },
    requesterEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      immutable: true,
    },
    requesterName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
      immutable: true,
    },
    activeRequestUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: undefined,
    },
    currency: {
      type: String,
      enum: [PAYOUT_CURRENCY],
      required: true,
      immutable: true,
    },
    grossAmountMinor: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,
    },
    netPayoutAmountMinor: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,
    },
    providerTransactionId: {
      type: String,
      trim: true,
      maxlength: 160,
      default: null,
    },
    providerReference: {
      type: String,
      trim: true,
      maxlength: 160,
      default: null,
    },
    providerStatus: {
      type: String,
      trim: true,
      maxlength: 120,
      default: null,
    },
    providerStatusDescription: {
      type: String,
      trim: true,
      maxlength: 500,
      default: null,
    },
    actualProviderFeeMinor: {
      type: Number,
      min: 0,
      default: null,
    },
    destinationId: {
      type: Schema.Types.ObjectId,
      ref: "PayoutDestination",
      required: true,
      immutable: true,
    },
    destinationType: {
      type: String,
      enum: ["wallet", "bank_card"],
      required: true,
      immutable: true,
    },
    maskedDestination: {
      type: String,
      required: true,
      trim: true,
      maxlength: 64,
      immutable: true,
    },
    destinationSnapshot: {
      type: destinationSnapshotSchema,
      required: true,
      immutable: true,
    },
    status: {
      type: String,
      enum: PAYOUT_REQUEST_STATUSES,
      required: true,
      default: "pending",
    },
    statusDescription: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    expectedProcessingWindow: {
      type: String,
      required: true,
      default: PAYOUT_EXPECTED_PROCESSING_WINDOW,
      immutable: true,
    },
    adminNote: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: null,
    },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: null,
    },
    reviewedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    processedAt: {
      type: Date,
      default: null,
    },
    submittedAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    adminNotificationStatus: {
      type: String,
      enum: PAYOUT_NOTIFICATION_STATUSES,
      required: true,
      default: "pending",
    },
    requesterNotificationStatus: {
      type: String,
      enum: PAYOUT_NOTIFICATION_STATUSES,
      required: true,
      default: "pending",
    },
    adminNotificationError: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: null,
    },
    requesterNotificationError: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: null,
    },
    adminNotificationSentAt: {
      type: Date,
      default: null,
    },
    requesterNotificationSentAt: {
      type: Date,
      default: null,
    },
    lastNotificationError: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: null,
    },
    lastUpdatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    statusHistory: {
      type: [statusHistorySchema],
      required: true,
      default: [],
    },
  },
  {
    timestamps: true,
    collection: "payoutsrequests",
    strict: "throw",
  },
);

payoutsRequestSchema.index(
  { reference: 1 },
  {
    unique: true,
    name: "unique_payout_request_reference",
  },
);

payoutsRequestSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    name: "unique_payout_request_user_idempotency",
  },
);

// Database-level protection against multiple active requests per user.
payoutsRequestSchema.index(
  { activeRequestUserId: 1 },
  {
    unique: true,
    sparse: true,
    name: "unique_active_payout_request_per_user",
  },
);

payoutsRequestSchema.index(
  { userId: 1, createdAt: -1 },
  { name: "payout_requests_by_user_date" },
);

payoutsRequestSchema.index(
  { status: 1, createdAt: -1 },
  { name: "payout_requests_by_status_date" },
);

const PayoutsRequest =
  (mongoose.models.PayoutsRequest as Model<IPayoutsRequest>) ||
  mongoose.model<IPayoutsRequest>(
    "PayoutsRequest",
    payoutsRequestSchema,
  );

export default PayoutsRequest;
