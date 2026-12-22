import { AuthorizationError, requireAdmin } from "@/lib/server";
import { connectToDatabase } from "@/lib/database";
import Enrollment from "@/models/Enrollment";
import { listEnrollments } from "@/lib/enrollments/service";
import { connection } from "next/server";

export async function GET(request: Request) {
  const startedAt = performance.now();
  await connection();

  try {
    await requireAdmin();
    await connectToDatabase();
    const result = await listEnrollments(new URL(request.url).searchParams);
    const [total, active, pendingPayment, pastDue, expired, cancelled, suspended, accessRevoked, recurringValue] = await Promise.all([
      Enrollment.countDocuments(), Enrollment.countDocuments({ status: "active" }), Enrollment.countDocuments({ status: "pending_payment" }),
      Enrollment.countDocuments({ status: "past_due" }), Enrollment.countDocuments({ status: "expired" }), Enrollment.countDocuments({ status: "cancelled" }),
      Enrollment.countDocuments({ status: "suspended" }), Enrollment.countDocuments({ accessRevokedAt: { $ne: null } }),
      Enrollment.aggregate<{ total: number }>([{ $match: { status: "active", billingType: "recurring", accessRevokedAt: null } }, { $group: { _id: null, total: { $sum: "$amountMinor" } } }]),
    ]);
    console.info("[admin enrollments] GET", { durationMs: Math.round(performance.now() - startedAt), count: result.enrollments.length });
    return Response.json({ ...result, statistics: { total, active, pendingPayment, pastDue, expired, cancelled, suspended, accessRevoked, recurringActiveValueMinor: recurringValue[0]?.total ?? 0 } });
  } catch (error) {
    if (error instanceof AuthorizationError) {return Response.json({ error: error.message }, { status: error.status });}
    if (error instanceof Error && error.message === "INVALID_FILTER") {return Response.json({ error: "Invalid enrollment filter." }, { status: 400 });}
    console.error("[admin enrollments] list failed", error);
    return Response.json({ error: "Unable to load enrollments." }, { status: 500 });
  }
}
