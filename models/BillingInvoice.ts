
import mongoose, { Document, Schema, Types } from "mongoose";

export type BillingInvoiceStatus = "open" | "paid" | "overdue" | "void";

export type BillingReminderStatus =
  | "pending"
  | "sending"
  | "sent"
  | "failed"
  | "manual_review";

export type BillingMitChargeStatus =
  | "not_applicable"
  | "scheduled"
  | "processing"
  | "outcome_unknown"
  | "retry_scheduled"
  | "paid"
  | "manual_review";

export type BillingScheduleStatus =
  | "pending"
  | "scheduling"
  | "scheduled"
  | "failed";

export interface IBillingInvoice extends Document {
  userId: Types.ObjectId;
  courseId: Types.ObjectId;
  enrollmentId: Types.ObjectId;

  periodVersion: number;

  billingType: "recurring" | "manual";
  paymentMethod: "card" | "wallet";

  amountMinor: number;
  currency: string;

  billingPeriodStart: Date;
  billingPeriodEnd: Date;
  dueAt: Date;

  status: BillingInvoiceStatus;

  // ---------------------------------------------------------------
  // Reminder delivery
  // ---------------------------------------------------------------

  reminderStatus: BillingReminderStatus;
  reminderSentAt: Date | null;
  reminderAttempts: number;
  reminderError: string | null;
  reminderClaimedAt: Date | null;
  reminderClaimToken: string | null;
  reminderProviderMessageId: string | null;
  reminderNextAttemptAt: Date | null;
  reminderFirstAttemptAt: Date | null;

  reminderPayload: {
    from: string;
    to: string;
    subject: string;
    html: string;
  } | null;

  // ---------------------------------------------------------------
  // Local recurring card charge orchestration
  // ---------------------------------------------------------------

  mitChargeStatus: BillingMitChargeStatus;

  // Number of distinct Payment attempts created for this invoice.
  // Does not count HTTP retries.
  mitChargeAttempts: number;

  // Current or most recent MIT Payment.
  mitCurrentPaymentId: Types.ObjectId | null;

  // Invoice-level worker claim.
  mitClaimToken: string | null;
  mitClaimedAt: Date | null;
  mitClaimExpiresAt: Date | null;

  // Retry and recovery scheduling.
  mitNextAttemptAt: Date | null;
  mitLastAttemptAt: Date | null;
  mitOutcomeUnknownAt: Date | null;

  mitLastErrorCode: string | null;
  mitLastErrorMessage: string | null;

  // ---------------------------------------------------------------
  // Settlement
  // ---------------------------------------------------------------

  paidAt: Date | null;
  paidByPaymentId: Types.ObjectId | null;

  overdueAt: Date | null;
  voidedAt: Date | null;

  // Durable state for the reminder/deadline/MIT event dispatch.
  scheduleStatus: BillingScheduleStatus;
  scheduleAttempts: number;
  scheduleClaimToken: string | null;
  scheduleClaimedAt: Date | null;
  scheduleError: string | null;

  createdAt: Date;
  updatedAt: Date;
}

