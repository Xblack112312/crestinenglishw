
import { Schema, model, models } from "mongoose";

const quizSessionSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    courseId: {
      type: Schema.Types.ObjectId,
      ref: "Course",
      required: true,
    },

    courseReleaseId: {
      type: Schema.Types.ObjectId,
      ref: "CourseRelease",
      required: true,
    },

    moduleId: {
      type: Schema.Types.ObjectId,
      required: true,
    },

    lessonId: {
      type: Schema.Types.ObjectId,
      required: true,
    },

    contentRevision: {
      type: Number,
      required: true,
      min: 0,
    },

    // Idempotency key for starting or resuming a session.
    requestId: {
      type: String,
      required: true,
      maxlength: 100,
    },

    timeLimitMinutes: {
      type: Number,
      min: 1,
      max: 600,
      default: null,
    },

    startedAt: {
      type: Date,
      required: true,
    },

    expiresAt: {
      type: Date,
      default: null,
    },

    status: {
      type: String,
      enum: ["active", "expired", "submitted"],
      default: "active",
      required: true,
    },

    attemptId: {
      type: Schema.Types.ObjectId,
      ref: "QuizAttempt",
      default: null,
    },

    timedOut: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
    strict: "throw",
  },
);

// A start request can create only one session per student.
quizSessionSchema.index(
  { userId: 1, requestId: 1 },
  { unique: true, name: "unique_quiz_start_request" },
);

// A student can have only one active session per quiz.
quizSessionSchema.index(
  {
    userId: 1,
    courseId: 1,
    moduleId: 1,
    lessonId: 1,
  },
  {
    unique: true,
    partialFilterExpression: {
      status: "active",
    },
    name: "one_active_quiz_session",
  },
);

// Efficiently locate sessions that have not yet produced an attempt.
quizSessionSchema.index({
  userId: 1,
  courseId: 1,
  moduleId: 1,
  lessonId: 1,
  status: 1,
});

const QuizSession =
  models.QuizSession ||
  model("QuizSession", quizSessionSchema);

export default QuizSession;
