
import { Types } from "mongoose";
import { connection, NextResponse } from "next/server";

import {
  AuthorizationError,
  requireRole,
} from "@/lib/server";
import { connectToDatabase } from "@/lib/database";

import StudentMessage from "@/models/StudentMessage";
import StudentMessageDelivery from "@/models/StudentMessageDelivery";
import Course from "@/models/Course";
import User from "@/models/User";

const privateNoStoreHeaders = {
  "Cache-Control": "private, no-store",
};

const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 50;

type InboxRow = {
  deliveryId: string;
  messageId: string;
  subject: string;
  preview: string;
  courseTitle: string;
  senderName: string;
  senderEmail: string;
  senderAvatar: string | null;
  deliveredAt: Date;
  readAt: Date | null;
  createdAt: Date;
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
  await connection();

  try {
    // 1. Authenticate the student.
    const user = await requireRole("student");

    await connectToDatabase();

    // 2. Validate pagination parameters.
    // GET request bodies are not reliably supported, so pagination
    // uses a delivery ID cursor in the query string.
    const url = new URL(request.url);

    const rawLimit = url.searchParams.get("limit");
    const cursor = url.searchParams.get("cursor");
    const folder = url.searchParams.get("folder") ?? "inbox";

    if (!["inbox", "unread", "archived"].includes(folder)) {
      return jsonResponse({ success: false, error: "Invalid inbox folder." }, 400);
    }

    const limit =
      rawLimit === null ? DEFAULT_LIMIT : Number(rawLimit);

    if (
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > MAX_LIMIT
    ) {
      return jsonResponse(
        {
          success: false,
          error: `Limit must be between 1 and ${MAX_LIMIT}.`,
        },
        400,
      );
    }

    if (cursor && !/^[a-f\d]{24}$/i.test(cursor)) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid inbox cursor.",
        },
        400,
      );
    }

    // 3. Retrieve the student's inbox and unread count together.
    const baseFilter = {
      recipientId: user._id,
      ...(folder === "archived" ? { archivedAt: { $ne: null } } : { archivedAt: null }),
      ...(folder === "unread" ? { readAt: null } : {}),
    };

    const [rows, unreadCount, total] = await Promise.all([
      StudentMessageDelivery.aggregate<InboxRow>([
        {
          $match: {
            ...baseFilter,
            ...(cursor
              ? {
                  _id: {
                    $lt: new Types.ObjectId(cursor),
                  },
                }
              : {}),
          },
        },
        {
          $sort: {
            _id: -1,
          },
        },
        {
          $limit: limit + 1,
        },
        {
          $lookup: {
            from: StudentMessage.collection.name,
            localField: "messageId",
            foreignField: "_id",
            as: "message",
          },
        },
        {
          $unwind: "$message",
        },
        {
          $lookup: {
            from: Course.collection.name,
            let: { courseId: "$message.courseId" },
            pipeline: [
              { $match: { $expr: { $eq: ["$_id", "$$courseId"] } } },
              { $project: { _id: 0, title: 1 } },
            ],
            as: "course",
          },
        },
        {
          $lookup: {
            from: User.collection.name,
            let: { senderId: "$message.senderId" },
            pipeline: [
              { $match: { $expr: { $eq: ["$_id", "$$senderId"] } } },
              { $project: { _id: 0, name: 1, email: 1, avatar: 1 } },
            ],
            as: "sender",
          },
        },
        {
          $project: {
            _id: 0,
            deliveryId: {
              $toString: "$_id",
            },
            messageId: {
              $toString: "$message._id",
            },
            subject: "$message.subject",
            preview: {
              $substrCP: ["$message.body", 0, 180],
            },
            courseTitle: {
              $ifNull: [
                {
                  $arrayElemAt: ["$course.title", 0],
                },
                "Course",
              ],
            },
            senderName: {
              $ifNull: [
                {
                  $arrayElemAt: ["$sender.name", 0],
                },
                "Administrator",
              ],
            },
            senderEmail: {
              $ifNull: [
                { $arrayElemAt: ["$sender.email", 0] },
                "",
              ],
            },
            senderAvatar: {
              $ifNull: [
                { $arrayElemAt: ["$sender.avatar", 0] },
                null,
              ],
            },
            deliveredAt: 1,
            readAt: 1,
            createdAt: 1,
          },
        },
      ]),

      StudentMessageDelivery.countDocuments({
        recipientId: user._id,
        archivedAt: null,
        readAt: null,
      }),

      StudentMessageDelivery.countDocuments(baseFilter),
    ]);

    // 4. Determine whether another page exists.
    const hasMore = rows.length > limit;
    const deliveries = rows.slice(0, limit);

    const nextCursor =
      hasMore && deliveries.length > 0
        ? deliveries[deliveries.length - 1].deliveryId
        : null;

    return jsonResponse({
      success: true,
      unreadCount,
      total,
      deliveries,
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

    console.error("[STUDENT INBOX API ERROR]", error);

    return jsonResponse(
      {
        success: false,
        error: "Unable to retrieve your inbox.",
      },
      500,
    );
  }
}
