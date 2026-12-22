import mongoose, { Schema, type Model, type Types } from "mongoose";

export interface IStudentMessageDelivery {
  messageId: Types.ObjectId;
  recipientId: Types.ObjectId;
  deliveredAt: Date;
  readAt: Date | null;
  archivedAt: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

const studentMessageDeliverySchema = new Schema<IStudentMessageDelivery>(
  {
    messageId: {
      type: Schema.Types.ObjectId,
      ref: "StudentMessage",
      required: true,
    },
    recipientId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    deliveredAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    readAt: {
      type: Date,
      default: null,
    },
    archivedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

// A message can be delivered to a recipient only once.
studentMessageDeliverySchema.index(
  { messageId: 1, recipientId: 1 },
  { unique: true },
);
studentMessageDeliverySchema.index({
  recipientId: 1,
  archivedAt: 1,
  _id: -1,
});

// Supports a student's inbox, archive view, and unread count.
studentMessageDeliverySchema.index({
  recipientId: 1,
  archivedAt: 1,
  createdAt: -1,
});
studentMessageDeliverySchema.index({
  recipientId: 1,
  readAt: 1,
  archivedAt: 1,
});

const StudentMessageDelivery =
  (mongoose.models.StudentMessageDelivery as Model<IStudentMessageDelivery>) ||
  mongoose.model<IStudentMessageDelivery>(
    "StudentMessageDelivery",
    studentMessageDeliverySchema,
  );

export default StudentMessageDelivery;
