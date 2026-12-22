
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { Types } from "mongoose";

import { authOptions } from "@/lib/auth";
import { connectToDatabase } from "@/lib/database";
import {
  AuthorizationError,
  CourseAccessError,
  requireCourseAccess,
} from "@/lib/server";

import QuizSession from "@/models/QuizSession";
import { findQuizInRelease, getId, isRecord } from "@/lib/quiz-content";

type Context = {
  params: Promise<{
    courseId: string;
    moduleId: string;
    lessonId: string;
  }>;
};

const privateHeaders = {
  "Cache-Control": "private, no-store",
};

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: privateHeaders,
  });
}

async function getUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions);

  const user = session?.user as
    | { id?: string; _id?: string }
    | undefined;

  const id = user?.id ?? user?._id;

  return id && Types.ObjectId.isValid(id) ? id : null;
}

function serializeSession(doc: unknown, now = new Date()) {
  if (!isRecord(doc)) return null;

  const startedAt =
    doc.startedAt instanceof Date
      ? doc.startedAt
      : new Date(String(doc.startedAt));

  const expiresAt =
    doc.expiresAt instanceof Date
      ? doc.expiresAt
      : doc.expiresAt
        ? new Date(String(doc.expiresAt))
        : null;

  return {
    id: getId(doc._id),
    startedAt: startedAt.toISOString(),
    expiresAt: expiresAt?.toISOString() ?? null,
    timeLimitMinutes:
      typeof doc.timeLimitMinutes === "number"
        ? doc.timeLimitMinutes
        : null,
    contentRevision: doc.contentRevision,
    status: doc.status,
    remainingMs: expiresAt
      ? Math.max(0, expiresAt.getTime() - now.getTime())
      : null,
    serverNow: now.toISOString(),
  };
}