const BillingInvoiceSchema = new Schema<IBillingInvoice>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    courseId: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      required: true,
      immutable: true,
    },

    enrollmentId: {
      type: Schema.Types.ObjectId,
      ref: "Enrollment",
      required: true,
      immutable: true,
    },

    periodVersion: {
      type: Number,
      required: true,
      min: 1,
      immutable: true,
    },

    billingType: {
      type: String,
      enum: ["recurring", "manual"],
      required: true,
      immutable: true,
    },

    paymentMethod: {
      type: String,
      enum: ["card", "wallet"],
      required: true,
      immutable: true,
    },

    amountMinor: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
      immutable: true,
    },

    currency: {
      type: String,
      enum: ["EGP"],
      default: "EGP",
      required: true,
      immutable: true,
    },

    billingPeriodStart: {
      type: Date,
      required: true,
      immutable: true,
    },

    billingPeriodEnd: {
      type: Date,
      required: true,
      immutable: true,
    },

    dueAt: {
      type: Date,
      required: true,
      immutable: true,
    },

    status: {
      type: String,
      enum: ["open", "paid", "overdue", "void"],
      default: "open",
      required: true,
    },

    // ---------------------------------------------------------------
    // Reminder delivery
    // ---------------------------------------------------------------

    reminderStatus: {
      type: String,
      enum: ["pending", "sending", "sent", "failed", "manual_review"],
      default: "pending",
      required: true,
    },

    reminderSentAt: {
      type: Date,
      default: null,
    },

    reminderAttempts: {
      type: Number,
      default: 0,
      min: 0,
    },

    reminderError: {
      type: String,
      default: null,
      maxlength: 1000,
    },

    reminderClaimedAt: {
      type: Date,
      default: null,
    },

    reminderClaimToken: {
      type: String,
      default: null,
      maxlength: 100,
    },

    reminderProviderMessageId: {
      type: String,
      default: null,
      maxlength: 255,
    },

    reminderNextAttemptAt: {
      type: Date,
      default: null,
    },

    reminderFirstAttemptAt: {
      type: Date,
      default: null,
    },

    reminderPayload: {
      type: Schema.Types.Mixed,
      default: null,
    },

    // ---------------------------------------------------------------
    // Local recurring card charge orchestration
    // ---------------------------------------------------------------

    mitChargeStatus: {
      type: String,
      enum: [
        "not_applicable",
        "scheduled",
        "processing",
        "outcome_unknown",
        "retry_scheduled",
        "paid",
        "manual_review",
      ],
      default: "not_applicable",
      required: true,
    },

    mitChargeAttempts: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
      required: true,
    },

    mitCurrentPaymentId: {
      type: Schema.Types.ObjectId,
      ref: "Payment",
      default: null,
    },

    mitClaimToken: {
      type: String,
      default: null,
      maxlength: 100,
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

    mitNextAttemptAt: {
      type: Date,
      default: null,
    },

    mitLastAttemptAt: {
      type: Date,
      default: null,
    },

    mitOutcomeUnknownAt: {
      type: Date,
      default: null,
    },

    mitLastErrorCode: {
      type: String,
      default: null,
      maxlength: 100,
    },

    mitLastErrorMessage: {
      type: String,
      default: null,
      maxlength: 500,
    },

    // ---------------------------------------------------------------
    // Settlement
    // ---------------------------------------------------------------

    paidAt: {
      type: Date,
      default: null,
    },

    paidByPaymentId: {
      type: Schema.Types.ObjectId,
      ref: "Payment",
      default: null,
    },

    overdueAt: {
      type: Date,
      default: null,
    },

    voidedAt: {
      type: Date,
      default: null,
    },

    scheduleStatus: {
      type: String,
      enum: ["pending", "scheduling", "scheduled", "failed"],
      default: "pending",
      required: true,
    },

    scheduleAttempts: {
      type: Number,
      default: 0,
      min: 0,
      validate: Number.isSafeInteger,
      required: true,
    },

    scheduleClaimToken: {
      type: String,
      default: null,
      maxlength: 100,
      select: false,
    },

    scheduleClaimedAt: {
      type: Date,
      default: null,
    },

    scheduleError: {
      type: String,
      default: null,
      maxlength: 1000,
    },
  },
  {
    timestamps: true,
    strict: "throw",
  },
);

// ---------------------------------------------------------------
// Invoice validation
// ---------------------------------------------------------------

BillingInvoiceSchema.pre("validate", function () {
  const isRecurringCard =
    this.billingType === "recurring" && this.paymentMethod === "card";

  if (!isRecurringCard && this.mitChargeStatus !== "not_applicable") {
    this.invalidate(
      "mitChargeStatus",
      "MIT charge tracking only applies to recurring card invoices.",
    );
  }

  if (!isRecurringCard && this.mitCurrentPaymentId) {
    this.invalidate(
      "mitCurrentPaymentId",
      "MIT payment references only apply to recurring card invoices.",
    );
  }

  if (this.mitChargeAttempts > 0 && !isRecurringCard) {
    this.invalidate(
      "mitChargeAttempts",
      "MIT attempts only apply to recurring card invoices.",
    );
  }

  if (
    this.mitChargeStatus === "outcome_unknown" &&
    !this.mitOutcomeUnknownAt
  ) {
    this.invalidate(
      "mitOutcomeUnknownAt",
      "Unknown MIT outcomes must have an occurrence timestamp.",
    );
  }
});

// ---------------------------------------------------------------
// Indexes
// ---------------------------------------------------------------

BillingInvoiceSchema.index(
  {
    enrollmentId: 1,
    periodVersion: 1,
  },
  {
    unique: true,
    name: "unique_enrollment_billing_period",
  },
);

BillingInvoiceSchema.index({ status: 1, dueAt: 1 });
BillingInvoiceSchema.index({ userId: 1, createdAt: -1 });
BillingInvoiceSchema.index({ enrollmentId: 1, status: 1 });

BillingInvoiceSchema.index({
  reminderStatus: 1,
  reminderNextAttemptAt: 1,
  reminderClaimedAt: 1,
});

// Find recurring card invoices that need charging or recovery.
BillingInvoiceSchema.index({
  billingType: 1,
  paymentMethod: 1,
  status: 1,
  mitChargeStatus: 1,
  mitNextAttemptAt: 1,
});

// Recover expired invoice-level worker claims.
BillingInvoiceSchema.index({
  mitChargeStatus: 1,
  mitClaimExpiresAt: 1,
});

BillingInvoiceSchema.index({
  status: 1,
  scheduleStatus: 1,
  scheduleClaimedAt: 1,
});

const BillingInvoice =
  mongoose.models.BillingInvoice ||
  mongoose.model<IBillingInvoice>("BillingInvoice", BillingInvoiceSchema);

export default BillingInvoice;
