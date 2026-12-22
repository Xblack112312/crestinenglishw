import { Types } from "mongoose";
import { connection, NextResponse } from "next/server";
import BillingInvoice from "@/models/BillingInvoice";
import {
  AuthorizationError,
  requireRole,
} from "@/lib/server";

import Course from "@/models/Course";
import CourseRelease from "@/models/CourseRelease";
import Enrollment from "@/models/Enrollment";
import LessonProgress from "@/models/LessonProgress";

const privateNoStoreHeaders = {
  "Cache-Control": "private, no-store",
};

// Only the fields needed to calculate course progress are loaded
// from each immutable CourseRelease.
type ReleaseProjection = {
  _id: Types.ObjectId;
  courseId: Types.ObjectId;
  revision: number;
  publishedAt: Date;
  modules: Array<{
    _id: Types.ObjectId;
    lessons: Array<{
      _id: Types.ObjectId;
    }>;
  }>;
};

type ReleaseLearningData = {
  releaseId: Types.ObjectId;
  totalLessons: number;
  validLessonKeys: Set<string>;
};

function toIsoDate(value: Date | null | undefined): string | null {
  if (!(value instanceof Date)) {
    return null;
  }

  if (Number.isNaN(value.getTime())) {
    return null;
  }

  return value.toISOString();
}

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: privateNoStoreHeaders,
  });
}

