import { connectToDatabase } from "@/lib/database";
import { requireAdmin } from "@/lib/server";
import User from "@/models/User";
import mongoose from "mongoose";
import { NextResponse } from "next/server";
import z from "zod";

const updateRoleSchema = z
  .object({
    role: z.enum(["admin", "student"]),
  })
  .strict();

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ userId: string }> },
) {
  try {
    await requireAdmin();
    await connectToDatabase();

    const { userId } = await params;

    if (!mongoose.isValidObjectId(userId)) {
      return NextResponse.json(
        { success: false, message: "Invaild user ID" },
        { status: 400 },
      );
    }

    const body = await request?.json().catch(() => null);
    const vaildation = updateRoleSchema.safeParse(body);

    if (!vaildation.success) {
      return NextResponse.json(
        {
          success: false,
          message: "Invaild request, Role must be student or admin.",
        },
        {
          status: 400,
        },
      );
    }

    const { role } = vaildation.data;

    const targetUser = await User.findById(userId)
      .select("_id name email role")
      .lean();

    if (!targetUser) {
      return NextResponse.json(
        { success: false, message: "User Not Found" },
        { status: 404 },
      );
    }

    if (targetUser?.role === role) {
      return NextResponse.json(
        {
          success: false,
          message: "User Already has this role",
          user: targetUser,
        },
        { status: 200 },
      );
    }

    if (targetUser.role === "admin" && role === "student") {
      const adminCount = await User.countDocuments({
        role: "admin",
      });

      if (adminCount <= 1) {
        return NextResponse.json(
          {
            success: false,
            message: "You cannot demote the last adminstrato.",
          },
          { status: 409 },
        );
      }
    }

    // update user role:
    const updateUser = await User.findByIdAndUpdate(
      userId,
      {
        $set: { role },
      },
      {
        new: true,
        runValidators: true,
      },
    )
      .select("_id name email role")
      .lean();

    if (!updateUser) {
      return NextResponse.json(
        { success: false, message: "User not found or no longer available." },
        { status: 404 },
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: `User Role successfully changed to ${role}`,
        user: updateUser,
      },
      { status: 200 },
    );
  } catch (error) {
    console.log("Internal Server Error.", error);
    return NextResponse.json(
      { success: false, message: "Internal Server Error." },
      { status: 500 },
    );
  }
}
