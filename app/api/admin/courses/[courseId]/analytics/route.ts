import { NextResponse } from "next/server";
import { Types } from "mongoose";

import { connectToDatabase } from "@/lib/database";
import { AuthorizationError, requireAdmin } from "@/lib/server";
import Course from "@/models/Course";
import Content from "@/models/Content";
import CourseRelease from "@/models/CourseRelease";
import Enrollment from "@/models/Enrollment";
import LessonProgress from "@/models/LessonProgress";
import Payment from "@/models/Payment";
import QuizAttempt from "@/models/QuizAttempt";
import User from "@/models/User";

type Context = { params: Promise<{ courseId: string }> };

const MONTH_COUNT = 12;
const DAY_MS = 24 * 60 * 60 * 1000;

function monthKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(date: Date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function monthRange(now: Date) {
  const firstMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - MONTH_COUNT + 1, 1),
  );

  return Array.from({ length: MONTH_COUNT }, (_, index) => {
    const date = new Date(
      Date.UTC(firstMonth.getUTCFullYear(), firstMonth.getUTCMonth() + index, 1),
    );
    return { key: monthKey(date), month: monthLabel(date) };
  });
}

function percentage(value: number, total: number) {
  if (!total) return 0;
  return Math.round((value / total) * 1000) / 10;
}

