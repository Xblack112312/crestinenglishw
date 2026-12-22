
import { Types } from "mongoose";
import { NextResponse } from "next/server";

import {
  AuthorizationError,
  requireAdmin,
} from "@/lib/server";
import { connectToDatabase } from "@/lib/database";
import {
  adminConversationActionSchema,
} from "@/lib/validation/messages";

import AdminConversation from "@/models/AdminConversation";
import AdminConversationMessage from "@/models/AdminConversationMessage";
import User from "@/models/User";

const privateNoStoreHeaders = {
  "Cache-Control": "private, no-store",
};

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

type RouteContext = {
  params: Promise<{
    conversationId: string;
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

export async function GET(
  request: Request,
  { params }: RouteContext,
) {
  try {
    const admin = await requireAdmin();
    await connectToDatabase();

    const { conversationId } = await params;

    if (!isValidObjectId(conversationId)) {
      return jsonResponse(
        { success: false, error: "Invalid conversation ID." },
        400,
      );
    }

    const adminId = new Types.ObjectId(admin._id.toString());
    const conversationObjectId = new Types.ObjectId(conversationId);

    // A conversation is visible only to its two participants.
    const conversation = await AdminConversation.findOne({
      _id: conversationObjectId,
      participants: adminId,
    }).lean();

    if (!conversation) {
      return jsonResponse(
        { success: false, error: "Conversation not found." },
        404,
      );
    }

    // Validate pagination.
    const url = new URL(request.url);
    const rawLimit = url.searchParams.get("limit");
    const cursor = url.searchParams.get("cursor");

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

    if (cursor && !isValidObjectId(cursor)) {
      return jsonResponse(
        { success: false, error: "Invalid message cursor." },
        400,
      );
    }

    // Resolve the cursor inside this conversation.
    // This prevents a cursor from another conversation being used.
    const cursorMessage = cursor
      ? await AdminConversationMessage.findOne({
          _id: new Types.ObjectId(cursor),
          conversationId: conversationObjectId,
        })
          .select("_id createdAt")
          .lean()
      : null;

    if (cursor && !cursorMessage) {
      return jsonResponse(
        { success: false, error: "Message cursor not found." },
        400,
      );
    }

    // Fetch newest messages first.
    const messagesDescending = await AdminConversationMessage.find({
      conversationId: conversationObjectId,
      ...(cursorMessage
        ? {
            $or: [
              {
                createdAt: {
                  $lt: cursorMessage.createdAt,
                },
              },
              {
                createdAt: cursorMessage.createdAt,
                _id: {
                  $lt: cursorMessage._id,
                },
              },
            ],
          }
        : {}),
    })
      .sort({
        createdAt: -1,
        _id: -1,
      })
      .limit(limit + 1)
      .lean();

    const hasMore = messagesDescending.length > limit;
    const pageDescending = messagesDescending.slice(0, limit);

    // The next cursor points to the oldest message in this page.
    const nextCursor =
      hasMore && pageDescending.length > 0
        ? pageDescending[pageDescending.length - 1]._id.toString()
        : null;

    // Reverse for chronological display.
    const messages = [...pageDescending].reverse();

    // Retrieve the two participant profiles.
    const participants = await User.find({
      _id: { $in: conversation.participants },
    })
      .select("_id name email avatar")
      .lean();

    const participantById = new Map(
      participants.map((participant) => [
        participant._id.toString(),
        participant,
      ]),
    );

    const otherParticipantId = conversation.participants.find(
      (participantId) =>
        participantId.toString() !== adminId.toString(),
    );

    const otherParticipant = otherParticipantId
      ? participantById.get(otherParticipantId.toString())
      : null;

    return jsonResponse({
      success: true,
      conversation: {
        id: conversation._id.toString(),
        participant: otherParticipant
          ? {
              id: otherParticipant._id.toString(),
              name: otherParticipant.name,
              email: otherParticipant.email,
              avatar: otherParticipant.avatar ?? null,
            }
          : null,
        createdAt: conversation.createdAt?.toISOString() ?? null,
      },
      messages: messages.map((message) => {
        const sender = participantById.get(
          message.senderId.toString(),
        );

        return {
          id: message._id.toString(),
          senderId: message.senderId.toString(),
          senderName: sender?.name ?? "Administrator",
          senderEmail: sender?.email ?? "",
          senderAvatar: sender?.avatar ?? null,
          subject: message.subject?.trim() || "(No subject)",
          body: message.body,
          createdAt: message.createdAt?.toISOString() ?? null,
          isOwn: message.senderId.toString() === adminId.toString(),
        };
      }),
      pagination: {
        limit,
        hasMore,
        nextCursor,
      },
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return jsonResponse(
        { success: false, error: error.message },
        error.status,
      );
    }

    console.error("[ADMIN CONVERSATION DETAIL API ERROR]", error);

    return jsonResponse(
      { success: false, error: "Unable to retrieve this conversation." },
      500,
    );
  }
}

export async function PATCH(
  request: Request,
  { params }: RouteContext,
) {
  try {
    const admin = await requireAdmin();
    await connectToDatabase();

    const { conversationId } = await params;

    if (!isValidObjectId(conversationId)) {
      return jsonResponse(
        { success: false, error: "Invalid conversation ID." },
        400,
      );
    }

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return jsonResponse(
        { success: false, error: "Invalid JSON request body." },
        400,
      );
    }

    const parsed = adminConversationActionSchema.safeParse(body);

    if (!parsed.success) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid conversation action.",
          issues: parsed.error.issues,
        },
        400,
      );
    }

    const adminId = new Types.ObjectId(admin._id.toString());
    const conversationObjectId = new Types.ObjectId(conversationId);

    // Verify that this admin belongs to the conversation.
    const conversation = await AdminConversation.findOne({
      _id: conversationObjectId,
      participants: adminId,
    });

    if (!conversation) {
      return jsonResponse(
        { success: false, error: "Conversation not found." },
        404,
      );
    }

    const readAt = new Date();

    // Update only this administrator's read receipt.
    const receipt = conversation.readReceipts.find(
      (item) => item.userId.toString() === adminId.toString(),
    );

    if (receipt) {
      receipt.lastReadAt = readAt;
    } else {
      conversation.readReceipts.push({
        userId: adminId,
        lastReadAt: readAt,
      });
    }

    await conversation.save();

    return jsonResponse({
      success: true,
      message: "Conversation marked as read.",
      readAt: readAt.toISOString(),
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return jsonResponse(
        { success: false, error: error.message },
        error.status,
      );
    }

    console.error("[ADMIN CONVERSATION READ API ERROR]", error);

    return jsonResponse(
      { success: false, error: "Unable to update the read receipt." },
      500,
    );
  }
}