export async function GET(
  _request: Request,
  context: Context,
) {
  try {
    const {
      courseId,
      moduleId,
      lessonId,
    } = await context.params;

    if (
      !Types.ObjectId.isValid(courseId) ||
      !Types.ObjectId.isValid(moduleId) ||
      !Types.ObjectId.isValid(lessonId)
    ) {
      return json(
        { message: "Invalid course, module, or lesson identifier." },
        400,
      );
    }

    const userId = await getUserId();

    if (!userId) {
      return json(
        { message: "Please sign in." },
        401,
      );
    }

    // Use the same access-check ordering as your course-content API.
    await requireCourseAccess(courseId);

    await connectToDatabase();

    const now = new Date();

    const quizSession = await QuizSession.findOne({
      userId,
      courseId,
      moduleId,
      lessonId,
      status: { $in: ["active", "expired"] },
      attemptId: null,
    }).sort({ createdAt: -1 });

    if (
      quizSession &&
      quizSession.status === "active" &&
      quizSession.expiresAt &&
      now >= quizSession.expiresAt
    ) {
      quizSession.status = "expired";
      await quizSession.save();
    }

    return json({
      session: quizSession
        ? serializeSession(quizSession, now)
        : null,
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return json(
        { message: error.message },
        error.status,
      );
    }

    if (error instanceof CourseAccessError) {
      console.error(
        "[Quiz Sessions] Course access rejected:",
        error.message,
        error.status,
      );

      return json(
        { message: error.message },
        error.status,
      );
    }

    console.error("[Quiz Sessions GET]", error);

    return json(
      { message: "Unable to retrieve your quiz session." },
      500,
    );
  }
}

export async function POST(
  request: Request,
  context: Context,
) {
  try {
    const { courseId, moduleId, lessonId } =
      await context.params;

    if (
      !Types.ObjectId.isValid(courseId) ||
      !Types.ObjectId.isValid(moduleId) ||
      !Types.ObjectId.isValid(lessonId)
    ) {
      return json({ message: "Invalid identifiers." }, 400);
    }

    const userId = await getUserId();

    if (!userId) {
      return json({ message: "Please sign in." }, 401);
    }

    const body: unknown = await request.json().catch(() => null);

    if (!isRecord(body)) {
      return json({ message: "Invalid request." }, 400);
    }

    const action = body.action ?? "start";
    const requestId = body.requestId;
    const previousSessionId = body.previousSessionId;

    if (
      (action !== "start" && action !== "retake") ||
      typeof requestId !== "string" ||
      requestId.length < 16 ||
      requestId.length > 100
    ) {
      return json(
        { message: "Invalid session request." },
        400,
      );
    }

    if (
      action === "retake" &&
      (
        typeof previousSessionId !== "string" ||
        !Types.ObjectId.isValid(previousSessionId)
      )
    ) {
      return json(
        { message: "A valid previous session is required." },
        400,
      );
    }

    await connectToDatabase();

    const { release } = await requireCourseAccess(courseId);

    const releaseData = release as unknown as Record<string, unknown>;

    if (
      typeof body.contentRevision !== "number" ||
      body.contentRevision !== release.revision
    ) {
      return json(
        {
          message:
            "The course content has changed. Reload the course before starting this quiz.",
        },
        409,
      );
    }

    const quiz = findQuizInRelease(
      release,
      moduleId,
      lessonId,
    );

    if (!quiz || quiz.questions.length === 0) {
      return json(
        { message: "This quiz is unavailable." },
        404,
      );
    }

    // Validate the answer key before starting the clock.
    for (const question of quiz.questions) {
      if (!Array.isArray(question.options)) {
        return json(
          { message: "This quiz is incorrectly configured." },
          500,
        );
      }

      const options = question.options.filter(isRecord);
      const correctOptionId = getId(question.correctOptionId);

      if (
        options.length !== question.options.length ||
        options.length < 2 ||
        !correctOptionId ||
        !options.some(
          (option) => getId(option._id) === correctOptionId,
        )
      ) {
        return json(
          { message: "This quiz has an invalid answer key." },
          500,
        );
      }
    }

    // Makes retries of the same start request idempotent.
    const existingRequest = await QuizSession.findOne({
      userId,
      requestId,
    });

    if (existingRequest) {
      if (
        getId(existingRequest.courseId) !== courseId ||
        getId(existingRequest.moduleId) !== moduleId ||
        getId(existingRequest.lessonId) !== lessonId
      ) {
        return json(
          { message: "This request ID is already in use." },
          409,
        );
      }

      return json({
        session: serializeSession(existingRequest),
      });
    }

    // Resume an unfinished session instead of resetting its timer.
    let pendingSession = await QuizSession.findOne({
      userId,
      courseId,
      moduleId,
      lessonId,
      status: { $in: ["active", "expired"] },
      attemptId: null,
    }).sort({ createdAt: -1 });

    const now = new Date();

    if (pendingSession) {
      if (
        pendingSession.status === "active" &&
        pendingSession.expiresAt &&
        now >= pendingSession.expiresAt
      ) {
        pendingSession.status = "expired";
        await pendingSession.save();
      }

      return json({
        session: serializeSession(pendingSession, now),
      });
    }

    // A retake must follow a completed attempt.
    if (action === "retake") {
      const previous = await QuizSession.findOne({
        _id: previousSessionId,
        userId,
        courseId,
        moduleId,
        lessonId,
        status: "submitted",
      });

      if (!previous) {
        return json(
          {
            message:
              "You must complete or submit your previous attempt before retaking this quiz.",
          },
          409,
        );
      }
    }

    const timeLimitMinutes =
      typeof quiz.content.timeLimitMinutes === "number" &&
      quiz.content.timeLimitMinutes > 0
        ? quiz.content.timeLimitMinutes
        : null;

    const expiresAt = timeLimitMinutes
      ? new Date(
          now.getTime() + timeLimitMinutes * 60_000,
        )
      : null;

    try {
      const created = await QuizSession.create({
        userId: new Types.ObjectId(userId),
        courseId: new Types.ObjectId(courseId),
        courseReleaseId: releaseData._id,
        moduleId: new Types.ObjectId(moduleId),
        lessonId: new Types.ObjectId(lessonId),
        contentRevision: release.revision,
        requestId,
        timeLimitMinutes,
        startedAt: now,
        expiresAt,
        status: "active",
      });

      return json({
        session: serializeSession(created, now),
      }, 201);
    } catch (error) {
      // Concurrent requests can race. The unique indexes decide the winner.
      if (
        isRecord(error) &&
        error.code === 11000
      ) {
        const existing = await QuizSession.findOne({
          userId,
          requestId,
        });

        if (existing) {
          return json({
            session: serializeSession(existing),
          });
        }

        pendingSession = await QuizSession.findOne({
          userId,
          courseId,
          moduleId,
          lessonId,
          status: { $in: ["active", "expired"] },
          attemptId: null,
        }).sort({ createdAt: -1 });

        if (pendingSession) {
          return json({
            session: serializeSession(pendingSession),
          });
        }
      }

      throw error;
    }
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return json(
        { message: error.message },
        error.status,
      );
    }

    if (error instanceof CourseAccessError) {
      return json(
        { message: error.message },
        error.status,
      );
    }

    console.error("Quiz session creation error:", error);

    return json(
      { message: "Unable to start your quiz." },
      500,
    );
  }
}
