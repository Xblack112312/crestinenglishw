
import { NextResponse } from "next/server";
import { Types } from "mongoose";

import {
  AuthorizationError,
  courseAccessEnrollmentFilter,
  requireAdmin,
} from "@/lib/server";
import { connectToDatabase } from "@/lib/database";

import Course from "@/models/Course";
import CourseRelease from "@/models/CourseRelease";
import Enrollment from "@/models/Enrollment";
import User from "@/models/User";

const privateNoStoreHeaders = {
  "Cache-Control": "private, no-store",
};

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
) {
  return NextResponse.json(body, {
    status,
    headers: privateNoStoreHeaders,
  });
}

export async function POST() {
  try {
    await requireAdmin();
    await connectToDatabase();

    const courses = await Course.find({
      status: "published",
    })
      .select("_id title slug")
      .sort({ title: 1 })
      .lean();

    if (courses.length === 0) {
      return jsonResponse({
        success: true,
        total: 0,
        courses: [],
      });
    }

    const courseIds = courses.map((course) => course._id);

    // Only courses with a published release are available to students.
    const releasedCourseIds = await CourseRelease.distinct(
      "courseId",
      {
        courseId: { $in: courseIds },
      },
    );

    if (releasedCourseIds.length === 0) {
      return jsonResponse({
        success: true,
        total: 0,
        courses: [],
      });
    }

    const now = new Date();

    // Count distinct eligible student accounts for each course.
    const recipientCounts = await Enrollment.aggregate<{
      _id: Types.ObjectId;
      recipientCount: number;
    }>([
      {
        $match: {
          ...courseAccessEnrollmentFilter(undefined, now),
          courseId: { $in: releasedCourseIds },
        },
      },
      {
        $lookup: {
          from: User.collection.name,
          let: {
            enrollmentUserId: "$userId",
          },
          pipeline: [
            {
              $match: {
                $expr: {
                  $eq: ["$_id", "$$enrollmentUserId"],
                },
                role: "student",
              },
            },
            {
              $project: {
                _id: 1,
              },
            },
          ],
          as: "student",
        },
      },
      {
        $unwind: "$student",
      },
      {
        // Prevent duplicate enrollment records from inflating the count.
        $group: {
          _id: {
            courseId: "$courseId",
            studentId: "$student._id",
          },
        },
      },
      {
        $group: {
          _id: "$_id.courseId",
          recipientCount: {
            $sum: 1,
          },
        },
      },
    ]);

    const countByCourseId = new Map(
      recipientCounts.map((item) => [
        item._id.toString(),
        item.recipientCount,
      ]),
    );

    const releasedCourseIdSet = new Set(
      releasedCourseIds.map((id) => id.toString()),
    );

    const result = courses
      .filter((course) =>
        releasedCourseIdSet.has(course._id.toString()),
      )
      .map((course) => ({
        id: course._id.toString(),
        title: course.title,
        slug: course.slug,
        eligibleStudentCount:
          countByCourseId.get(course._id.toString()) ?? 0,
      }));

    return jsonResponse({
      success: true,
      total: result.length,
      courses: result,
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

    console.error("[ADMIN MESSAGE COURSES API ERROR]", error);

    return jsonResponse(
      {
        success: false,
        error: "Unable to retrieve courses.",
      },
      500,
    );
  }
}
