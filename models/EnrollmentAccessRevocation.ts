import { Schema, model, models, type InferSchemaType } from "mongoose";

const enrollmentAccessRevocationSchema = new Schema(
  {
    enrollmentId: { type: Schema.Types.ObjectId, ref: "Enrollment", required: true, immutable: true },
    studentId: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    courseId: { type: Schema.Types.ObjectId, ref: "Course", required: true, immutable: true },
    adminId: { type: Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    reason: { type: String, enum: ["student_requested_cancellation", "payment_issue", "duplicate_enrollment", "policy_violation", "administrative_correction", "account_eligibility_issue", "access_no_longer_required", "other"], required: true, immutable: true },
    otherReason: { type: String, maxlength: 300, default: null, immutable: true },
    note: { type: String, maxlength: 1000, default: null, immutable: true },
    enrollmentStatus: { type: String, required: true, immutable: true },
    revokedAt: { type: Date, required: true, immutable: true },
  },
  { timestamps: true, strict: "throw" },
);

enrollmentAccessRevocationSchema.index({ enrollmentId:  1 }, { unique: true });
enrollmentAccessRevocationSchema.index({ adminId: 1, revokedAt: -1 });

export type IEnrollmentAccessRevocation = InferSchemaType<typeof enrollmentAccessRevocationSchema>;
const EnrollmentAccessRevocation = models.EnrollmentAccessRevocation || model("EnrollmentAccessRevocation", enrollmentAccessRevocationSchema);
export default EnrollmentAccessRevocation;
