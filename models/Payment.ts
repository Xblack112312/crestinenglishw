import mongoose, { Document, Schema, Types } from "mongoose";

export type PaymentStatus =
  | "pending"
  | "successful"
  | "failed"
  | "cancelled"
  | "expired"
  | "refunded";

export type PaymentMethod = "card" | "wallet";

export type PaymentBillingType = "recurring" | "manual";

export type PaymentKind = "initial" | "renewal";

export type MitAttemptStatus =
  | "not_applicable"
  | "ready"
  | "creating_intention"
  | "intention_created"
  | "submitting"
  | "submitted"
  | "outcome_unknown"
  | "succeeded"
  | "declined"
  | "failed"
  | "manual_review";

export interface IPayment extends Document {
  userId: Types.ObjectId;
  courseId: Types.ObjectId;
  enrollmentId: Types.ObjectId;

  kind: PaymentKind;
  billingType: PaymentBillingType;
  paymentMethod: PaymentMethod;
  billingPhoneNumber: string | null;
  billingInvoiceId: Types.ObjectId | null;
  provider: "paymob";

  amountMinor: number;
  currency: string;

  status: PaymentStatus;

  checkoutReference: string;
  idempotencyKey: string;

  paymobIntentionId?: string;
  paymobOrderId?: string;
  paymobTransactionId?: string;
  paymobSubscriptionId?: string;

  // Saved card used for a local recurring MIT renewal.
  savedPaymentMethodId: Types.ObjectId | null;

  // Durable state of the single MIT submission associated with this Payment.
  mitAttemptStatus: MitAttemptStatus;
  mitSubmissionCount: number;

  // Worker claim/lease information.
  mitClaimId: string | null;
  mitClaimedAt: Date | null;
  mitClaimExpiresAt: Date | null;

  // MIT lifecycle timestamps.
  mitIntentionCreatedAt: Date | null;
  mitSubmissionStartedAt: Date | null;
  mitResponseReceivedAt: Date | null;
  mitOutcomeUnknownAt: Date | null;

  mitLastErrorCode?: string | null;
  mitLastErrorMessage?: string | null;

  billingPeriodStart: Date | null;
  billingPeriodEnd: Date | null;

  paidAt: Date | null;
  failedAt: Date | null;
  expiresAt: Date | null;

  failureCode?: string | null;
  failureMessage?: string | null;

  recurringConsentAt: Date | null;
  recurringConsentVersion: string | null;

  createdAt: Date;
  updatedAt: Date;
}

const PaymentSchema = new Schema<IPayment>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    courseId: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },

    enrollmentId: {
      type: Schema.Types.ObjectId,
      ref: "Enrollment",
      required: true,
    },

    kind: {
      type: String,
      enum: ["initial", "renewal"],
      required: true,
    },

    billingType: {
      type: String,
      enum: ["recurring", "manual"],
      required: true,
    },

    billingInvoiceId: {
      type: Schema.Types.ObjectId,
      ref: "BillingInvoice",
      default: null,
    },

    paymentMethod: {
      type: String,
      enum: ["card", "wallet"],
      required: true,
    },

    provider: {
      type: String,
      enum: ["paymob"],
      default: "paymob",
      required: true,
    },

    amountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },

    billingPhoneNumber: {
      type: String,
      trim: true,
      maxlength: 32,
      default: null,
      immutable: true,
    },

    currency: {
      type: String,
      enum: ["EGP"],
      default: "EGP",
      required: true,
    },

    status: {
      type: String,
      enum: [
        "pending",
        "successful",
        "failed",
        "cancelled",
        "expired",
        "refunded",
      ],
      default: "pending",
      required: true,
    },

    checkoutReference: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    paymobIntentionId: {
      type: String,
      trim: true,
    },

    paymobOrderId: {
      type: String,
      trim: true,
    },

    paymobTransactionId: {
      type: String,
      trim: true,
    },

    paymobSubscriptionId: {
      type: String,
      trim: true,
    },

    // ---------------------------------------------------------------
    // Saved-card MIT fields
    // ---------------------------------------------------------------

    savedPaymentMethodId: {
      type: Schema.Types.ObjectId,
      ref: "SavedPaymentMethod",
      default: null,
    },

    mitAttemptStatus: {
      type: String,
      enum: [
        "not_applicable",
        "ready",
        "creating_intention",
        "intention_created",
        "submitting",
        "submitted",
        "outcome_unknown",
        "succeeded",
        "declined",
        "failed",
        "manual_review",
      ],
      default: "not_applicable",
      required: true,
    },

    // A single Payment must never submit more than one MIT request.
    // A later permitted retry must create a new Payment record.
    mitSubmissionCount: {
      type: Number,
      min: 0,
      max: 1,
      default: 0,
      required: true,
    },

    // Claim information prevents concurrent workers from processing
    // the same MIT Payment at the same time.
    mitClaimId: {
      type: String,
      default: null,
      select: false,
    },

    mitClaimedAt: {
      type: Date,
      default: null,
    },

    mitClaimExpiresAt: {
      type: Date,
      default: null,
    },

    mitIntentionCreatedAt: {
      type: Date,
      default: null,
    },

    // This timestamp is persisted BEFORE sending the MIT HTTP request.
    // If the worker crashes after this point, the outcome is ambiguous.
    mitSubmissionStartedAt: {
      type: Date,
      default: null,
    },

    mitResponseReceivedAt: {
      type: Date,
      default: null,
    },

    mitOutcomeUnknownAt: {
      type: Date,
      default: null,
    },

    mitLastErrorCode: {
      type: String,
      trim: true,
      maxlength: 100,
    },

    mitLastErrorMessage: {
      type: String,
      trim: true,
      maxlength: 500,
    },

    // ---------------------------------------------------------------
    // Billing period and settlement fields
    // ---------------------------------------------------------------

    billingPeriodStart: {
      type: Date,
      default: null,
    },

    billingPeriodEnd: {
      type: Date,
      default: null,
    },

    paidAt: {
      type: Date,
      default: null,
    },

    failedAt: {
      type: Date,
      default: null,
    },

    expiresAt: {
      type: Date,
      default: null,
    },

    failureCode: {
      type: String,
      trim: true,
    },

    failureMessage: {
      type: String,
      trim: true,
      maxlength: 500,
    },

    recurringConsentAt: {
      type: Date,
      default: null,
      immutable: true,
    },

    recurringConsentVersion: {
      type: String,
      default: null,
      maxlength: 64,
      immutable: true,
    },
  },
  {
    timestamps: true,
  },
);

