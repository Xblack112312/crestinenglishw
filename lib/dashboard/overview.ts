import { Types } from "mongoose";

import type { Enrollment, EnrollmentStatus, EnrollmentTrendPoint } from "@/constants";
import { connectToDatabase } from "@/lib/database";
import { calculateReleaseProgress } from "@/lib/learning/progress";
import Course from "@/models/Course";
import CourseRelease from "@/models/CourseRelease";
import EnrollmentModel from "@/models/Enrollment";
import LessonProgress from "@/models/LessonProgress";
import User from "@/models/User";

const MONTH_COUNT = 12;

export type DashboardOverviewData = {
  chartData: EnrollmentTrendPoint[];
  enrollments: Enrollment[];
};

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

function statusLabel(
  status: string,
  progress: { completedLessons: number; totalLessons: number },
): EnrollmentStatus {
  if (
    progress.totalLessons > 0 &&
    progress.completedLessons === progress.totalLessons
  ) {
    return "Completed";
  }

  switch (status) {
    case "active":
      return "Active";
    case "past_due":
      return "Past due";
    case "suspended":
      return "Suspended";
    case "expired":
      return "Expired";
    case "cancelled":
      return "Cancelled";
    default:
      return "Expired";
  }
}

function buildMonths(now: Date) {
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

export async function getDashboardOverview(): Promise<DashboardOverviewData> {
  await connectToDatabase();

  const now = new Date();
  const months = buildMonths(now);
  const trendStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - MONTH_COUNT + 1, 1),
  );

  const [enrollmentRows, trendRows] = await Promise.all([
    EnrollmentModel.find({ status: { $ne: "pending_payment" } })
      .select("userId courseId status createdAt")
      .sort({ createdAt: -1 })
      .limit(8)
      .lean(),
    EnrollmentModel.aggregate([
      {
        $match: {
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
          enrollments: { $sum: 1 },
        },
      },
    ]),
  ]);

  if (enrollmentRows.length === 0) {
    return {
      chartData: months.map(({ month }) => ({ month, enrollments: 0 })),
      enrollments: [],
    };
  }

  const courseIds = [
    ...new Set(enrollmentRows.map((row) => row.courseId.toString())),
  ].map((id) => new Types.ObjectId(id));
  const userIds = [
    ...new Set(enrollmentRows.map((row) => row.userId.toString())),
  ].map((id) => new Types.ObjectId(id));

  const [courses, releases, users] = await Promise.all([
    Course.find({ _id: { $in: courseIds } }).select("title").lean(),
    CourseRelease.aggregate([
      { $match: { courseId: { $in: courseIds } } },
      { $sort: { courseId: 1, publishedAt: -1, revision: -1 } },
      { $group: { _id: "$courseId", release: { $first: "$$ROOT" } } },
      { $replaceRoot: { newRoot: "$release" } },
      { $project: { _id: 1, courseId: 1, revision: 1, modules: 1 } },
    ]),
    User.find({ _id: { $in: userIds } }).select("name email").lean(),
  ]);

  const courseById = new Map(
    courses.map((course) => [course._id.toString(), course]),
  );
  const userById = new Map(users.map((user) => [user._id.toString(), user]));
  const releaseByCourseId = new Map<string, (typeof releases)[number]>();

  for (const release of releases) {
    const id = release.courseId.toString();
    if (!releaseByCourseId.has(id)) releaseByCourseId.set(id, release);
  }

  const releaseIds = [...releaseByCourseId.values()].map((release) => release._id);
  const progressRows =
    releaseIds.length > 0
      ? await LessonProgress.find({
          userId: { $in: userIds },
          courseId: { $in: courseIds },
          courseReleaseId: { $in: releaseIds },
          status: "completed",
        })
          .select("userId courseId courseReleaseId moduleId lessonId status")
          .lean()
      : [];

  const progressByScope = new Map<string, typeof progressRows>();
  for (const row of progressRows) {
    const key = [
      row.userId.toString(),
      row.courseId.toString(),
      row.courseReleaseId.toString(),
    ].join(":");
    const current = progressByScope.get(key) ?? [];
    current.push(row);
    progressByScope.set(key, current);
  }

  const enrollments = enrollmentRows.map((row) => {
    const courseId = row.courseId.toString();
    const userId = row.userId.toString();
    const course = courseById.get(courseId);
    const user = userById.get(userId);
    const release = releaseByCourseId.get(courseId);
    const scopeKey = [userId, courseId, release?._id.toString() ?? ""].join(":");
    const progress = calculateReleaseProgress(
      release?.modules,
      progressByScope.get(scopeKey) ?? [],
    );

    return {
      id: row._id.toString(),
      student: user?.name ?? "Unknown student",
      email: user?.email ?? "",
      course: course?.title ?? "Unknown course",
      enrolledAt: row.createdAt.toISOString().slice(0, 10),
      progress: progress.percentage,
      status: statusLabel(row.status, progress),
    } satisfies Enrollment;
  });

  const trendByMonth = new Map(
    trendRows.map((row) => [row._id, row.enrollments ?? 0]),
  );

  return {
    chartData: months.map(({ key, month }) => ({
      month,
      enrollments: trendByMonth.get(key) ?? 0,
    })),
    enrollments,
  };
}
