import { Types } from "mongoose";
import { NextResponse } from "next/server";
import {
  AuthorizationError,
  requireAdmin,
} from "@/lib/server";
import { connectToDatabase } from "@/lib/database";
import { adminRecipientsQuerySchema } from "@/lib/validation/messages";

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
    const admin = await requireAdmin();
    await connectToDatabase();

    let body: unknown;

    try {
      body = await request.json();
    } catch {
      return jsonResponse(
        { success: false, error: "Invalid JSON request body." },
        400,
      );
    }

    const parsed = adminRecipientsQuerySchema.safeParse(body);

    if (!parsed.success) {
      return jsonResponse(
        {
          success: false,
          error: "Invalid admin search parameters.",
          issues: parsed.error.issues,
        },
        400,
      );
    }

    const { search, cursor, limit } = parsed.data;

    const filter: {
      role: "admin";
      _id: { $ne: Types.ObjectId; $gt?: Types.ObjectId };
      $or?: Array<Record<string, unknown>>;
    } = {
      role: "admin",
      _id: {
        $ne: new Types.ObjectId(admin._id.toString()),
      },
    };

    if (cursor) {
      filter._id.$gt = new Types.ObjectId(cursor);
    }

    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");

      filter.$or = [
        { name: { $regex: regex } },
        { email: { $regex: regex } },
      ];
    }

    const admins = await User.find(filter)
      .select("_id name email avatar")
      .sort({ _id: 1 })
      .limit(limit + 1)
      .lean();

    const hasMore = admins.length > limit;
    const page = admins.slice(0, limit);

    return jsonResponse({
      success: true,
      admins: page.map((item) => ({
        id: item._id.toString(),
        name: item.name,
        email: item.email,
        avatar: item.avatar ?? null,
      })),
      pagination: {
        limit,
        hasMore,
        nextCursor:
          hasMore && page.length > 0
            ? page[page.length - 1]._id.toString()
            : null,
      },
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return jsonResponse(
        { success: false, error: error.message },
        error.status,
      );
    }

    console.error("[ADMIN MESSAGE RECIPIENTS API ERROR]", error);

    return jsonResponse(
      { success: false, error: "Unable to retrieve administrators." },
      500,
    );
  }
}
