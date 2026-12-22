import { NextResponse } from "next/server";
import {
  AuthorizationError,
  CourseAccessError,
  requireCourseAccess,
} from "@/lib/server";
import { connectToDatabase } from "@/lib/database";
import { calculateReleaseProgress } from "@/lib/learning/progress";
import { serializeContent } from "@/lib/content";
import Course from "@/models/Course";
import LessonProgress from "@/models/LessonProgress";

type Context = { params: Promise<{ courseId: string }> };
const privateNoStoreHeaders = { "Cache-Control": "private, no-store" };

export async function GET(_request: Request, context: Context) {
  try {
    const { courseId } = await context.params;

    const { user, release } = await requireCourseAccess(courseId);

    await connectToDatabase();

    const [course, progressRows] = await Promise.all([
      Course.findOne({ _id: courseId, status: "published" })
        .select("title slug shortDescription thumbnail")
        .lean(),
      LessonProgress.find({
        userId: user._id,
        courseId,
        courseReleaseId: release._id,
        status: "completed",
      })
        .select("moduleId lessonId status")
        .lean(),
    ]);

    if (!course) {
      return NextResponse.json(
        { error: "Course not found." },
        { status: 404, headers: privateNoStoreHeaders },
      );
    }

    const content = serializeContent(release as never, false, false);
    const progress = calculateReleaseProgress(release.modules, progressRows);

    return NextResponse.json(
      {
        course: {
          id: course._id.toString(),
          title: course.title,
          slug: course.slug,
          shortDescription: course.shortDescription,
          thumbnail: course.thumbnail,
        },
        revision: release.revision,
        modules: content.modules,
        progress: {
          completedLessonKeys: [...progress.completedLessonKeys],
        },
      },
      { headers: privateNoStoreHeaders },
    );
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: privateNoStoreHeaders },
      );
    }

    if (error instanceof CourseAccessError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: privateNoStoreHeaders },
      );
    }

    return NextResponse.json(
      { error: "Unable to load course content." },
      { status: 500, headers: privateNoStoreHeaders },
    );
  }
}
