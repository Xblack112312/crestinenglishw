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

import CourseRelease from "@/models/CourseRelease";
import QuizAttempt from "@/models/QuizAttempt";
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

async function getUserId() {
  const session = await getServerSession(authOptions);

  const user = session?.user as { id?: string; _id?: string } | undefined;

  const id = user?.id ?? user?._id;

  return id && Types.ObjectId.isValid(id) ? id : null;
}

function buildAttemptResponse(
  attempt: unknown,
  questions: Record<string, unknown>[],
) {
  if (!isRecord(attempt)) {
    throw new Error("Invalid saved quiz attempt.");
  }

  const questionMap = new Map(
    questions.map((question) => [getId(question._id), question]),
  );

  const savedAnswers = Array.isArray(attempt.answers)
    ? attempt.answers.filter(isRecord)
    : [];

  return {
    attempt: {
      id: getId(attempt._id),
      scorePercent: attempt.scorePercent,
      passingScore: attempt.passingScore,
      passed: attempt.passed,
      timedOut: attempt.timedOut === true,
      submittedAt: attempt.submittedAt,
      durationSeconds: attempt.durationSeconds,
      answers: savedAnswers.map((answer) => {
        const question = questionMap.get(getId(answer.questionId));

        return {
          questionId: getId(answer.questionId),
          selectedOptionId: answer.selectedOptionId
            ? getId(answer.selectedOptionId)
            : null,
          correctOptionId: question ? getId(question.correctOptionId) : "",
          isCorrect: answer.isCorrect === true,
        };
      }),
    },
  };
}

async function getAttemptContext(
  userId: string,
  courseId: string,
  moduleId: string,
  lessonId: string,
  sessionId: string,
) {
  const quizSession = await QuizSession.findOne({
    _id: sessionId,
    userId,
    courseId,
    moduleId,
    lessonId,
  });

  if (!quizSession) {
    return null;
  }

  // Always grade against the exact immutable release used at session start.
  const release = await CourseRelease.findOne({
    _id: quizSession.courseReleaseId,
    courseId,
  }).lean();

  if (!release) {
    return null;
  }

  const quiz = findQuizInRelease(release, moduleId, lessonId);

  if (!quiz || quiz.questions.length === 0) {
    return null;
  }

  return {
    quizSession,
    release,
    quiz,
  };
}

export async function GET(_request: Request, context: Context) {
  try {
    const { courseId, moduleId, lessonId } = await context.params;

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

    await connectToDatabase();
    await requireCourseAccess(courseId);

    const attempts = await QuizAttempt.find({
      userId,
      courseId,
      moduleId,
      lessonId,
    })
      .select(
        "scorePercent passingScore passed submittedAt durationSeconds timedOut answers contentRevision",
      )
      .sort({ submittedAt: -1 })
      .limit(30)
      .lean();

    return json({
      attempts: attempts.map((attempt) => ({
        id: getId(attempt._id),
        scorePercent: attempt.scorePercent,
        passingScore: attempt.passingScore,
        passed: attempt.passed,
        timedOut: attempt.timedOut === true,
        submittedAt: attempt.submittedAt,
        durationSeconds: attempt.durationSeconds,
        contentRevision: attempt.contentRevision,
        correctCount: Array.isArray(attempt.answers)
          ? attempt.answers.filter(
              (answer: { isCorrect: boolean }) => answer.isCorrect,
            ).length
          : 0,
        totalQuestions: Array.isArray(attempt.answers)
          ? attempt.answers.length
          : 0,
      })),
    });
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return json({ message: error.message }, error.status);
    }

    if (error instanceof CourseAccessError) {
      return json({ message: error.message }, error.status);
    }

    console.error("Quiz history error:", error);

    return json({ message: "Unable to retrieve quiz history." }, 500);
  }
}