export async function GET() {
  await connection();

  try {
    // ---------------------------------------------------------
    // 1. Authenticate the student
    // ---------------------------------------------------------

    // requireRole retrieves the database-backed user.
    // We never accept userId from the client.
    const user = await requireRole("student");

    const now = new Date();

    // ---------------------------------------------------------
    // 2. Retrieve currently accessible enrollments
    // ---------------------------------------------------------

    const enrollments = await Enrollment.find({
      userId: user._id,
      status: {
        $in: ["active", "suspended", "past_due", "expired"],
      },
    })
      .select(
        [
          "courseId",
          "billingType",
          "paymentMethod",
          "amountMinor",
          "currency",
          "currentPeriodStart",
          "currentPeriodEnd",
          "nextBillingAt",
          "status",
          "cancelAtPeriodEnd",
          "periodVersion",
        ].join(" "),
      )
      .sort({ updatedAt: -1 })
      .lean();

    if (enrollments.length === 0) {
      return jsonResponse({
        success: true,
        total: 0,
        courses: [],
      });
    }

    const courseIds = enrollments.map((enrollment) => enrollment.courseId);

    // ---------------------------------------------------------
    // 3. Retrieve published courses and their latest releases
    // ---------------------------------------------------------

    const [courseRows, releaseRows] = await Promise.all([
      Course.find({
        _id: { $in: courseIds },
        status: "published",
      })
        .select("title slug shortDescription thumbnail")
        .lean(),

      // One aggregation retrieves the latest release per course.
      // Sorting by publication time matches requireCourseAccess.
      CourseRelease.aggregate<ReleaseProjection>([
        {
          $match: {
            courseId: { $in: courseIds },
          },
        },
        {
          $sort: {
            courseId: 1,
            publishedAt: -1,
            revision: -1,
          },
        },
        {
          $group: {
            _id: "$courseId",
            release: { $first: "$$ROOT" },
          },
        },
        {
          $replaceRoot: {
            newRoot: "$release",
          },
        },
        {
          $project: {
            _id: 1,
            courseId: 1,
            revision: 1,
            publishedAt: 1,
            "modules._id": 1,
            "modules.lessons._id": 1,
          },
        },
      ]),
    ]);

    const courseById = new Map(
      courseRows.map((course) => [course._id.toString(), course]),
    );

    const releaseByCourseId = new Map(
      releaseRows.map((release) => [release.courseId.toString(), release]),
    );

    // Only return courses that have both a published Course
    // and an immutable published release.
    const availableEnrollments = enrollments.filter((enrollment) => {
      const courseId = enrollment.courseId.toString();

      return courseById.has(courseId) && releaseByCourseId.has(courseId);
    });

    if (availableEnrollments.length === 0) {
      return jsonResponse({
        success: true,
        total: 0,
        courses: [],
      });
    }

    const renewalInvoices = await BillingInvoice.find({
      userId: user._id,
      courseId: { $in: availableEnrollments.map((e) => e.courseId) },
      status: { $in: ["open", "overdue"] },
    })
      .select(
        "courseId enrollmentId amountMinor currency billingPeriodStart billingPeriodEnd periodVersion status",
      )
      .sort({ billingPeriodEnd: -1 })
      .lean();

    const renewalInvoiceByCourseId = new Map<
      string,
      (typeof renewalInvoices)[number]
    >();

    const enrollmentByCourseId = new Map(
      availableEnrollments.map((enrollment) => [
        enrollment.courseId.toString(),
        enrollment,
      ]),
    );

    for (const invoice of renewalInvoices) {
      const courseId = invoice.courseId.toString();
      const enrollment = enrollmentByCourseId.get(courseId);

      if (!enrollment) continue;

      if (invoice.enrollmentId.toString() !== enrollment._id.toString()) {
        continue;
      }

      if (invoice.periodVersion !== enrollment.periodVersion) {
        continue;
      }

      if (!renewalInvoiceByCourseId.has(courseId)) {
        renewalInvoiceByCourseId.set(courseId, invoice);
      }
    }

    // ---------------------------------------------------------
    // 4. Build a validated learning index for each release
    // ---------------------------------------------------------

    const learningDataByCourse = new Map<string, ReleaseLearningData>();

    for (const enrollment of availableEnrollments) {
      const courseId = enrollment.courseId.toString();
      const release = releaseByCourseId.get(courseId);

      if (!release) {
        continue;
      }

      let totalLessons = 0;

      const validLessonKeys = new Set<string>();

      for (const courseModule of release.modules ?? []) {
        const moduleId = courseModule._id.toString();

        for (const lesson of courseModule.lessons ?? []) {
          totalLessons += 1;

          // A lesson is identified by both its module and lesson IDs.
          validLessonKeys.add(`${moduleId}:${lesson._id.toString()}`);
        }
      }

      learningDataByCourse.set(courseId, {
        releaseId: release._id,
        totalLessons,
        validLessonKeys,
      });
    }

    // ---------------------------------------------------------
    // 5. Retrieve completed progress in bulk
    // ---------------------------------------------------------

    const progressScopes = availableEnrollments
      .map((enrollment) => {
        const courseId = enrollment.courseId.toString();
        const learningData = learningDataByCourse.get(courseId);

        if (!learningData || learningData.totalLessons === 0) {
          return null;
        }

        return {
          courseId: enrollment.courseId,
          courseReleaseId: learningData.releaseId,
        };
      })
      .filter(
        (
          scope,
        ): scope is {
          courseId: Types.ObjectId;
          courseReleaseId: Types.ObjectId;
        } => scope !== null,
      );

    const completedProgress =
      progressScopes.length > 0
        ? await LessonProgress.find({
            userId: user._id,
            status: "completed",
            $or: progressScopes,
          })
            .select("courseId moduleId lessonId")
            .lean()
        : [];

    // ---------------------------------------------------------
    // 6. Validate and count completed lessons
    // ---------------------------------------------------------

    const completedLessonKeysByCourse = new Map<string, Set<string>>();

    for (const progress of completedProgress) {
      const courseId = progress.courseId.toString();

      const learningData = learningDataByCourse.get(courseId);

      if (!learningData) {
        continue;
      }

      const lessonKey =
        `${progress.moduleId.toString()}:` + `${progress.lessonId.toString()}`;

      // Never count progress for lessons that do not belong
      // to the currently published release.
      if (!learningData.validLessonKeys.has(lessonKey)) {
        continue;
      }

      let completedSet = completedLessonKeysByCourse.get(courseId);

      if (!completedSet) {
        completedSet = new Set<string>();
        completedLessonKeysByCourse.set(courseId, completedSet);
      }

      // A Set prevents duplicate records from inflating progress.
      completedSet.add(lessonKey);
    }

    // ---------------------------------------------------------
    // 7. Build the student-facing response
    // ---------------------------------------------------------

    const courses = availableEnrollments.map((enrollment) => {
      const courseId = enrollment.courseId.toString();

      const course = courseById.get(courseId)!;

      const learningData = learningDataByCourse.get(courseId)!;

      const completedLessons =
        completedLessonKeysByCourse.get(courseId)?.size ?? 0;

      const totalLessons = learningData.totalLessons;

      const percentage =
        totalLessons === 0
          ? 0
          : Math.round((completedLessons / totalLessons) * 100);

      const renewalInvoice = renewalInvoiceByCourseId.get(courseId);

      const periodEnded =
        enrollment.currentPeriodEnd instanceof Date &&
        enrollment.currentPeriodEnd.getTime() <= now.getTime();

      const accessExpired =
        enrollment.status === "suspended" ||
        enrollment.status === "expired" ||
        periodEnded;

      const renewalEligible =
        accessExpired ||
        enrollment.status === "suspended" ||
        enrollment.status === "past_due";

      const renewalRequired =
        Boolean(renewalInvoice) &&
        !enrollment.cancelAtPeriodEnd &&
        renewalEligible;

      return {
        courseId,
        enrollmentId: enrollment._id.toString(),

        title: course.title,
        slug: course.slug,
        shortDescription: course.shortDescription ?? "",
        thumbnail: course.thumbnail ?? "",

        billingType: enrollment.billingType,
        paymentMethod: enrollment.paymentMethod,

        amountMinor: enrollment.amountMinor,
        currency: enrollment.currency,

        currentPeriodStart: toIsoDate(enrollment.currentPeriodStart),

        currentPeriodEnd: toIsoDate(enrollment.currentPeriodEnd),

        nextBillingAt: toIsoDate(enrollment.nextBillingAt),

        enrollmentStatus: enrollment.status,
        accessExpired,
        cancelAtPeriodEnd: enrollment.cancelAtPeriodEnd,

        renewalRequired,

        renewal:
          renewalRequired && renewalInvoice
            ? {
                billingInvoiceId: renewalInvoice._id.toString(),
                amountMinor: renewalInvoice.amountMinor,
                currency: renewalInvoice.currency,
                billingPeriodEnd: toIsoDate(renewalInvoice.billingPeriodEnd),
                status: renewalInvoice.status,
              }
            : null,

        progress: {
          completedLessons,
          totalLessons,
          percentage,
        },
      };
    });

    return jsonResponse({
      success: true,
      total: courses.length,
      courses,
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return jsonResponse(
        {
          success: false,
          error: error.message,
        },
        error.status,
      );
    }

    console.error("[MY COURSES API ERROR]", error);

    return jsonResponse(
      {
        success: false,
        error: "Unable to retrieve your courses.",
      },
      500,
    );
  }
}
