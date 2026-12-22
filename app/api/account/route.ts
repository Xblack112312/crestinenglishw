import { connection, NextResponse } from "next/server";

import { AuthorizationError, requireAuth } from "@/lib/server";
import { AVATARS } from "@/lib/avatar";

import Enrollment from "@/models/Enrollment";
import BillingInvoice from "@/models/BillingInvoice";
import Course from "@/models/Course";

type PopulatedCourse = {
  _id: { toString(): string };
  title?: string;
  thumbnail?: string | null;
} | null;

function toIso(value: Date | null | undefined): string | null {
  if (!value) return null;

  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function noStoreHeaders() {
  return { "Cache-Control": "private, no-store, max-age=0" };
}

export async function GET() {
  await connection();

  try {
    // requireAuth resolves the account from the signed session subject, never
    // from a client-visible email field.
    const user = await requireAuth();

    // Importing Course above registers the model used by this populate call.
    const enrollments = await Enrollment.find({ userId: user._id })
      .sort({ createdAt: -1 })
      .populate({
        path: "courseId",
        model: Course,
        select: "title thumbnail",
      })
      .exec();

    const serializedEnrollments = await Promise.all(
      enrollments.map(async (enrollment) => {
        const course = enrollment.courseId as unknown as PopulatedCourse;
        const invoice = await BillingInvoice.findOne({
          userId: user._id,
          enrollmentId: enrollment._id,
        })
          .sort({ createdAt: -1 })
          .select("status amountMinor currency dueAt paidAt createdAt")
          .lean()
          .exec();

        return {
          _id: enrollment._id.toString(),
          status: enrollment.status,
          billingType: enrollment.billingType,
          paymentMethod: enrollment.paymentMethod,
          currentPeriodStart: toIso(enrollment.currentPeriodStart),
          currentPeriodEnd: toIso(enrollment.currentPeriodEnd),
          nextBillingAt: toIso(enrollment.nextBillingAt),
          cancelAtPeriodEnd: enrollment.cancelAtPeriodEnd,
          course: course
            ? {
                _id: course._id.toString(),
                title: course.title ?? "Course",
                thumbnail: course.thumbnail ?? null,
              }
            : null,
          latestInvoice: invoice
            ? {
                status: invoice.status,
                amountMinor: invoice.amountMinor,
                currency: invoice.currency,
                dueAt: toIso(invoice.dueAt),
                paidAt: toIso(invoice.paidAt),
              }
            : null,
        };
      }),
    );

    return NextResponse.json(
      {
        user: {
          _id: user._id.toString(),
          name: user.name,
          email: user.email,
          avatar: user.avatar,
          grade: user.grade ?? null,
          educationSystem: user.educationSystem ?? null,
          createdAt: toIso(user.createdAt),
        },
        availableAvatars: [...AVATARS],
        enrollments: serializedEnrollments,
      },
      { headers: noStoreHeaders() },
    );
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: noStoreHeaders() },
      );
    }

    console.error("[ACCOUNT_GET] Failed to load account data:", error);

    return NextResponse.json(
      { error: "Unable to load your account right now." },
      { status: 500, headers: noStoreHeaders() },
    );
  }
}
