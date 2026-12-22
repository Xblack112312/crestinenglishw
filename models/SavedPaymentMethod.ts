import mongoose, { Document, Schema, Types } from "mongoose";

export type SavedPaymentMethodStatus =
  | "pending_activation"
  | "active"
  | "revoked"
  | "invalid";

export interface ISavedPaymentMethod extends Document {
  userId: Types.ObjectId;
  provider: "paymob";
  providerTokenId: string;
  encryptedToken: string;
  encryptionKeyVersion: number;
  maskedPan: string;
  cardSubtype: string | null;
  initialPaymentId: Types.ObjectId;
  initialPaymobOrderId: string;
  status: SavedPaymentMethodStatus;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const SavedPaymentMethodSchema = new Schema<ISavedPaymentMethod>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      immutable: true,
    },

    provider: {
      type: String,
      enum: ["paymob"],
      required: true,
      immutable: true,
    },

    providerTokenId: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
    },

    // AES-256-GCM ciphertext.
    // Hidden from ordinary queries and all serialized representations.
    // Mutable only for controlled encryption-key rotation.
    encryptedToken: {
      type: String,
      required: true,
      select: false,
    },

    // Must identify the encryption key used for encryptedToken.
    // Mutable only when the ciphertext is re-encrypted.
    encryptionKeyVersion: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
      validate: Number.isSafeInteger,
    },

    maskedPan: {
      type: String,
      required: true,
      trim: true,
      maxlength: 32,
      immutable: true,
    },

    cardSubtype: {
      type: String,
      default: null,
      trim: true,
      maxlength: 64,
      immutable: true,
    },

    initialPaymentId: {
      type: Schema.Types.ObjectId,
      ref: "Payment",
      required: true,
      immutable: true,
    },

    initialPaymobOrderId: {
      type: String,
      required: true,
      trim: true,
      immutable: true,
    },

    status: {
      type: String,
      enum: ["pending_activation", "active", "revoked", "invalid"],
      default: "pending_activation",
      required: true,
    },

    lastUsedAt: {
      type: Date,
      default: null,
    },

    revokedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    strict: "throw",

    toJSON: {
      transform(_doc, ret) {
        Reflect.deleteProperty(ret, "encryptedToken");
        return ret;
      },
    },

    toObject: {
      transform(_doc, ret) {
        Reflect.deleteProperty(ret, "encryptedToken");
        return ret;
      },
    },
  },
);

SavedPaymentMethodSchema.index(
  { provider: 1, providerTokenId: 1 },
  { unique: true },
);

SavedPaymentMethodSchema.index({
  userId: 1,
  status: 1,
  updatedAt: -1,
});

SavedPaymentMethodSchema.index({ initialPaymentId: 1 }, { unique: true });

const SavedPaymentMethod =
  mongoose.models.SavedPaymentMethod ||
  mongoose.model<ISavedPaymentMethod>(
    "SavedPaymentMethod",
    SavedPaymentMethodSchema,
  );

export default SavedPaymentMethod;
