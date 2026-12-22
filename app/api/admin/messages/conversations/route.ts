import mongoose, { Types } from "mongoose";
import { NextResponse } from "next/server";

import { AuthorizationError, requireAdmin } from "@/lib/server";
import { connectToDatabase } from "@/lib/database";

import { createAdminMessageSchema } from "@/lib/validation/messages";

import AdminConversation from "@/models/AdminConversation";
import AdminConversationMessage from "@/models/AdminConversationMessage";
import User from "@/models/User";

const privateNoStoreHeaders = {
  "Cache-Control": "private, no-store",
};

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: privateNoStoreHeaders,
  });
}

function isValidObjectId(value: string) {
  return /^[a-f\d]{24}$/i.test(value);
}

export async function GET() {
  try {
    const admin = await requireAdmin();
    await connectToDatabase();

    const adminId = new Types.ObjectId(admin._id.toString());

    // Retrieve only conversations in which this admin participates.
    const conversations = await AdminConversation.find({
      participants: adminId,
    })
      .sort({
        lastMessageAt: -1,
        _id: -1,
      })
      .limit(50)
      .lean();

    if (conversations.length === 0) {
      return jsonResponse({
        success: true,
        total: 0,
        conversations: [],
      });
    }

    const conversationIds = conversations.map(
      (conversation) => conversation._id,
    );

    // Calculate unread incoming messages for each conversation.
    // Messages sent by the current admin are never counted as unread.
    const unreadRows = await AdminConversation.aggregate<{
      _id: Types.ObjectId;
      unreadCount: number;
    }>([
      {
        $match: {
          _id: { $in: conversationIds },
        },
      },
      {
        $addFields: {
          currentReceipt: {
            $arrayElemAt: [
              {
                $filter: {
                  input: { $ifNull: ["$readReceipts", []] },
                  as: "receipt",
                  cond: {
                    $eq: ["$$receipt.userId", adminId],
                  },
                },
              },
              0,
            ],
          },
        },
      },
      {
        $lookup: {
          from: AdminConversationMessage.collection.name,
          let: {
            conversationId: "$_id",
            lastReadAt: {
              $ifNull: ["$currentReceipt.lastReadAt", new Date(0)],
            },
          },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [
                    {
                      $eq: ["$conversationId", "$$conversationId"],
                    },
                    {
                      $ne: ["$senderId", adminId],
                    },
                    {
                      $gt: ["$createdAt", "$$lastReadAt"],
                    },
                  ],
                },
              },
            },
            {
              $count: "count",
            },
          ],
          as: "unreadMessages",
        },
      },
      {
        $project: {
          _id: 1,
          unreadCount: {
            $ifNull: [
              {
                $arrayElemAt: ["$unreadMessages.count", 0],
              },
              0,
            ],
          },
        },
      },
    ]);

    const unreadByConversation = new Map(
      unreadRows.map((item) => [item._id.toString(), item.unreadCount]),
    );

    const otherAdminIds = conversations.flatMap((conversation) =>
      conversation.participants.filter(
        (participantId) => participantId.toString() !== adminId.toString(),
      ),
    );

    const otherAdmins = await User.find({
      _id: { $in: otherAdminIds },
      role: "admin",
    })
      .select("_id name email avatar")
      .lean();

    const adminById = new Map(
      otherAdmins.map((item) => [item._id.toString(), item]),
    );

    return jsonResponse({
      success: true,
      total: conversations.length,
      conversations: conversations.map((conversation) => {
        const otherParticipantId = conversation.participants.find(
          (participantId) => participantId.toString() !== adminId.toString(),
        );

        const otherAdmin = otherParticipantId
          ? adminById.get(otherParticipantId.toString())
          : null;

        return {
          id: conversation._id.toString(),
          participant: otherAdmin
            ? {
                id: otherAdmin._id.toString(),
                name: otherAdmin.name,
                email: otherAdmin.email,
                avatar: otherAdmin.avatar ?? null,
              }
            : null,

          lastMessageSubject: conversation.lastMessageSubject || "No subject",

          lastMessageAt: conversation.lastMessageAt?.toISOString() ?? null,
          lastMessagePreview: conversation.lastMessagePreview,

          unreadCount:
            unreadByConversation.get(conversation._id.toString()) ?? 0,

          createdAt: conversation.createdAt?.toISOString() ?? null,
        };
      }),
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return jsonResponse(
        { success: false, error: error.message },
        error.status,
      );
    }

    console.error("[ADMIN CONVERSATIONS API ERROR]", error);

    return jsonResponse(
      { success: false, error: "Unable to retrieve conversations." },
      500,
    );
  }
}