export async function POST(request: Request, context: Context) {
  try {
    const { courseId, moduleId, lessonId } = await context.params;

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

    await connectToDatabase();
    await requireCourseAccess(courseId);

    const body: unknown = await request.json().catch(() => null);

    if (
      !isRecord(body) ||
      typeof body.sessionId !== "string" ||
      !Types.ObjectId.isValid(body.sessionId)
    ) {
      return json({ message: "A valid quiz session is required." }, 400);
    }

    const contextData = await getAttemptContext(
      userId,
      courseId,
      moduleId,
      lessonId,
      body.sessionId,
    );

    if (!contextData) {
      return json(
        { message: "Quiz session or published quiz not found." },
        404,
      );
    }

    const { quizSession, quiz } = contextData;

    // Idempotency: return the already-saved result before processing
    // the request body. A retry cannot overwrite the original answers.
    const existingAttempt = await QuizAttempt.findOne({
      quizSessionId: quizSession._id,
      userId,
    });

    if (existingAttempt) {
      await QuizSession.updateOne(
        { _id: quizSession._id, userId },
        {
          $set: {
            status: "submitted",
            attemptId: existingAttempt._id,
            timedOut: existingAttempt.timedOut === true,
          },
        },
      );

      return json(buildAttemptResponse(existingAttempt, quiz.questions));
    }

    if (quizSession.status === "submitted") {
      return json({ message: "The saved attempt could not be found." }, 409);
    }

    const now = new Date();

    const timeExpired =
      quizSession.status === "expired" ||
      (quizSession.expiresAt !== null &&
        quizSession.expiresAt !== undefined &&
        now >= quizSession.expiresAt);

    const timedOut = Boolean(timeExpired);

    if (
      !timedOut &&
      (!Array.isArray(body.answers) ||
        body.answers.length !== quiz.questions.length)
    ) {
      return json({ message: "Submit one answer for every question." }, 400);
    }

    const submittedByQuestion = new Map<string, string>();

    if (!timedOut) {
      for (const answer of body.answers as unknown[]) {
        if (
          !isRecord(answer) ||
          typeof answer.questionId !== "string" ||
          typeof answer.selectedOptionId !== "string" ||
          !answer.questionId ||
          !answer.selectedOptionId
        ) {
          return json(
            { message: "Every question must have a selected answer." },
            400,
          );
        }

        if (submittedByQuestion.has(answer.questionId)) {
          return json(
            { message: "A question was submitted more than once." },
            400,
          );
        }

        submittedByQuestion.set(answer.questionId, answer.selectedOptionId);
      }
    }

    const questionIds = quiz.questions.map((question) => getId(question._id));

    if (
      new Set(questionIds).size !== questionIds.length ||
      questionIds.some((id) => !id)
    ) {
      return json(
        { message: "The published quiz has invalid question IDs." },
        500,
      );
    }

    if (
      !timedOut &&
      (submittedByQuestion.size !== questionIds.length ||
        questionIds.some((id) => !submittedByQuestion.has(id)))
    ) {
      return json(
        { message: "The submitted questions do not match this quiz." },
        400,
      );
    }

    const gradedAnswers: {
      questionId: string;
      selectedOptionId: string | null;
      correctOptionId: string;
      isCorrect: boolean;
    }[] = [];

    for (const question of quiz.questions) {
      const questionId = getId(question._id);

      const rawOptions = Array.isArray(question.options)
        ? question.options
        : [];

      const options = rawOptions.filter(isRecord);

      const correctOptionId = getId(question.correctOptionId);

      if (
        options.length < 2 ||
        options.length !== rawOptions.length ||
        !correctOptionId ||
        !options.some((option) => getId(option._id) === correctOptionId)
      ) {
        return json({ message: "This quiz has an invalid answer key." }, 500);
      }

      // After the deadline, ignore all client-provided selections.
      const selectedOptionId = timedOut
        ? null
        : (submittedByQuestion.get(questionId) ?? null);

      if (
        selectedOptionId &&
        !options.some((option) => getId(option._id) === selectedOptionId)
      ) {
        return json(
          { message: "An option does not belong to its question." },
          400,
        );
      }

      gradedAnswers.push({
        questionId,
        selectedOptionId,
        correctOptionId,
        isCorrect: selectedOptionId === correctOptionId,
      });
    }

    const correctCount = gradedAnswers.filter(
      (answer) => answer.isCorrect,
    ).length;

    const scorePercent = Number(
      ((correctCount / quiz.questions.length) * 100).toFixed(2),
    );

    const passingScore =
      typeof quiz.content.passingScore === "number"
        ? quiz.content.passingScore
        : 60;

    const durationSeconds = Math.max(
      0,
      Math.floor(
        (now.getTime() - new Date(quizSession.startedAt).getTime()) / 1000,
      ),
    );

    let attempt;

    try {
      attempt = await QuizAttempt.create({
        quizSessionId: quizSession._id,
        userId: new Types.ObjectId(userId),
        courseId: new Types.ObjectId(courseId),
        courseReleaseId: quizSession.courseReleaseId,
        moduleId: new Types.ObjectId(moduleId),
        lessonId: new Types.ObjectId(lessonId),
        contentRevision: quizSession.contentRevision,

        answers: gradedAnswers.map((answer) => ({
          questionId: new Types.ObjectId(answer.questionId),
          selectedOptionId: answer.selectedOptionId
            ? new Types.ObjectId(answer.selectedOptionId)
            : null,
          isCorrect: answer.isCorrect,
        })),

        scorePercent,
        passingScore,
        passed: scorePercent >= passingScore,
        timedOut,
        startedAt: quizSession.startedAt,
        submittedAt: now,
        durationSeconds,
      });
    } catch (error) {
      // If another identical submission won the race,
      // retrieve its result instead of creating another.
      if (isRecord(error) && error.code === 11000) {
        attempt = await QuizAttempt.findOne({
          quizSessionId: quizSession._id,
          userId,
        });
      }

      if (!attempt) {
        throw error;
      }
    }

    await QuizSession.updateOne(
      {
        _id: quizSession._id,
        userId,
      },
      {
        $set: {
          status: "submitted",
          attemptId: attempt._id,
          timedOut,
        },
      },
    );

    return json(buildAttemptResponse(attempt, quiz.questions), 201);
  } catch (error) {
    if (error instanceof AuthorizationError) {
      return json({ message: error.message }, error.status);
    }

    if (error instanceof CourseAccessError) {
      return json({ message: error.message }, error.status);
    }

    console.error("Quiz submission error:", error);

    return json({ message: "Unable to submit your quiz." }, 500);
  }
}
