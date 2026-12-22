import mongoose, { Schema, type Model, type Types } from "mongoose";

export interface IPasswordChangeChallenge {
  userId: Types.ObjectId;
  sessionVersion: number;

  otpDigest: string;
  newPasswordHash: string;

  attempts: number;
  otpGeneration: number;
  emailIdempotencyKey: string;

  expiresAt: Date;
  resendAvailableAt: Date;
  emailSentAt: Date | null;
  consumedAt: Date | null;

  createdAt?: Date;
  updatedAt?: Date;
}

const passwordChangeChallengeSchema = new Schema<IPasswordChangeChallenge>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    sessionVersion: {
      type: Number,
      required: true,
      min: 0,
    },

    otpDigest: {
      type: String,
      required: true,
      select: false,
    },

    emailIdempotencyKey: {
      type: String,
      required: true,
      select: false,
    },

    newPasswordHash: {
      type: String,
      required: true,
      select: false,
    },

    attempts: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      max: 5,
    },

    otpGeneration: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },

    expiresAt: {
      type: Date,
      required: true,
    },

    resendAvailableAt: {
      type: Date,
      required: true,
    },

    emailSentAt: {
      type: Date,
      default: null,
    },

    consumedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    strict: true,
  },
);

// Exactly one challenge document per user.
// New requests replace the previous challenge rather than creating duplicates.
passwordChangeChallengeSchema.index(
  { userId: 1 },
  {
    unique: true,
    name: "one_password_change_challenge_per_user",
  },
);

// Automatically remove expired challenge documents.
passwordChangeChallengeSchema.index(
  { expiresAt: 1 },
  {
    expireAfterSeconds: 0,
    name: "password_change_challenge_ttl",
  },
);

const PasswordChangeChallenge =
  (mongoose.models.PasswordChangeChallenge as
    | Model<IPasswordChangeChallenge>
    | undefined) ??
  mongoose.model<IPasswordChangeChallenge>(
    "PasswordChangeChallenge",
    passwordChangeChallengeSchema,
  );

export default PasswordChangeChallenge;