function growth(current: number, previous: number) {
  if (previous === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function safeDate(value: unknown) {
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

export async function GET(_request: Request, context: Context) {
  try {
    await requireAdmin();
    const { courseId } = await context.params;

    if (!Types.ObjectId.isValid(courseId)) {
      return NextResponse.json({ error: "Course not found." }, { status: 404 });
    }

    await connectToDatabase();

    const course = await Course.findById(courseId)
      .select("title price billingIntervalDays")
      .lean();

    if (!course) {
      return NextResponse.json({ error: "Course not found." }, { status: 404 });
    }

    const courseObjectId = new Types.ObjectId(courseId);
    const currentRelease = await CourseRelease.findOne({ courseId: courseObjectId })
      .sort({ publishedAt: -1, revision: -1 })
      .select("modules")
      .lean();
    const now = new Date();
    const months = monthRange(now);
    const trendStart = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - MONTH_COUNT + 1, 1),
    );
    const recentStart = new Date(now.getTime() - 30 * DAY_MS);
    const previousStart = new Date(now.getTime() - 60 * DAY_MS);

    const [
      enrollmentDocs,
      content,
      paymentSummaryRows,
      paymentMethodRows,
      revenueTrendRows,
      enrollmentTrendRows,
      progressRows,
      activityRows,
      quizAttempts,
      quizTrendRows,
    ] = await Promise.all([
      Enrollment.find({
        courseId: courseObjectId,
        status: { $ne: "pending_payment" },
      })
        .select("userId status createdAt currentPeriodEnd accessRevokedAt")
        .lean(),

      Content.findOne({ courseId: courseObjectId }).select("modules").lean(),

      Payment.aggregate([
        { $match: { courseId: courseObjectId, status: "successful" } },
        {
          $project: {
            amountMinor: 1,
            trendDate: { $ifNull: ["$paidAt", "$createdAt"] },
          },
        },
        {
          $group: {
            _id: null,
            totalMinor: { $sum: "$amountMinor" },
            paymentCount: { $sum: 1 },
            recentMinor: {
              $sum: {
                $cond: [{ $gte: ["$trendDate", recentStart] }, "$amountMinor", 0],
              },
            },
            previousMinor: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $gte: ["$trendDate", previousStart] },
                      { $lt: ["$trendDate", recentStart] },
                    ],
                  },
                  "$amountMinor",
                  0,
                ],
              },
            },
          },
        },
      ]),

      Payment.aggregate([
        { $match: { courseId: courseObjectId, status: "successful" } },
        {
          $group: {
            _id: "$paymentMethod",
            amountMinor: { $sum: "$amountMinor" },
            count: { $sum: 1 },
          },
        },
      ]),

      Payment.aggregate([
        { $match: { courseId: courseObjectId, status: "successful" } },
        {
          $project: {
            amountMinor: 1,
            trendDate: { $ifNull: ["$paidAt", "$createdAt"] },
          },
        },
        { $match: { trendDate: { $gte: trendStart } } },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m",
                date: "$trendDate",
                timezone: "UTC",
              },
            },
            amountMinor: { $sum: "$amountMinor" },
            payments: { $sum: 1 },
          },
        },
      ]),

      Enrollment.aggregate([
        {
          $match: {
            courseId: courseObjectId,
            status: { $ne: "pending_payment" },
            createdAt: { $gte: trendStart },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m",
                date: "$createdAt",
                timezone: "UTC",
              },
            },
            newEnrollments: { $sum: 1 },
          },
        },
      ]),

      LessonProgress.aggregate([
        {
          $match: {
            courseId: courseObjectId,
            ...(currentRelease?._id
              ? { courseReleaseId: currentRelease._id }
              : {}),
            userId: {
              $in: (await Enrollment.distinct("userId", {
                courseId: courseObjectId,
                status: { $ne: "pending_payment" },
              })) as Types.ObjectId[],
            },
          },
        },
        {
          $group: {
            _id: "$userId",
            completedLessons: {
              $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] },
            },
            startedLessons: { $sum: 1 },
          },
        },
      ]),

      LessonProgress.aggregate([
        {
          $match: {
            courseId: courseObjectId,
            ...(currentRelease?._id
              ? { courseReleaseId: currentRelease._id }
              : {}),
            userId: {
              $in: (await Enrollment.distinct("userId", {
                courseId: courseObjectId,
                status: { $ne: "pending_payment" },
              })) as Types.ObjectId[],
            },
            lastAccessedAt: { $gte: trendStart },
          },
        },
        {
          $project: {
            userId: 1,
            status: 1,
            month: {
              $dateToString: {
                format: "%Y-%m",
                date: "$lastAccessedAt",
                timezone: "UTC",
              },
            },
          },
        },
        {
          $group: {
            _id: "$month",
            lessonActivity: { $sum: 1 },
            completedLessons: {
              $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] },
            },
            learners: { $addToSet: "$userId" },
          },
        },
        {
          $project: {
            _id: 1,
            lessonActivity: 1,
            completedLessons: 1,
            activeLearners: { $size: "$learners" },
            learners: 1,
          },
        },
      ]),

      QuizAttempt.find({ courseId: courseObjectId })
        .select("scorePercent passed submittedAt")
        .lean(),

      QuizAttempt.aggregate([
        {
          $match: {
            courseId: courseObjectId,
            submittedAt: { $gte: trendStart },
          },
        },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m",
                date: "$submittedAt",
                timezone: "UTC",
              },
            },
            attempts: { $sum: 1 },
            averageScore: { $avg: "$scorePercent" },
            passed: { $sum: { $cond: ["$passed", 1, 0] } },
          },
        },
      ]),
    ]);

    const enrollmentCount = enrollmentDocs.length;
    const activeLearners = enrollmentDocs.filter((enrollment) => {
      const periodEnd = safeDate(enrollment.currentPeriodEnd);
      return (
        enrollment.status === "active" &&
        !enrollment.accessRevokedAt &&
        Boolean(periodEnd && periodEnd > now)
      );
    }).length;

    const enrolledUserIds = enrollmentDocs.map((enrollment) => enrollment.userId);
    const audienceRows = enrolledUserIds.length
      ? await User.aggregate([
          { $match: { _id: { $in: enrolledUserIds } } },
          {
            $group: {
              _id: {
                grade: "$grade",
                educationSystem: "$educationSystem",
              },
              learners: { $sum: 1 },
            },
          },
        ])
      : [];

    // Student progress is release-scoped. Fall back to editable content only
    // for courses that have never been published and therefore have no release.
    const analyticsModules = currentRelease?.modules ?? content?.modules ?? [];
    const totalLessons = analyticsModules.reduce(
      (total: number, courseModule: { lessons?: unknown[] }) =>
        total + (courseModule.lessons?.length ?? 0),
      0,
    );

    const progressByUser = new Map(
      progressRows.map((row) => [
        row._id.toString(),
        Math.min(row.completedLessons ?? 0, totalLessons),
      ]),
    );
    const totalCompletedLessons = Array.from(progressByUser.values()).reduce(
      (total, completedLessons) => total + completedLessons,
      0,
    );
    const averageProgress = totalLessons
      ? percentage(totalCompletedLessons, enrollmentCount * totalLessons)
      : 0;
    const completedLearners = totalLessons
      ? Array.from({ length: enrollmentCount }, (_, index) => {
          const userId = enrolledUserIds[index];
          return progressByUser.get(userId.toString()) ?? 0;
        }).filter((completedLessons) => completedLessons >= totalLessons).length
      : 0;

    const paymentSummary = paymentSummaryRows[0] ?? {
      totalMinor: 0,
      paymentCount: 0,
      recentMinor: 0,
      previousMinor: 0,
    };
    const totalRevenue = Math.round((paymentSummary.totalMinor ?? 0)) / 100;

    const revenueByMonth = new Map(
      revenueTrendRows.map((row) => [row._id, row]),
    );
    const enrollmentsByMonth = new Map(
      enrollmentTrendRows.map((row) => [row._id, row.newEnrollments ?? 0]),
    );
    const activityByMonth = new Map(
      activityRows.map((row) => [row._id, row]),
    );
    const quizByMonth = new Map(quizTrendRows.map((row) => [row._id, row]));

    let runningEnrollmentTotal = enrollmentDocs.filter((enrollment) => {
      const createdAt = safeDate(enrollment.createdAt);
      return Boolean(createdAt && createdAt < trendStart);
    }).length;

    const enrollmentTrend = months.map(({ key, month }) => {
      const newEnrollments = enrollmentsByMonth.get(key) ?? 0;
      runningEnrollmentTotal += newEnrollments;
      return { month, newEnrollments, totalEnrolled: runningEnrollmentTotal };
    });

    const revenueTrend = months.map(({ key, month }) => {
      const row = revenueByMonth.get(key);
      return {
        month,
        revenue: Math.round((row?.amountMinor ?? 0)) / 100,
        payments: row?.payments ?? 0,
      };
    });

    const activityTrend = months.map(({ key, month }) => {
      const row = activityByMonth.get(key);
      return {
        month,
        lessonActivity: row?.lessonActivity ?? 0,
        completedLessons: row?.completedLessons ?? 0,
        activeLearners: row?.activeLearners ?? 0,
      };
    });

    const quizTrend = months.map(({ key, month }) => {
      const row = quizByMonth.get(key);
      return {
        month,
        attempts: row?.attempts ?? 0,
        averageScore: row?.averageScore
          ? Math.round(row.averageScore * 10) / 10
          : 0,
        passRate: row?.attempts ? percentage(row.passed ?? 0, row.attempts) : 0,
      };
    });

    const statusOrder = [
      ["active", "Active"],
      ["past_due", "Past due"],
      ["expired", "Expired"],
      ["cancelled", "Cancelled"],
      ["suspended", "Suspended"],
    ] as const;
    const statusCounts = new Map<string, number>();
    for (const enrollment of enrollmentDocs) {
      statusCounts.set(
        enrollment.status,
        (statusCounts.get(enrollment.status) ?? 0) + 1,
      );
    }

    const progressDistributionBands: [string, number, number][] = [
      ["0–24%", 0, 24],
      ["25–49%", 25, 49],
      ["50–74%", 50, 74],
      ["75–99%", 75, 99],
      ["Completed", 100, 100],
    ];
    const progressDistribution = progressDistributionBands.map(([label, minimum, maximum]) => ({
      label,
      learners: Array.from({ length: enrollmentCount }, (_, index) => {
        const userId = enrolledUserIds[index];
        const completedLessons = progressByUser.get(userId.toString()) ?? 0;
        return totalLessons ? percentage(completedLessons, totalLessons) : 0;
      }).filter((progress) => progress >= minimum && progress <= maximum).length,
    }));

    const scoreDistributionBands: [string, number, number][] = [
      ["0–49%", 0, 49],
      ["50–69%", 50, 69],
      ["70–84%", 70, 84],
      ["85–100%", 85, 100],
    ];
    const scoreDistribution = scoreDistributionBands.map(([label, minimum, maximum]) => ({
      label,
      attempts: quizAttempts.filter(
        (attempt) =>
          attempt.scorePercent >= minimum && attempt.scorePercent <= maximum,
      ).length,
    }));

    const quizAttemptCount = quizAttempts.length;
    const quizScoreTotal = quizAttempts.reduce(
      (total, attempt) => total + (attempt.scorePercent ?? 0),
      0,
    );
    const quizPassedCount = quizAttempts.filter((attempt) => attempt.passed).length;
    const engagedLearners = new Set(
      activityRows.flatMap((row) =>
        (row.learners ?? []).map((userId: Types.ObjectId) => userId.toString()),
      ),
    ).size;

    const audience = audienceRows
      .map((row) => ({
        label: [row._id?.grade, row._id?.educationSystem]
          .filter(Boolean)
          .map((value: string) =>
            value.startsWith("grade-") ? value.replace("grade-", "Grade ") : value,
          )
          .join(" · ") || "Not specified",
        learners: row.learners ?? 0,
      }))
      .sort((a, b) => b.learners - a.learners);

    return NextResponse.json(
      {
        success: true,
        generatedAt: now.toISOString(),
        course: {
          id: courseObjectId.toString(),
          title: course.title,
          price: course.price ?? 0,
          billingIntervalDays: course.billingIntervalDays ?? 30,
        },
        summary: {
          totalEnrolled: enrollmentCount,
          activeLearners,
          engagedLearners,
          totalRevenue,
          successfulPayments: paymentSummary.paymentCount ?? 0,
          averageRevenuePerLearner: enrollmentCount
            ? Math.round((totalRevenue / enrollmentCount) * 100) / 100
            : 0,
          averageProgress,
          completionRate: percentage(completedLearners, enrollmentCount),
          completedLearners,
          quizAttempts: quizAttemptCount,
          averageQuizScore: quizAttemptCount
            ? Math.round((quizScoreTotal / quizAttemptCount) * 10) / 10
            : 0,
          quizPassRate: percentage(quizPassedCount, quizAttemptCount),
          last30DayEnrollments: enrollmentDocs.filter((enrollment) => {
            const createdAt = safeDate(enrollment.createdAt);
            return Boolean(createdAt && createdAt >= recentStart);
          }).length,
          enrollmentGrowth: growth(
            enrollmentDocs.filter((enrollment) => {
              const createdAt = safeDate(enrollment.createdAt);
              return Boolean(createdAt && createdAt >= recentStart);
            }).length,
            enrollmentDocs.filter((enrollment) => {
              const createdAt = safeDate(enrollment.createdAt);
              return Boolean(
                createdAt && createdAt >= previousStart && createdAt < recentStart,
              );
            }).length,
          ),
          last30DayRevenue: Math.round((paymentSummary.recentMinor ?? 0)) / 100,
          revenueGrowth: growth(
            paymentSummary.recentMinor ?? 0,
            paymentSummary.previousMinor ?? 0,
          ),
        },
        charts: {
          enrollmentTrend,
          revenueTrend,
          activityTrend,
          quizTrend,
          enrollmentStatus: statusOrder.map(([key, label]) => ({
            label,
            learners: statusCounts.get(key) ?? 0,
          })),
          progressDistribution,
          scoreDistribution,
          paymentMethods: paymentMethodRows.map((row) => ({
            label: row._id === "card" ? "Card" : "Wallet",
            revenue: Math.round((row.amountMinor ?? 0)) / 100,
            payments: row.count ?? 0,
          })),
          audience,
        },
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status },
      );
    }

    console.error("Course analytics API failed:", error);
    return NextResponse.json(
      { error: "Unable to retrieve course analytics." },
      { status: 500 },
    );
  }
}
