import { NextResponse } from "next/server";
import { Types } from "mongoose";
import { z } from "zod";

import {
  AuthorizationError,
  CourseAccessError,
  requireCourseAccess,
} from "@/lib/server";
import { connectToDatabase } from "@/lib/database";
import LessonProgress from "@/models/LessonProgress";

type Context = {
  params: Promise<{
    courseId: string;
    moduleId: string;
    lessonId: string;
  }>;
};

const completeSchema = z.object({ action: z.literal("complete") }).strict();
const privateHeaders = { "Cache-Control": "private, no-store" };

export async function POST(request: Request, context: Context) {
  try {
    const { courseId, moduleId, lessonId } = await context.params;

    if (
      !Types.ObjectId.isValid(courseId) ||
      !Types.ObjectId.isValid(moduleId) ||
      !Types.ObjectId.isValid(lessonId)
    ) {
      return NextResponse.json(
        { error: "This lesson could not be found." },
        { status: 404, headers: privateHeaders },
      );
    }

    const parsed = completeSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid lesson progress request." },
        { status: 400, headers: privateHeaders },
      );
    }

    const { user, release } = await requireCourseAccess(courseId);
    const courseModule = release.modules.find(
      (item: { _id: Types.ObjectId }) => item._id.toString() === moduleId,
    );
    const lesson = courseModule?.lessons.find(
      (item: { _id: Types.ObjectId }) => item._id.toString() === lessonId,
    );

    if (!courseModule || !lesson) {
      return NextResponse.json(
        { error: "This lesson could not be found." },
        { status: 404, headers: privateHeaders },
      );
    }

    await connectToDatabase();
    const completedAt = new Date();

    await LessonProgress.findOneAndUpdate(
      {
        userId: user._id,
        courseId: new Types.ObjectId(courseId),
        moduleId: new Types.ObjectId(moduleId),
        lessonId: new Types.ObjectId(lessonId),
      },
      {
        $set: {
          status: parsed.data.action === "complete" ? "completed" : "in_progress",
          courseReleaseId: release._id,
          lastAccessedAt: completedAt,
          completedAt,
        },
        $setOnInsert: { startedAt: completedAt },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true },
    );

    return NextResponse.json(
      {
        success: true,
        completed: true,
        completedAt: completedAt.toISOString(),
      },
      { headers: privateHeaders },
    );
  } catch (error) {
    if (error instanceof AuthorizationError || error instanceof CourseAccessError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: privateHeaders },
      );
    }

    console.error("Lesson progress update failed:", error);
    return NextResponse.json(
      { error: "Unable to save lesson progress." },
      { status: 500, headers: privateHeaders },
    );
  }
}