export async function POST(request: Request) {
  let session: mongoose.ClientSession | null = null;

  try {
    const admin = await requireAdmin();
    await connectToDatabase();

    // 1. Parse the request body.
    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return jsonResponse(
        { success: false, error: "Invalid JSON request body." },
        400,
      );
    }

    const parsed = createAdminMessageSchema.safeParse(body);

    if (!parsed.success) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid private message data.",
          issues: parsed.error.issues,
        },
        400,
      );
    }

    const { recipientId, subject, body: messageBody } = parsed.data;

    if (!isValidObjectId(recipientId)) {
      return jsonResponse(
        { success: false, error: "Invalid recipient ID." },
        400,
      );
    }

    const senderId = new Types.ObjectId(admin._id.toString());
    const recipientObjectId = new Types.ObjectId(recipientId);

    if (senderId.equals(recipientObjectId)) {
      return jsonResponse(
        { success: false, error: "You cannot message yourself." },
        400,
      );
    }

    // 2. Verify the recipient is an actual admin.
    const recipient = await User.findOne({
      _id: recipientObjectId,
      role: "admin",
    })
      .select("_id")
      .lean();

    if (!recipient) {
      return jsonResponse(
        { success: false, error: "Admin recipient not found." },
        404,
      );
    }

    // 3. Generate a deterministic key for this pair of admins.
    const participantIds = [
      senderId.toString(),
      recipientObjectId.toString(),
    ].sort();

    const participantObjectIds = participantIds.map(
      (id) => new Types.ObjectId(id),
    );

    const participantKey = participantIds.join(":");

    // 4. Create/find the conversation and save the message atomically.
    session = await mongoose.startSession();

    const createdMessage = await session.withTransaction<{
      conversationId: string;
      messageId: string;
      subject: string;
      body: string;
      createdAt: string;
    }>(async (activeSession) => {
      const conversation = await AdminConversation.findOneAndUpdate(
        { participantKey },
        {
          $setOnInsert: {
            participants: participantObjectIds,
            participantKey,
          },
        },
        {
          upsert: true,
          new: true,
          setDefaultsOnInsert: true,
          session: activeSession,
        },
      );

      if (!conversation) {
        throw new Error("Unable to create the conversation.");
      }

      const [message] = await AdminConversationMessage.create(
        [
          {
            conversationId: conversation._id,
            senderId,
            subject,
            body: messageBody,
          },
        ],
        { session: activeSession },
      );

      const messageDate = message.createdAt ?? new Date();

      // Mark the sender's messages as read for the sender.
      // The recipient's existing read receipt is left unchanged.
      const senderReceipt = conversation.readReceipts.find(
        (receipt) => receipt.userId.toString() === senderId.toString(),
      );

      if (senderReceipt) {
        senderReceipt.lastReadAt = messageDate;
      } else {
        conversation.readReceipts.push({
          userId: senderId,
          lastReadAt: messageDate,
        });
      }

      conversation.lastMessageAt = messageDate;
      conversation.lastMessagePreview = messageBody.slice(0, 180);
      conversation.lastMessageSubject = subject;

      await conversation.save({
        session: activeSession,
      });

      return {
        conversationId: conversation._id.toString(),
        messageId: message._id.toString(),
        subject: message.subject,
        body: message.body,
        createdAt: messageDate.toISOString(),
      };
    });

    if (!createdMessage) {
      throw new Error("Private message transaction did not complete.");
    }

    return jsonResponse(
      {
        success: true,
        message: "Private message sent successfully.",
        conversation: {
          id: createdMessage.conversationId,
          lastMessageSubject: createdMessage.subject,
        },
        sentMessage: {
          id: createdMessage.messageId,
          subject: createdMessage.subject,
          body: createdMessage.body,
          createdAt: createdMessage.createdAt,
        },
      },
      201,
    );
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return jsonResponse(
        { success: false, error: error.message },
        error.status,
      );
    }

    console.error("[ADMIN PRIVATE MESSAGE API ERROR]", error);

    return jsonResponse(
      { success: false, error: "Unable to send the private message." },
      500,
    );
  } finally {
    if (session) {
      await session.endSession();
    }
  }
}
