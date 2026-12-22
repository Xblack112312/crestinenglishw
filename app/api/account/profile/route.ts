import { NextResponse } from "next/server";

import { AVATARS, type Avatar } from "@/lib/avatar";
import { AuthorizationError, requireAuth } from "@/lib/server";
import User from "@/models/User";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonError(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    {
      status,
      headers: { "Cache-Control": "private, no-store, max-age=0" },
    },
  );
}

export async function PATCH(request: Request) {
  try {
    const body: unknown = await request.json().catch(() => null);
    if (!isRecord(body)) {
      return jsonError("A valid JSON request body is required.", 400);
    }

    // This endpoint intentionally only permits these two profile fields.
    // Email, grade, education system, role, and billing data cannot be changed here.
    const allowedKeys = new Set(["name", "avatar"]);
    if (Object.keys(body).some((key) => !allowedKeys.has(key))) {
      return jsonError("One or more fields cannot be changed here.", 400);
    }

    const hasName = Object.prototype.hasOwnProperty.call(body, "name");
    const hasAvatar = Object.prototype.hasOwnProperty.call(body, "avatar");

    if (!hasName && !hasAvatar) {
      return jsonError("There are no profile changes to save.", 400);
    }

    let nextName: string | undefined;
    if (hasName) {
      if (typeof body.name !== "string") {
        return jsonError("Name must be text.", 400);
      }

      nextName = body.name.trim();
      if (nextName.length < 2 || nextName.length > 32) {
        return jsonError("Name must be between 2 and 32 characters.", 400);
      }

      if (/[\u0000-\u001F\u007F]/.test(nextName)) {
        return jsonError("Name contains unsupported characters.", 400);
      }
    }

    let nextAvatar: Avatar | undefined;
    if (hasAvatar) {
      if (
        typeof body.avatar !== "string" ||
        !(AVATARS as readonly string[]).includes(body.avatar)
      ) {
        return jsonError("Choose one of the available profile avatars.", 400);
      }

      nextAvatar = body.avatar as Avatar;
    }

    const current = await requireAuth();

    // Resolve the account from the authenticated session, never from a
    // client-supplied user ID.
    const user = await User.findById(current._id).exec();
    if (!user) {
      return jsonError("Your account could not be found.", 404);
    }

    if (nextName !== undefined) user.name = nextName;
    if (nextAvatar !== undefined) user.avatar = nextAvatar;

    await user.save();

    return NextResponse.json(
      {
        user: {
          _id: user._id.toString(),
          name: user.name,
          email: user.email,
          avatar: user.avatar,
          grade: user.grade ?? null,
          educationSystem: user.educationSystem ?? null,
          createdAt: user.createdAt?.toISOString() ?? null,
        },
      },
      { headers: { "Cache-Control": "private, no-store, max-age=0" } },
    );
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return jsonError(error.message, error.status);
    }

    console.error("[ACCOUNT_PROFILE_PATCH] Failed to update profile:", error);

    return jsonError("Unable to save your profile right now.", 500);
  }
}
