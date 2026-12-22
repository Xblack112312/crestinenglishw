import { connectToDatabase } from "@/lib/database";
import { requireAdmin } from "@/lib/server";
import User from "@/models/User";
import { connection, NextResponse } from "next/server";

export async function GET() {
  await connection();

  try {
    await requireAdmin();
    await connectToDatabase();

    const users = await User.find({})
      .select(
        "_id name email role grade educationSystem provider onboardingComplete createdAt",
      )
      .sort({ createdAt: -1 })
      .lean();

    return NextResponse.json(
      { success: true, users },
      { status: 201 },
    );
  } catch (error) {
    console.log(`Internal Server Error ${error}`);
    return NextResponse.json(
      { success: false, message: "Internal Server Error." },
      { status: 500 },
    );
  }
}
