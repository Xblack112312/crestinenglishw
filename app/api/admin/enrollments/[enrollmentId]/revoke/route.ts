import { z } from "zod";
import { AuthorizationError, requireAdmin } from "@/lib/server";
import { connectToDatabase } from "@/lib/database";
import Enrollment from "@/models/Enrollment";
import EnrollmentAccessRevocation from "@/models/EnrollmentAccessRevocation";
import mongoose, { Types } from "mongoose";
import { revocationReasons } from "@/lib/enrollments/types";

const schema = z.object({
  reason: z.enum(revocationReasons),
  otherReason: z.string().trim().min(10).max(300).nullable(),
  note: z.string().trim().max(1000).nullable().optional(),
  confirmationName: z.string().trim().min(2).max(32),
}).strict().superRefine((value, context) => {
  if (value.reason === "other" && !value.otherReason) {context.addIssue({ code: "custom", path: ["otherReason"], message: "Describe the other reason." });}
  if (value.reason !== "other" && value.otherReason !== null) {context.addIssue({ code: "custom", path: ["otherReason"], message: "Custom reason is only allowed for Other." });}
});

export async function POST(request: Request, { params }: { params: Promise<{ enrollmentId: string }> }) {
  const startedAt = performance.now();
  try {
    const admin = await requireAdmin(); await connectToDatabase();
    const { enrollmentId } = await params;
    if (!Types.ObjectId.isValid(enrollmentId)) {return Response.json({ error: "Invalid enrollment ID." }, { status: 400 });}
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) {return Response.json({ error: "Invalid revocation request.", issues: parsed.error.issues }, { status: 400 });}
    if (parsed.data.confirmationName.trim().toLocaleLowerCase() !== admin.name.trim().toLocaleLowerCase()) {return Response.json({ error: "Confirmation name does not match the authenticated administrator." }, { status: 403 });}

    const session = await mongoose.startSession();
    let response: { revokedAt: Date; alreadyRevoked: boolean } | undefined;
    try {
      response = await session.withTransaction(async () => {
        const enrollment = await Enrollment.findOne({ _id: enrollmentId, accessRevokedAt: null }).session(session);
        if (!enrollment) {
          const existing = await EnrollmentAccessRevocation.findOne({ enrollmentId }).session(session).lean();
          if (existing) {return { revokedAt: existing.revokedAt, alreadyRevoked: true };}
          throw new Error("ENROLLMENT_NOT_FOUND");
        }
        const revokedAt = new Date();
        const updated = await Enrollment.updateOne({ _id: enrollmentId, accessRevokedAt: null }, { $set: { accessRevokedAt: revokedAt } }, { session });
        if (updated.modifiedCount !== 1) {throw new Error("REVOCATION_RACE");}
        await EnrollmentAccessRevocation.create([{
          enrollmentId: enrollment._id, studentId: enrollment.userId, courseId: enrollment.courseId, adminId: admin._id,
          reason: parsed.data.reason, otherReason: parsed.data.otherReason, note: parsed.data.note || null,
          enrollmentStatus: enrollment.status, revokedAt,
        }], { session });
        return { revokedAt, alreadyRevoked: false };
      });
    } finally { await session.endSession(); }
    if (!response) {throw new Error("Revocation transaction returned no result.");}
    console.info("[admin enrollments] revoke", { durationMs: Math.round(performance.now() - startedAt), enrollmentId, alreadyRevoked: response.alreadyRevoked });
    return Response.json({ ...response, revocation: { reason: parsed.data.reason, otherReason: parsed.data.otherReason, note: parsed.data.note || null, revokedBy: admin.name, revokedAt: response.revokedAt } });
  } catch (error) {
    if (error instanceof AuthorizationError) {return Response.json({ error: error.message }, { status: error.status });}
    if (error instanceof Error && error.message === "ENROLLMENT_NOT_FOUND") {return Response.json({ error: "Enrollment not found." }, { status: 404 });}
    console.error("[admin enrollments] revoke failed", error);
    return Response.json({ error: "Unable to revoke enrollment access." }, { status: 500 });
  }
}
