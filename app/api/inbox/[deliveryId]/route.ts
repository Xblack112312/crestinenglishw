
import { Types } from "mongoose";
import { NextResponse } from "next/server";

import {
  AuthorizationError,
  requireRole,
} from "@/lib/server";
import { connectToDatabase } from "@/lib/database";

import StudentMessageDelivery from "@/models/StudentMessageDelivery";

import {
  studentDeliveryActionSchema,
} from "@/lib/validation/messages";

const privateNoStoreHeaders = {
  "Cache-Control": "private, no-store",
};

type RouteContext = {
  params: Promise<{
    deliveryId: string;
  }>;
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

function isValidObjectId(value: string) {
  return /^[a-f\d]{24}$/i.test(value);
}

type PopulatedMessage = {
  _id: Types.ObjectId;
  subject: string;
  body: string;
  createdAt?: Date;
  courseId:
    | {
        _id: Types.ObjectId;
        title: string;
      }
    | null;
  senderId:
    | {
        _id: Types.ObjectId;
        name: string;
        email: string;
        avatar?: string | null;
      }
    | null;
};

export async function GET(
  _request: Request,
  { params }: RouteContext,
) {
  try {
    // 1. Authenticate the student.
    const user = await requireRole("student");

    await connectToDatabase();

    // 2. Validate the delivery ID.
    const { deliveryId } = await params;

    if (!isValidObjectId(deliveryId)) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid delivery ID.",
        },
        400,
      );
    }

    const deliveryObjectId = new Types.ObjectId(deliveryId);

    // 3. Mark this student's delivery as read.
    // The ownership filter prevents reading another student's message.
    await StudentMessageDelivery.updateOne(
      {
        _id: deliveryObjectId,
        recipientId: user._id,
        readAt: null,
      },
      {
        $set: {
          readAt: new Date(),
        },
      },
    );

    // 4. Retrieve the delivery and its original announcement.
    const delivery = await StudentMessageDelivery.findOne({
      _id: deliveryObjectId,
      recipientId: user._id,
    })
      .populate({
        path: "messageId",
        select: "subject body courseId senderId createdAt",
        populate: [
          {
            path: "courseId",
            select: "title",
          },
          {
            path: "senderId",
            select: "name email avatar",
          },
        ],
      })
      .lean();

    if (!delivery) {
      return jsonResponse(
        {
          success: false,
          error: "Announcement not found.",
        },
        404,
      );
    }

    const message =
      delivery.messageId as unknown as PopulatedMessage | null;

    if (!message || !message._id) {
      return jsonResponse(
        {
          success: false,
          error: "Announcement is no longer available.",
        },
        404,
      );
    }

    // 5. Return the announcement and delivery state.
    return jsonResponse({
      success: true,
      delivery: {
        id: delivery._id.toString(),
        deliveredAt: delivery.deliveredAt.toISOString(),
        readAt: delivery.readAt?.toISOString() ?? null,
        archivedAt: delivery.archivedAt?.toISOString() ?? null,
      },
      announcement: {
        id: message._id.toString(),
        subject: message.subject,
        body: message.body,
        createdAt: message.createdAt?.toISOString() ?? null,
        course: message.courseId
          ? {
              id: message.courseId._id.toString(),
              title: message.courseId.title,
            }
          : null,
        sender: message.senderId
          ? {
              id: message.senderId._id.toString(),
              name: message.senderId.name,
              email: message.senderId.email,
              avatar: message.senderId.avatar ?? null,
            }
          : null,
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

    console.error("[STUDENT INBOX DETAIL API ERROR]", error);

    return jsonResponse(
      {
        success: false,
        error: "Unable to retrieve this announcement.",
      },
      500,
    );
  }
}

export async function PATCH(
  request: Request,
  { params }: RouteContext,
) {
  try {
    // 1. Authenticate the student.
    const user = await requireRole("student");

    await connectToDatabase();

    // 2. Validate the delivery ID.
    const { deliveryId } = await params;

    if (!isValidObjectId(deliveryId)) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid delivery ID.",
        },
        400,
      );
    }

    // 3. Parse the action.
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

    const parsed = studentDeliveryActionSchema.safeParse(body);

    if (!parsed.success) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid delivery action.",
          issues: parsed.error.issues,
        },
        400,
      );
    }

    const { action } = parsed.data;

    // 4. Archive or unarchive only this student's delivery.
    const archivedAt =
      action === "archive" ? new Date() : null;

    const delivery = await StudentMessageDelivery.findOneAndUpdate(
      {
        _id: new Types.ObjectId(deliveryId),
        recipientId: user._id,
      },
      {
        $set: {
          archivedAt,
        },
      },
      {
        new: true,
      },
    )
      .select("_id archivedAt")
      .lean();

    if (!delivery) {
      return jsonResponse(
        {
          success: false,
          error: "Announcement not found.",
        },
        404,
      );
    }

    return jsonResponse({
      success: true,
      message:
        action === "archive"
          ? "Announcement archived successfully."
          : "Announcement restored to your inbox.",
      delivery: {
        id: delivery._id.toString(),
        archivedAt: delivery.archivedAt?.toISOString() ?? null,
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

    console.error("[STUDENT INBOX ACTION API ERROR]", error);

    return jsonResponse(
      {
        success: false,
        error: "Unable to update this announcement.",
      },
      500,
    );
  }
}
