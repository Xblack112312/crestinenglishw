
import mongoose, { Document, Schema, Types } from "mongoose";

export type WebhookEventStatus =
  | "received"
  | "processing"
  | "processed"
  | "failed";

export interface IPaymobWebhookEvent extends Document {
  eventKey: string;
  eventType: string;
  status: WebhookEventStatus;

  paymentId: Types.ObjectId | null;
  enrollmentId: Types.ObjectId | null;

  paymobTransactionId?: string;
  paymobOrderId?: string;
  paymobSubscriptionId?: string;

  payloadHash: string;

  attempts: number;

  // Worker ownership and recovery.
  leaseToken: string | null;
  leaseExpiresAt: Date | null;

  receivedAt: Date;
  processedAt: Date | null;

  lastError?: string;

  createdAt: Date;
  updatedAt: Date;
}

const PaymobWebhookEventSchema = new Schema<IPaymobWebhookEvent>(
  {
    eventKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    eventType: {
      type: String,
      required: true,
      trim: true,
    },

    status: {
      type: String,
      enum: ["received", "processing", "processed", "failed"],
      default: "received",
      required: true,
    },

    paymentId: {
      type: Schema.Types.ObjectId,
      ref: "Payment",
      default: null,
    },

    enrollmentId: {
      type: Schema.Types.ObjectId,
      ref: "Enrollment",
      default: null,
    },

    paymobTransactionId: {
      type: String,
      trim: true,
    },

    paymobOrderId: {
      type: String,
      trim: true,
    },

    paymobSubscriptionId: {
      type: String,
      trim: true,
    },

    // SHA-256 hash of the verified callback payload.
    payloadHash: {
      type: String,
      required: true,
    },

    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },

    // Random ownership token generated for each processing attempt.
    // A previous worker cannot finalize an event after another worker
    // has reclaimed it.
    leaseToken: {
      type: String,
      default: null,
      maxlength: 100,
    },

    // An event can be reclaimed after this timestamp.
    leaseExpiresAt: {
      type: Date,
      default: null,
    },

    receivedAt: {
      type: Date,
      default: Date.now,
    },

    processedAt: {
      type: Date,
      default: null,
    },

    lastError: {
      type: String,
      maxlength: 1000,
    },
  },
  {
    timestamps: true,
    strict: "throw",
  },
);

// Unique provider-event identity.
PaymobWebhookEventSchema.index(
  { eventKey: 1 },
  {
    unique: true,
    name: "unique_paymob_webhook_event",
  },
);

// Find events waiting for processing or failed events eligible for recovery.
PaymobWebhookEventSchema.index({
  status: 1,
  receivedAt: 1,
});

// Find processing events whose worker lease has expired.
PaymobWebhookEventSchema.index({
  status: 1,
  leaseExpiresAt: 1,
});

PaymobWebhookEventSchema.index({
  paymentId: 1,
});

PaymobWebhookEventSchema.index({
  enrollmentId: 1,
});

const PaymobWebhookEvent =
  mongoose.models.PaymobWebhookEvent ||
  mongoose.model<IPaymobWebhookEvent>(
    "PaymobWebhookEvent",
    PaymobWebhookEventSchema,
  );

export default PaymobWebhookEvent;
