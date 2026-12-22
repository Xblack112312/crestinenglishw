import { Types } from "mongoose";

import { connectToDatabase } from "@/lib/database";
import { AuthorizationError, requireAdmin } from "@/lib/server";
import BillingInvoice from "@/models/BillingInvoice";
import Course from "@/models/Course";
import CourseRelease from "@/models/CourseRelease";
import Enrollment from "@/models/Enrollment";
import EnrollmentAccessRevocation from "@/models/EnrollmentAccessRevocation";
import LessonProgress from "@/models/LessonProgress";
import Payment from "@/models/Payment";
import User from "@/models/User";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ enrollmentId: string }> },
) {
  const startedAt = performance.now();

  try {
    await requireAdmin();
    await connectToDatabase();

    const { enrollmentId } = await params;
    if (!Types.ObjectId.isValid(enrollmentId)) {
      return Response.json({ error: "Invalid enrollment ID." }, { status: 400 });
    }

    const enrollment = await Enrollment.findById(enrollmentId)
      .select({
        userId: 1,
        courseId: 1,
        status: 1,
        billingType: 1,
        paymentMethod: 1,
        amountMinor: 1,
        currency: 1,
        billingIntervalDays: 1,
        currentPeriodStart: 1,
        currentPeriodEnd: 1,
        nextBillingAt: 1,
        periodVersion: 1,
        paymobSubscriptionId: 1,
        paymobPlanId: 1,
        paymobSubscriptionStatus: 1,
        lastSuccessfulPaymentId: 1,
        cancelAtPeriodEnd: 1,
        cancelledAt: 1,
        accessRevokedAt: 1,
        createdAt: 1,
        updatedAt: 1,
      })
      .lean();

    if (!enrollment) {
      return Response.json({ error: "Enrollment not found." }, { status: 404 });
    }

    const [student, course, invoices, payments, release, revocation] = await Promise.all([
      User.findById(enrollment.userId)
        .select("name email avatar grade educationSystem")
        .lean(),
      Course.findById(enrollment.courseId)
        .select("title thumbnail")
        .lean(),
      BillingInvoice.find({ enrollmentId })
        .sort({ createdAt: -1 })
        .select({
          userId: 1,
          courseId: 1,
          enrollmentId: 1,
          periodVersion: 1,
          billingType: 1,
          paymentMethod: 1,
          status: 1,
          amountMinor: 1,
          currency: 1,
          billingPeriodStart: 1,
          billingPeriodEnd: 1,
          dueAt: 1,
          paidAt: 1,
          paidByPaymentId: 1,
          createdAt: 1,
        })
        .lean(),
      Payment.find({ enrollmentId })
        .sort({ createdAt: -1 })
        .select({
          userId: 1,
          courseId: 1,
          enrollmentId: 1,
          kind: 1,
          billingType: 1,
          paymentMethod: 1,
          billingInvoiceId: 1,
          status: 1,
          amountMinor: 1,
          currency: 1,
          paidAt: 1,
          createdAt: 1,
          billingPeriodStart: 1,
          billingPeriodEnd: 1,
          paymobOrderId: 1,
          paymobTransactionId: 1,
        })
        .lean(),
      CourseRelease.findOne({ courseId: enrollment.courseId })
        .sort({ publishedAt: -1, revision: -1 })
        .select("_id modules revision publishedAt")
        .lean(),
      EnrollmentAccessRevocation.findOne({ enrollmentId }).lean(),
    ]);

    const modules = release?.modules ?? [];
    const lessonIds = modules.flatMap((courseModule: {
      lessons: Array<{ _id: Types.ObjectId }>;
    }) => courseModule.lessons.map((lesson) => lesson._id));

    const progress = release && lessonIds.length > 0
      ? await LessonProgress.find({
          userId: enrollment.userId,
          courseId: enrollment.courseId,
          courseReleaseId: release._id,
          lessonId: { $in: lessonIds },
        })
          .select("moduleId lessonId status completedAt")
          .lean()
      : [];

    const completedLessonIds = new Set(
      progress
        .filter((record) => record.status === "completed")
        .map((record) => record.lessonId.toString()),
    );

    const moduleProgress = modules.map((courseModule: {
      _id: Types.ObjectId;
      title: string;
      lessons: Array<{ _id: Types.ObjectId }>;
    }) => {
      const moduleLessonIds = courseModule.lessons.map((lesson) => lesson._id.toString());
      const completedCount = moduleLessonIds.filter((lessonId) =>
        completedLessonIds.has(lessonId),
      ).length;

      return {
        id: courseModule._id.toString(),
        title: courseModule.title,
        completedLessons: completedCount,
        totalLessons: moduleLessonIds.length,
        completionPercent: moduleLessonIds.length > 0
          ? Math.round((completedCount / moduleLessonIds.length) * 100)
          : 0,
      };
    });

    const paymentsById = new Map(
      payments.map((payment) => [payment._id.toString(), payment]),
    );
    const totalLessons = lessonIds.length;
    const completedLessons = completedLessonIds.size;

    console.info("[admin enrollments] detail", {
      durationMs: Math.round(performance.now() - startedAt),
      enrollmentId,
    });

    return Response.json({
      enrollment: {
        ...enrollment,
        id: enrollment._id.toString(),
        userId: enrollment.userId.toString(),
        courseId: enrollment.courseId.toString(),
        student,
        course,
        invoices: invoices.map((invoice) => {
          const payment = invoice.paidByPaymentId
            ? paymentsById.get(invoice.paidByPaymentId.toString())
            : undefined;

          return {
            id: invoice._id.toString(),
            status: invoice.status,
            amountMinor: invoice.amountMinor,
            currency: invoice.currency,
            billingPeriodStart: invoice.billingPeriodStart,
            billingPeriodEnd: invoice.billingPeriodEnd,
            dueAt: invoice.dueAt,
            paidAt: invoice.paidAt,
            payment: payment
              ? {
                  id: payment._id.toString(),
                  status: payment.status,
                  transactionId: payment.paymobTransactionId ?? null,
                  orderId: payment.paymobOrderId ?? null,
                  paidAt: payment.paidAt,
                }
              : null,
          };
        }),
        payments: payments.map((payment) => ({
          id: payment._id.toString(),
          invoiceId: payment.billingInvoiceId?.toString() ?? null,
          status: payment.status,
          amountMinor: payment.amountMinor,
          currency: payment.currency,
          paymentMethod: payment.paymentMethod,
          paidAt: payment.paidAt,
          createdAt: payment.createdAt,
          transactionId: payment.paymobTransactionId ?? null,
          orderId: payment.paymobOrderId ?? null,
        })),
        progress: {
          completedLessons,
          totalLessons,
          completionPercent: totalLessons > 0
            ? Math.round((completedLessons / totalLessons) * 100)
            : 0,
          modules: moduleProgress,
        },
        revocation: revocation
          ? {
              reason: revocation.reason,
              otherReason: revocation.otherReason,
              note: revocation.note,
              revokedAt: revocation.revokedAt,
              adminId: revocation.adminId.toString(),
            }
          : null,
        publishedRelease: release
          ? {
              id: release._id.toString(),
              revision: release.revision,
              publishedAt: release.publishedAt,
            }
          : null,
      },
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return Response.json({ error: error.message }, { status: error.status });
    }

    console.error("[admin enrollments] detail failed", error);
    return Response.json({ error: "Unable to load enrollment details." }, { status: 500 });
  }
}
