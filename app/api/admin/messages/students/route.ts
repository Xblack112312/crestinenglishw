
import { Types } from "mongoose";
import { NextResponse } from "next/server";

import {
  AuthorizationError,
  courseAccessEnrollmentFilter,
  requireAdmin,
} from "@/lib/server";
import { connectToDatabase } from "@/lib/database";
import { eligibleStudentsQuerySchema } from "@/lib/validation/messages";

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

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function POST(request: Request) {
  try {
    await requireAdmin();
    await connectToDatabase();

    // 1. Read and validate the JSON body.
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return jsonResponse(
        {
          success: false,
          error: "Invalid JSON request body.",
        },
        400,
      );
    }

    const parsed = eligibleStudentsQuerySchema.safeParse(body);

    if (!parsed.success) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid student search parameters.",
          issues: parsed.error.issues,
        },
        400,
      );
    }

    const { courseId, search, cursor, limit } = parsed.data;

    const courseObjectId = new Types.ObjectId(courseId);

    // 2. Verify that the course is published and has a release.
    const [course, release] = await Promise.all([
      Course.findOne({
        _id: courseObjectId,
        status: "published",
      })
        .select("_id")
        .lean(),

      CourseRelease.exists({
        courseId: courseObjectId,
      }),
    ]);

    if (!course || !release) {
      return jsonResponse(
        {
          success: false,
          error: "This course is not currently available.",
        },
        404,
      );
    }

    // 3. Escape user input before using it in a regular expression.
    const searchRegex = search
      ? new RegExp(escapeRegex(search), "i")
      : null;

    const now = new Date();

    // 4. Retrieve eligible students.
    const students = await Enrollment.aggregate<{
      _id: Types.ObjectId;
      name: string;
      email: string;
      avatar?: string | null;
    }>([
      {
        $match: {
          ...courseAccessEnrollmentFilter(undefined, now),
          courseId: courseObjectId,
          ...(cursor ? { userId: { $gt: new Types.ObjectId(cursor) } } : {}),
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
            ...(searchRegex
              ? [
                  {
                    $match: {
                      $or: [
                        { name: { $regex: searchRegex } },
                        { email: { $regex: searchRegex } },
                      ],
                    },
                  },
                ]
              : []),
            {
              $project: {
                _id: 1,
                name: 1,
                email: 1,
                avatar: 1,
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
        // Deduplicate students before pagination.
        $group: {
          _id: "$student._id",
          name: { $first: "$student.name" },
          email: { $first: "$student.email" },
          avatar: { $first: "$student.avatar" },
        },
      },
      {
        $sort: {
          _id: 1,
        },
      },
      {
        // Fetch one extra student to determine whether another page exists.
        $limit: limit + 1,
      },
    ]);

    // 5. Build pagination information.
    const hasMore = students.length > limit;
    const page = students.slice(0, limit);

    const nextCursor =
      hasMore && page.length > 0
        ? page[page.length - 1]._id.toString()
        : null;

    return jsonResponse({
      success: true,
      students: page.map((student) => ({
        id: student._id.toString(),
        name: student.name,
        email: student.email,
        avatar: student.avatar ?? null,
      })),
      pagination: {
        limit,
        hasMore,
        nextCursor,
      },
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

    console.error("[ADMIN MESSAGE STUDENTS API ERROR]", error);

    return jsonResponse(
      {
        success: false,
        error: "Unable to retrieve eligible students.",
      },
      500,
    );
  }
}
