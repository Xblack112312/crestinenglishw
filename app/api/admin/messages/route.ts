
import mongoose, { Types } from "mongoose";
import { NextResponse } from "next/server";

import {
  AuthorizationError,
  requireAdmin,
} from "@/lib/server";
import { connectToDatabase } from "@/lib/database";

import {
  getEligibleCourseStudents,
  InboxEligibilityError,
} from "@/lib/inbox/eligibility";

import { createStudentMessageSchema } from "@/lib/validation/messages";

import StudentMessage from "@/models/StudentMessage";
import StudentMessageDelivery from "@/models/StudentMessageDelivery";
import Course from "@/models/Course";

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

export async function GET(request: Request) {
  try {
    const admin = await requireAdmin();
    await connectToDatabase();
    const url = new URL(request.url);
    const rawLimit = url.searchParams.get("limit");
    const cursor = url.searchParams.get("cursor");
    const limit = rawLimit === null ? 30 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      return jsonResponse({ success: false, error: "Limit must be between 1 and 50." }, 400);
    }
    if (cursor && !/^[a-f\d]{24}$/i.test(cursor)) {
      return jsonResponse({ success: false, error: "Invalid sent-message cursor." }, 400);
    }

    const messages = await StudentMessage.find({
      senderId: new Types.ObjectId(admin._id.toString()),
      ...(cursor ? { _id: { $lt: new Types.ObjectId(cursor) } } : {}),
    })
      .select("_id courseId subject body recipientType recipientCount createdAt")
      .sort({ _id: -1 })
      .limit(limit + 1)
      .lean();

    const hasMore = messages.length > limit;
    const page = messages.slice(0, limit);
    const courses = await Course.find({ _id: { $in: page.map((item) => item.courseId) } })
      .select("_id title")
      .lean();
    const courseById = new Map(courses.map((course) => [course._id.toString(), course.title]));

    return jsonResponse({
      success: true,
      announcements: page.map((item) => ({
        id: item._id.toString(),
        sender: {
          id: admin._id.toString(),
          name: admin.name,
          email: admin.email,
          avatar: admin.avatar ?? null,
        },
        course: { id: item.courseId.toString(), title: courseById.get(item.courseId.toString()) ?? "Course" },
        subject: item.subject,
        body: item.body,
        preview: item.body.replace(/\s+/g, " ").slice(0, 180),
        recipientType: item.recipientType,
        recipientCount: item.recipientCount,
        createdAt: item.createdAt?.toISOString() ?? null,
      })),
      pagination: {
        limit,
        hasMore,
        nextCursor: hasMore && page.length ? page[page.length - 1]._id.toString() : null,
      },
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return jsonResponse({ success: false, error: error.message }, error.status);
    }
    console.error("[ADMIN SENT MESSAGES API ERROR]", error);
    return jsonResponse({ success: false, error: "Unable to retrieve sent announcements." }, 500);
  }
}

export async function POST(request: Request) {
  let session: mongoose.ClientSession | null = null;

  try {
    // ---------------------------------------------------------
    // 1. Authenticate the admin
    // ---------------------------------------------------------

    // The admin's identity and role come from the database.
    // We never trust a sender ID supplied by the client.
    const admin = await requireAdmin();

    await connectToDatabase();

    // ---------------------------------------------------------
    // 2. Parse and validate the request body
    // ---------------------------------------------------------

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

    const parsed = createStudentMessageSchema.safeParse(body);

    if (!parsed.success) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid announcement data.",
          issues: parsed.error.issues,
        },
        400,
      );
    }

    const data = parsed.data;

    // ---------------------------------------------------------
    // 3. Revalidate course recipients
    // ---------------------------------------------------------

    // The server determines the actual recipients.
    // The client cannot submit its own recipient count.
    const selectedStudentIds =
      data.recipientType === "selected_course_students"
        ? data.selectedStudentIds
        : undefined;

    const eligibility = await getEligibleCourseStudents({
      courseId: data.courseId,
      selectedStudentIds,
    });

    // ---------------------------------------------------------
    // 4. Create the announcement and deliveries atomically
    // ---------------------------------------------------------

    const transactionSession = await mongoose.startSession();

    session = transactionSession;

    const createdMessage =
      await transactionSession.withTransaction<{
        id: string;
        createdAt: string;
      }>(async (activeSession) => {
        // Create the original announcement.
        const [message] = await StudentMessage.create(
          [
            {
              senderId: new Types.ObjectId(admin._id.toString()),
              courseId: new Types.ObjectId(data.courseId),
              subject: data.subject,
              body: data.body,
              recipientType: data.recipientType,
              recipientCount: eligibility.recipientCount,
            },
          ],
          {
            session: activeSession,
          },
        );

        const deliveredAt = new Date();

        // Insert deliveries in batches.
        // This avoids creating one oversized database operation.
        const batchSize = 1_000;

        for (
          let start = 0;
          start < eligibility.recipientIds.length;
          start += batchSize
        ) {
          const recipientBatch = eligibility.recipientIds.slice(
            start,
            start + batchSize,
          );

          await StudentMessageDelivery.insertMany(
            recipientBatch.map((recipientId) => ({
              messageId: message._id,
              recipientId: new Types.ObjectId(recipientId),
              deliveredAt,
              readAt: null,
              archivedAt: null,
            })),
            {
              session: activeSession,
              ordered: true,
            },
          );
        }

        // Return the created announcement information
        // directly from the transaction callback.
        return {
          id: message._id.toString(),
          createdAt: (
            message.createdAt ?? deliveredAt
          ).toISOString(),
        };
      });

    // ---------------------------------------------------------
    // 5. Return the successful response
    // ---------------------------------------------------------

    return jsonResponse(
      {
        success: true,
        message: "Announcement sent successfully.",
        announcement: {
          id: createdMessage.id,
          sender: {
            id: admin._id.toString(),
            name: admin.name,
            email: admin.email,
            avatar: admin.avatar ?? null,
          },
          course: eligibility.course,
          subject: data.subject,
          recipientType: data.recipientType,
          recipientCount: eligibility.recipientCount,
          createdAt: createdMessage.createdAt,
        },
      },
      201,
    );
  } catch (error) {
    // ---------------------------------------------------------
    // 6. Handle expected errors
    // ---------------------------------------------------------

    if (error instanceof AuthorizationError) {
      return jsonResponse(
        {
          success: false,
          error: error.message,
        },
        error.status,
      );
    }

    if (error instanceof InboxEligibilityError) {
      const status = error.message.includes(
        "no longer have access",
      )
        ? 409
        : 400;

      return jsonResponse(
        {
          success: false,
          error: error.message,
        },
        status,
      );
    }

    // ---------------------------------------------------------
    // 7. Handle unexpected errors
    // ---------------------------------------------------------

    console.error("[ADMIN ANNOUNCEMENT API ERROR]", error);

    return jsonResponse(
      {
        success: false,
        error: "Unable to send the announcement.",
      },
      500,
    );
  } finally {
    // Always close the MongoDB session.
    if (session) {
      await session.endSession();
    }
  }
}
