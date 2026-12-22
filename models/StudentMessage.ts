import mongoose, { Schema, type Model, type Types } from "mongoose";

export const STUDENT_MESSAGE_RECIPIENT_TYPES = [
  "all_course_students",
  "selected_course_students",
] as const;

export type StudentMessageRecipientType =
  (typeof STUDENT_MESSAGE_RECIPIENT_TYPES)[number];

export interface IStudentMessage {
  senderId: Types.ObjectId;
  courseId: Types.ObjectId;
  subject: string;
  body: string;
  recipientType: StudentMessageRecipientType;
  recipientCount: number;
  createdAt?: Date;
  updatedAt?: Date;
}

const studentMessageSchema = new Schema<IStudentMessage>(
  {
    senderId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    courseId: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },
    subject: {
      type: String,
      required: [true, "Message subject is required."],
      trim: true,
      minlength: 1,
      maxlength: 160,
    },
    body: {
      type: String,
      required: [true, "Message body is required."],
      trim: true,
      minlength: 1,
      maxlength: 10000,
    },
    recipientType: {
      type: String,
      required: true,
      enum: STUDENT_MESSAGE_RECIPIENT_TYPES,
    },
    recipientCount: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: Number.isSafeInteger,
        message: "Recipient count must be a safe integer.",
      },
    },
  },
  {
    timestamps: true,
  },
);

studentMessageSchema.index({ courseId: 1, createdAt: -1 });
studentMessageSchema.index({ senderId: 1, createdAt: -1 });

const StudentMessage =
  (mongoose.models.StudentMessage as Model<IStudentMessage>) ||
  mongoose.model<IStudentMessage>("StudentMessage", studentMessageSchema);

export default StudentMessage;