// ---------------------------------------------------------------
// Payment validation
// ---------------------------------------------------------------

PaymentSchema.pre("validate", function () {
  if (this.kind === "renewal" && !this.billingInvoiceId) {
    this.invalidate(
      "billingInvoiceId",
      "Renewal payments must reference a billing invoice.",
    );
  }

  if (
    this.savedPaymentMethodId &&
    !(
      this.kind === "renewal" &&
      this.billingType === "recurring" &&
      this.paymentMethod === "card"
    )
  ) {
    this.invalidate(
      "savedPaymentMethodId",
      "Saved payment methods can only be used for recurring card renewals.",
    );
  }

  if (this.mitAttemptStatus !== "not_applicable") {
    if (
      this.kind !== "renewal" ||
      this.billingType !== "recurring" ||
      this.paymentMethod !== "card" ||
      !this.billingInvoiceId ||
      !this.savedPaymentMethodId
    ) {
      this.invalidate(
        "mitAttemptStatus",
        "MIT attempts require a recurring card renewal with an invoice and saved payment method.",
      );
    }
  }

  const submittedStatuses: MitAttemptStatus[] = [
    "submitting",
    "submitted",
    "outcome_unknown",
    "succeeded",
    "declined",
  ];

  if (
    submittedStatuses.includes(this.mitAttemptStatus) &&
    this.mitSubmissionCount !== 1
  ) {
    this.invalidate(
      "mitSubmissionCount",
      "A submitted MIT attempt must have exactly one submission recorded.",
    );
  }
});

// ---------------------------------------------------------------
// Indexes
// ---------------------------------------------------------------

// Avoid duplicate Paymob transaction processing.
PaymentSchema.index(
  { paymobTransactionId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      paymobTransactionId: { $type: "string" },
    },
  },
);

PaymentSchema.index({
  enrollmentId: 1,
  createdAt: -1,
});

PaymentSchema.index({
  userId: 1,
  createdAt: -1,
});

PaymentSchema.index({
  billingInvoiceId: 1,
  createdAt: -1,
});

PaymentSchema.index({
  paymobIntentionId: 1,
});

PaymentSchema.index(
  { paymobOrderId: 1 },
  {
    unique: true,
    name: "unique_paymob_order_id",
    partialFilterExpression: {
      paymobOrderId: { $type: "string" },
    },
  },
);

PaymentSchema.index({
  savedPaymentMethodId: 1,
});

// Only one pending renewal payment per invoice.
PaymentSchema.index(
  { billingInvoiceId: 1 },
  {
    unique: true,
    name: "unique_pending_renewal_payment_per_invoice",
    partialFilterExpression: {
      kind: "renewal",
      status: "pending",
      billingInvoiceId: { $type: "objectId" },
    },
  },
);

// There can be only one live initial checkout for an enrollment. This keeps
// concurrent checkout requests from creating multiple provider intentions.
PaymentSchema.index(
  { enrollmentId: 1 },
  {
    unique: true,
    name: "unique_pending_initial_payment_per_enrollment",
    partialFilterExpression: {
      kind: "initial",
      status: "pending",
    },
  },
);

// Worker recovery and claim lookup.
PaymentSchema.index({
  mitAttemptStatus: 1,
  mitClaimExpiresAt: 1,
  createdAt: 1,
});

PaymentSchema.index({
  status: 1,
  expiresAt: 1,
});

const Payment =
  mongoose.models.Payment || mongoose.model<IPayment>("Payment", PaymentSchema);

export default Payment;
