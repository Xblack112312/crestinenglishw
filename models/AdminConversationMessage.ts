import mongoose, { Schema, type Model, type Types } from "mongoose";

export interface IAdminConversationMessage {
  conversationId: Types.ObjectId;
  senderId: Types.ObjectId;
  subject: string;
  body: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const adminConversationMessageSchema = new Schema<IAdminConversationMessage>(
  {
    conversationId: {
      type: Schema.Types.ObjectId,
      ref: "AdminConversation",
      required: true,
    },
    senderId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    subject: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 160,
    },
    body: {
      type: String,
      required: [true, "Message body is required."],
      trim: true,
      minlength: 1,
      maxlength: 5000,
    },
  },
  {
    timestamps: true,
  },
);

adminConversationMessageSchema.index({
  conversationId: 1,
  createdAt: -1,
});

adminConversationMessageSchema.index({
  senderId: 1,
  createdAt: -1,
});

const AdminConversationMessage =
  (mongoose.models.AdminConversationMessage as
    | Model<IAdminConversationMessage>
    | undefined) ||
  mongoose.model<IAdminConversationMessage>(
    "AdminConversationMessage",
    adminConversationMessageSchema,
  );

export default AdminConversationMessage;
