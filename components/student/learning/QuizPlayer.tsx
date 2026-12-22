"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  AlertCircle,
  CheckCircle2,
  Circle,
  Clock3,
  History,
  RotateCcw,
  Send,
  XCircle,
} from "lucide-react";

export interface QuizOption {
  _id: string;
  text: string;
}

export interface QuizQuestion {
  _id: string;
  prompt: string;
  options: QuizOption[];
}

interface QuizPlayerProps {
  courseId: string;
  moduleId: string;
  lessonId: string;
  contentRevision: number;
  title: string;
  instructions: string;
  questions: QuizQuestion[];
  passingScore: number;
  timeLimitMinutes: number | null;
  onCompleted?: () => void;
}

interface QuizSessionInfo {
  id: string;
  startedAt: string;
  expiresAt: string | null;
  timeLimitMinutes: number | null;
  contentRevision: number;
  status: "active" | "expired";
  remainingMs: number | null;
}

interface SubmittedAnswer {
  questionId: string;
  selectedOptionId: string | null;
  correctOptionId: string;
  isCorrect: boolean;
}

interface QuizResult {
  attemptId?: string;
  scorePercent: number;
  passingScore: number;
  passed: boolean;
  timedOut: boolean;
  durationSeconds: number | null;
  submittedAt: string | null;
  answers: SubmittedAnswer[];
}

interface QuizHistoryItem {
  id: string;
  scorePercent: number;
  passingScore: number;
  passed: boolean;
  timedOut: boolean;
  submittedAt: string;
  durationSeconds: number | null;
  correctCount: number;
  totalQuestions: number;
  contentRevision: number;
}

type ViewState =
  | "loading"
  | "idle"
  | "starting"
  | "answering"
  | "submitting"
  | "results"
  | "blocked";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseSession(value: unknown): QuizSessionInfo | null {
  if (!isRecord(value) || !isRecord(value.session)) {
    return null;
  }

  const session = value.session;

  if (
    typeof session.id !== "string" ||
    typeof session.startedAt !== "string" ||
    typeof session.contentRevision !== "number" ||
    (session.status !== "active" && session.status !== "expired") ||
    !(
      typeof session.remainingMs === "number" || session.remainingMs === null
    ) ||
    !(typeof session.expiresAt === "string" || session.expiresAt === null) ||
    !(
      typeof session.timeLimitMinutes === "number" ||
      session.timeLimitMinutes === null
    )
  ) {
    return null;
  }

  return {
    id: session.id,
    startedAt: session.startedAt,
    expiresAt: session.expiresAt,
    timeLimitMinutes: session.timeLimitMinutes,
    contentRevision: session.contentRevision,
    status: session.status,
    remainingMs: session.remainingMs,
  };
}

function parseQuizResult(value: unknown): QuizResult | null {
  if (!isRecord(value) || !isRecord(value.attempt)) {
    return null;
  }

  const attempt = value.attempt;

  if (
    typeof attempt.scorePercent !== "number" ||
    !Number.isFinite(attempt.scorePercent) ||
    typeof attempt.passingScore !== "number" ||
    !Number.isFinite(attempt.passingScore) ||
    typeof attempt.passed !== "boolean" ||
    !Array.isArray(attempt.answers)
  ) {
    return null;
  }

  const answers: SubmittedAnswer[] = [];

  for (const answer of attempt.answers) {
    if (
      !isRecord(answer) ||
      typeof answer.questionId !== "string" ||
      typeof answer.correctOptionId !== "string" ||
      typeof answer.isCorrect !== "boolean" ||
      !(
        typeof answer.selectedOptionId === "string" ||
        answer.selectedOptionId === null
      )
    ) {
      return null;
    }

    answers.push({
      questionId: answer.questionId,
      selectedOptionId: answer.selectedOptionId,
      correctOptionId: answer.correctOptionId,
      isCorrect: answer.isCorrect,
    });
  }

  return {
    attemptId: typeof attempt.id === "string" ? attempt.id : undefined,
    scorePercent: attempt.scorePercent,
    passingScore: attempt.passingScore,
    passed: attempt.passed,
    timedOut: attempt.timedOut === true,
    durationSeconds:
      typeof attempt.durationSeconds === "number"
        ? attempt.durationSeconds
        : null,
    submittedAt:
      typeof attempt.submittedAt === "string" ? attempt.submittedAt : null,
    answers,
  };
}

function parseHistory(value: unknown): QuizHistoryItem[] {
  if (!isRecord(value) || !Array.isArray(value.attempts)) {
    return [];
  }

  return value.attempts.filter(
    (item): item is QuizHistoryItem =>
      isRecord(item) &&
      typeof item.id === "string" &&
      typeof item.scorePercent === "number" &&
      typeof item.passingScore === "number" &&
      typeof item.passed === "boolean" &&
      typeof item.submittedAt === "string" &&
      typeof item.correctCount === "number" &&
      typeof item.totalQuestions === "number" &&
      typeof item.contentRevision === "number",
  );
}

function formatTime(totalSeconds: number) {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return hours > 0
    ? `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
    : `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatDuration(seconds: number | null) {
  if (seconds === null) return "Unknown";

  if (seconds < 60) return `${seconds}s`;

  const minutes = Math.floor(seconds / 60);
  const remaining = seconds % 60;

  return remaining ? `${minutes}m ${remaining}s` : `${minutes}m`;
}

export default function QuizPlayer({
  courseId,
  moduleId,
  lessonId,
  contentRevision,
  title,
  instructions,
  questions,
  passingScore,
  timeLimitMinutes,
  onCompleted,
}: QuizPlayerProps) {
  const sessionUrl =
    `/api/courses/${encodeURIComponent(courseId)}` +
    `/modules/${encodeURIComponent(moduleId)}` +
    `/lessons/${encodeURIComponent(lessonId)}/quiz-sessions`;

  const attemptsUrl =
    `/api/courses/${encodeURIComponent(courseId)}` +
    `/modules/${encodeURIComponent(moduleId)}` +
    `/lessons/${encodeURIComponent(lessonId)}/quiz-attempts`;

  const draftKeyPrefix = `crest:quiz:${courseId}:${moduleId}:${lessonId}:`;

  const [view, setView] = useState<ViewState>("loading");

  const [session, setSession] = useState<QuizSessionInfo | null>(null);

  const [selectedAnswers, setSelectedAnswers] = useState<
    Record<string, string>
  >({});

  const [result, setResult] = useState<QuizResult | null>(null);

  const [history, setHistory] = useState<QuizHistoryItem[]>([]);

  const [remainingMs, setRemainingMs] = useState<number | null>(null);

  const [error, setError] = useState<string | null>(null);

  const requestIdRef = useRef<string | null>(null);

  const deadlineRef = useRef<number | null>(null);

  const submitLockRef = useRef(false);

  const autoSubmitAttemptedRef = useRef(false);

  const submitRef = useRef<(automatic: boolean) => Promise<void>>(
    async () => {},
  );

  const answeredCount = Object.keys(selectedAnswers).length;

  const unansweredCount = Math.max(0, questions.length - answeredCount);

  const progress = useMemo(() => {
    if (!questions.length) return 0;

    return Math.round((answeredCount / questions.length) * 100);
  }, [answeredCount, questions.length]);

  const correctCount = result
    ? result.answers.filter((answer) => answer.isCorrect).length
    : 0;

  const refreshHistory = useCallback(async () => {
    const response = await fetch(attemptsUrl, {
      credentials: "same-origin",
      cache: "no-store",
      headers: { Accept: "application/json" },
    });

    if (!response.ok) return;

    const body: unknown = await response.json();

    setHistory(parseHistory(body));
  }, [attemptsUrl]);

  /* ------------------------------------------------------------------------ */
  /* RESTORE SESSION AND LOAD HISTORY                                         */
  /* ------------------------------------------------------------------------ */

  useEffect(() => {
    const controller = new AbortController();

    async function initialize() {
      try {
        const [sessionResponse, historyResponse] = await Promise.all([
          fetch(sessionUrl, {
            credentials: "same-origin",
            cache: "no-store",
            headers: { Accept: "application/json" },
            signal: controller.signal,
          }),

          fetch(attemptsUrl, {
            credentials: "same-origin",
            cache: "no-store",
            headers: { Accept: "application/json" },
            signal: controller.signal,
          }),
        ]);

        if (controller.signal.aborted) return;

        if (!sessionResponse.ok) {
          const errorBody: unknown = await sessionResponse
            .json()
            .catch(() => null);

          console.error("[Quiz Session API]", {
            status: sessionResponse.status,
            response: errorBody,
          });

          const message =
            isRecord(errorBody) && typeof errorBody.message === "string"
              ? errorBody.message
              : `Unable to restore quiz session (${sessionResponse.status}).`;

          throw new Error(message);
        }

        if (historyResponse.ok) {
          const historyBody: unknown = await historyResponse.json();

          setHistory(parseHistory(historyBody));
        }

        const sessionBody: unknown = await sessionResponse.json();

        const restoredSession = parseSession(sessionBody);

        if (!restoredSession) {
          setSession(null);
          setView("idle");
          return;
        }

        // Never display a different revision's questions
        // for an already-started quiz.
        if (restoredSession.contentRevision !== contentRevision) {
          setView("blocked");
          setError(
            "This quiz belongs to an older course revision. Reload the course to continue.",
          );
          return;
        }

        setSession(restoredSession);

        const storedDraft = sessionStorage.getItem(
          `${draftKeyPrefix}${restoredSession.id}`,
        );

        if (storedDraft) {
          try {
            const parsed: unknown = JSON.parse(storedDraft);

            if (isRecord(parsed)) {
              const restoredAnswers: Record<string, string> = {};

              for (const question of questions) {
                const selected = parsed[question._id];

                if (
                  typeof selected === "string" &&
                  question.options.some((option) => option._id === selected)
                ) {
                  restoredAnswers[question._id] = selected;
                }
              }

              setSelectedAnswers(restoredAnswers);
            }
          } catch {
            sessionStorage.removeItem(`${draftKeyPrefix}${restoredSession.id}`);
          }
        }

        if (restoredSession.remainingMs !== null) {
          deadlineRef.current = performance.now() + restoredSession.remainingMs;

          setRemainingMs(restoredSession.remainingMs);
        }

        setView("answering");
      } catch (err) {
        if (controller.signal.aborted) return;

        setError(
          err instanceof Error ? err.message : "Unable to load your quiz.",
        );

        setView("idle");
      }
    }

    void initialize();

    return () => controller.abort();
  }, [sessionUrl, attemptsUrl, contentRevision, draftKeyPrefix, questions]);

  /* ------------------------------------------------------------------------ */
  /* SAVE ANSWER DRAFTS                                                       */
  /* ------------------------------------------------------------------------ */

  useEffect(() => {
    if (!session || view !== "answering") return;

    try {
      sessionStorage.setItem(
        `${draftKeyPrefix}${session.id}`,
        JSON.stringify(selectedAnswers),
      );
    } catch {
      // The quiz remains functional if session storage is unavailable.
    }
  }, [selectedAnswers, session, draftKeyPrefix, view]);

  /* ------------------------------------------------------------------------ */
  /* START OR RETAKE                                                          */
  /* ------------------------------------------------------------------------ */

  const startQuiz = useCallback(
    async (previousSessionId?: string) => {
      if (!requestIdRef.current) {
        requestIdRef.current = crypto.randomUUID();
      }

      setView("starting");
      setError(null);

      try {
        const response = await fetch(sessionUrl, {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            action: previousSessionId ? "retake" : "start",
            requestId: requestIdRef.current,
            previousSessionId,
            contentRevision,
          }),
        });

        const body: unknown = await response.json().catch(() => null);

        if (!response.ok) {
          const message =
            isRecord(body) && typeof body.message === "string"
              ? body.message
              : "Unable to start your quiz.";

          throw new Error(message);
        }

        const newSession = parseSession(body);

        if (!newSession) {
          throw new Error("The server returned an invalid quiz session.");
        }

        if (newSession.contentRevision !== contentRevision) {
          setView("blocked");
          setError("The quiz content has changed. Reload the course.");
          return;
        }

        setSession(newSession);
        setSelectedAnswers({});
        setResult(null);

        sessionStorage.removeItem(`${draftKeyPrefix}${newSession.id}`);

        deadlineRef.current =
          newSession.remainingMs !== null
            ? performance.now() + newSession.remainingMs
            : null;

        setRemainingMs(newSession.remainingMs);

        autoSubmitAttemptedRef.current = false;
        submitLockRef.current = false;
        requestIdRef.current = null;

        setView("answering");
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Unable to start your quiz.",
        );

        setView(previousSessionId ? "results" : "idle");
      }
    },
    [sessionUrl, contentRevision, draftKeyPrefix],
  );

  /* ------------------------------------------------------------------------ */
  /* SUBMIT AND RETRY                                                         */
  /* ------------------------------------------------------------------------ */

  const submitQuiz = useCallback(
    async (automatic = false) => {
      if (view !== "answering" || !session || submitLockRef.current) {
        return;
      }

      if (!automatic && unansweredCount > 0) {
        return;
      }

      submitLockRef.current = true;
      setView("submitting");
      setError(null);

      try {
        const answers = questions.map((question) => ({
          questionId: question._id,
          selectedOptionId: selectedAnswers[question._id] ?? null,
        }));

        const response = await fetch(attemptsUrl, {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            sessionId: session.id,
            answers,
          }),
        });

        const body: unknown = await response.json().catch(() => null);

        if (!response.ok) {
          const message =
            isRecord(body) && typeof body.message === "string"
              ? body.message
              : "Your quiz could not be submitted.";

          throw new Error(message);
        }

        const parsed = parseQuizResult(body);

        if (
          !parsed ||
          parsed.answers.length !== questions.length ||
          questions.some(
            (question) =>
              !parsed.answers.some(
                (answer) => answer.questionId === question._id,
              ),
          )
        ) {
          throw new Error("The server returned an incomplete quiz result.");
        }

        setResult(parsed);
        setView("results");

        if (parsed.passed) onCompleted?.();

        sessionStorage.removeItem(`${draftKeyPrefix}${session.id}`);

        void refreshHistory();
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Something went wrong while submitting your quiz.",
        );

        // Keep the session ID and answers so a retry returns
        // the original saved attempt if the first request succeeded.
        setView("answering");
      } finally {
        submitLockRef.current = false;
      }
    },
    [
      view,
      session,
      unansweredCount,
      questions,
      selectedAnswers,
      attemptsUrl,
      draftKeyPrefix,
      refreshHistory,
      onCompleted,
    ],
  );

  useEffect(() => {
    submitRef.current = submitQuiz;
  }, [submitQuiz]);

  /* ------------------------------------------------------------------------ */
  /* SERVER-BASED COUNTDOWN                                                   */
  /* ------------------------------------------------------------------------ */

  useEffect(() => {
    if (view !== "answering" || !session || session.expiresAt === null) {
      return;
    }

    const updateCountdown = () => {
      const deadline = deadlineRef.current;

      if (deadline === null) return;

      const remaining = Math.max(0, deadline - performance.now());

      setRemainingMs(remaining);

      if (remaining <= 0 && !autoSubmitAttemptedRef.current) {
        autoSubmitAttemptedRef.current = true;
        void submitRef.current(true);
      }
    };

    updateCountdown();

    const interval = window.setInterval(updateCountdown, 250);

    return () => window.clearInterval(interval);
  }, [view, session]);

  /* ------------------------------------------------------------------------ */
  /* SELECT ANSWER                                                            */
  /* ------------------------------------------------------------------------ */

  const selectAnswer = (questionId: string, optionId: string) => {
    if (view !== "answering") return;

    setSelectedAnswers((previous) => ({
      ...previous,
      [questionId]: optionId,
    }));

    setError(null);
  };

  /* ------------------------------------------------------------------------ */
  /* EMPTY STATE                                                              */
  /* ------------------------------------------------------------------------ */

  if (questions.length === 0) {
    return (
      <div className="border border-dashed border-[#1b1a17]/20 bg-white p-10 text-center">
        <AlertCircle className="mx-auto size-8 text-neutral-400" />

        <h2 className="mt-4 font-serif text-2xl">No questions available</h2>

        <p className="mt-2 text-sm text-neutral-500">
          This quiz does not currently contain any questions.
        </p>
      </div>
    );
  }

  return (
    <article className="space-y-7">
      {/* HEADER */}

      <div className="border border-[#1b1a17]/10 bg-white p-6 sm:p-10">
        <div className="text-xs font-medium uppercase tracking-[0.2em] text-neutral-500">
          Knowledge check
        </div>

        <h2 className="mt-5 font-serif text-3xl sm:text-5xl">{title}</h2>

        {instructions && (
          <p className="mt-5 whitespace-pre-wrap leading-8 text-neutral-600">
            {instructions}
          </p>
        )}

        <div className="mt-7 flex flex-wrap gap-5 text-xs text-neutral-500">
          <span>{questions.length} questions</span>

          <span>Passing score: {passingScore}%</span>

          {timeLimitMinutes !== null && timeLimitMinutes > 0 && (
            <span className="flex items-center gap-1.5">
              <Clock3 className="size-3.5" />
              {timeLimitMinutes} minutes
            </span>
          )}
        </div>
      </div>

      {/* LOADING */}

      {view === "loading" && (
        <div className="border border-[#1b1a17]/10 bg-white p-10 text-center">
          <div className="mx-auto size-7 animate-spin rounded-full border-2 border-neutral-200 border-t-[#1b1a17]" />

          <p className="mt-4 text-sm text-neutral-500">
            Restoring your quiz...
          </p>
        </div>
      )}

      {/* BLOCKED */}

      {view === "blocked" && (
        <div className="border border-amber-200 bg-amber-50 p-6">
          <AlertCircle className="size-6 text-amber-700" />

          <p className="mt-3 text-sm text-amber-900">{error}</p>

          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 min-h-11 bg-[#1b1a17] px-5 text-sm font-medium text-white"
          >
            Reload course
          </button>
        </div>
      )}

      {/* START QUIZ */}

      {view === "idle" && (
        <div className="border border-[#1b1a17]/10 bg-white p-8 text-center sm:p-12">
          <Circle className="mx-auto size-10 text-neutral-300" />

          <h3 className="mt-5 font-serif text-3xl">
            Ready to test your knowledge?
          </h3>

          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-neutral-500">
            Your timer will start when you begin. Make sure you&apos;re ready before
            starting.
          </p>

          <button
            type="button"
            onClick={() => void startQuiz()}
            className="mt-7 inline-flex min-h-12 items-center gap-2 bg-[#1b1a17] px-8 text-sm font-medium text-white transition hover:bg-neutral-700"
          >
            Start quiz
          </button>
        </div>
      )}

      {/* STARTING */}

      {view === "starting" && (
        <div className="border border-[#1b1a17]/10 bg-white p-8 text-center">
          <div className="mx-auto size-7 animate-spin rounded-full border-2 border-neutral-200 border-t-[#1b1a17]" />

          <p className="mt-4 text-sm text-neutral-500">
            Preparing your assessment...
          </p>

          <button
            type="button"
            onClick={() => void startQuiz(session?.id)}
            className="mt-4 text-sm underline"
          >
            Retry
          </button>
        </div>
      )}

      {/* PROGRESS AND TIMER */}

      {(view === "answering" || view === "submitting") && (
        <>
          <div className="border border-[#1b1a17]/10 bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-4 text-xs">
              <span className="font-medium">
                {answeredCount} of {questions.length} answered
              </span>

              {remainingMs !== null && (
                <span
                  className={`flex items-center gap-2 font-semibold tabular-nums ${
                    remainingMs <= 60_000 ? "text-red-700" : "text-neutral-700"
                  }`}
                  role="timer"
                  aria-live="off"
                >
                  <Clock3 className="size-4" />
                  {formatTime(Math.ceil(remainingMs / 1000))}
                  remaining
                </span>
              )}
            </div>

            <div className="mt-4 h-2 overflow-hidden bg-[#f1efe9]">
              <div
                className="h-full bg-[#1b1a17] transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          {/* QUESTIONS */}

          <div className="space-y-5">
            {questions.map((question, questionIndex) => (
              <section
                key={question._id}
                className="border border-[#1b1a17]/10 bg-white p-6 sm:p-8"
              >
                <div className="flex items-center justify-between gap-3">
                  <p className="text-xs font-medium uppercase tracking-[0.2em] text-neutral-400">
                    Question {String(questionIndex + 1).padStart(2, "0")}
                  </p>

                  <span className="text-xs text-neutral-400">
                    {selectedAnswers[question._id]
                      ? "Answered"
                      : "Not answered"}
                  </span>
                </div>

                <h3 className="mt-4 text-lg font-semibold leading-relaxed sm:text-xl">
                  {question.prompt}
                </h3>

                <div className="mt-6 space-y-3">
                  {question.options.map((option, optionIndex) => {
                    const isSelected =
                      selectedAnswers[question._id] === option._id;

                    return (
                      <button
                        key={option._id}
                        type="button"
                        disabled={view !== "answering"}
                        aria-pressed={isSelected}
                        onClick={() => selectAnswer(question._id, option._id)}
                        className={`flex min-h-[64px] w-full items-center gap-4 border px-4 py-4 text-left text-sm transition ${
                          isSelected
                            ? "border-[#1b1a17] bg-[#f1efe9] ring-1 ring-[#1b1a17]"
                            : "border-[#1b1a17]/10 hover:border-[#1b1a17]/40 hover:bg-[#f7f6f2]"
                        } disabled:cursor-default`}
                      >
                        <span className="flex size-8 shrink-0 items-center justify-center bg-[#f1efe9] text-xs font-semibold">
                          {String.fromCharCode(65 + optionIndex)}
                        </span>

                        <span className="min-w-0 flex-1 leading-relaxed">
                          {option.text}
                        </span>

                        {isSelected ? (
                          <CheckCircle2 className="size-5 shrink-0" />
                        ) : (
                          <Circle className="size-5 shrink-0 text-neutral-300" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>

          {view === "submitting" && (
            <p className="text-sm text-neutral-500">
              Saving and grading your answers...
            </p>
          )}

          {view === "answering" && (
            <div className="border-t border-[#1b1a17]/15 pt-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-neutral-500">
                  {unansweredCount > 0
                    ? `${unansweredCount} questions remain unanswered.`
                    : "You've answered every question."}
                </p>

                <button
                  type="button"
                  disabled={unansweredCount > 0}
                  onClick={() => void submitQuiz(false)}
                  className="inline-flex min-h-12 items-center justify-center gap-2 bg-[#1b1a17] px-7 text-sm font-medium text-white transition hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Send className="size-4" />
                  Submit quiz
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* RESULTS */}

      {view === "results" && result && (
        <>
          <section
            aria-live="polite"
            className={`border p-6 sm:p-10 ${
              result.passed
                ? "border-emerald-200 bg-emerald-50"
                : "border-red-200 bg-red-50"
            }`}
          >
            <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-neutral-500">
                  Assessment results
                </p>

                <h3 className="mt-3 font-serif text-5xl sm:text-6xl">
                  {Math.round(result.scorePercent)}%
                </h3>

                <p className="mt-3 text-sm text-neutral-600">
                  {result.timedOut
                    ? "Your time expired. Unanswered questions were marked incorrect."
                    : result.passed
                      ? "Congratulations! You passed this assessment."
                      : "You did not reach the required passing score. Review your answers and try again."}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="bg-white/80 p-4">
                  <p className="text-xs text-neutral-500">Correct answers</p>
                  <p className="mt-2 text-2xl font-semibold">
                    {correctCount}/{questions.length}
                  </p>
                </div>

                <div className="bg-white/80 p-4">
                  <p className="text-xs text-neutral-500">Required score</p>
                  <p className="mt-2 text-2xl font-semibold">
                    {result.passingScore}%
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-7 flex flex-wrap gap-4 text-xs text-neutral-600">
              {result.durationSeconds !== null && (
                <span>Duration: {formatDuration(result.durationSeconds)}</span>
              )}

              {result.submittedAt && (
                <span>
                  Submitted: {new Date(result.submittedAt).toLocaleString()}
                </span>
              )}
            </div>

            <div className="mt-7 h-2 overflow-hidden bg-black/10">
              <div
                className="h-full bg-[#1b1a17] transition-all"
                style={{
                  width: `${Math.min(100, Math.max(0, result.scorePercent))}%`,
                }}
              />
            </div>

            <button
              type="button"
              onClick={() => void startQuiz(session?.id)}
              className="mt-7 inline-flex min-h-12 items-center gap-2 bg-[#1b1a17] px-6 text-sm font-medium text-white transition hover:bg-neutral-700"
            >
              <RotateCcw className="size-4" />
              Retake quiz
            </button>
          </section>

          {/* QUESTION REVIEW */}

          <div className="space-y-5">
            {questions.map((question, questionIndex) => {
              const review = result.answers.find(
                (answer) => answer.questionId === question._id,
              );

              return (
                <section
                  key={question._id}
                  className="border border-[#1b1a17]/10 bg-white p-6 sm:p-8"
                >
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-xs font-medium uppercase tracking-[0.2em] text-neutral-400">
                      Question {String(questionIndex + 1).padStart(2, "0")}
                    </p>

                    <span
                      className={`text-xs font-medium ${
                        review?.isCorrect ? "text-emerald-700" : "text-red-700"
                      }`}
                    >
                      {review?.isCorrect ? "Correct" : "Incorrect"}
                    </span>
                  </div>

                  <h3 className="mt-4 text-lg font-semibold leading-relaxed">
                    {question.prompt}
                  </h3>

                  <div className="mt-6 space-y-3">
                    {question.options.map((option, index) => {
                      const selected = review?.selectedOptionId === option._id;

                      const correct = review?.correctOptionId === option._id;

                      return (
                        <div
                          key={option._id}
                          className={`flex min-h-[60px] items-center gap-4 border px-4 py-4 text-sm ${
                            correct
                              ? "border-emerald-300 bg-emerald-50"
                              : selected
                                ? "border-red-300 bg-red-50"
                                : "border-[#1b1a17]/10"
                          }`}
                        >
                          <span className="flex size-8 shrink-0 items-center justify-center bg-[#f1efe9] text-xs font-semibold">
                            {String.fromCharCode(65 + index)}
                          </span>

                          <span className="flex-1 leading-relaxed">
                            {option.text}
                          </span>

                          {correct && (
                            <CheckCircle2 className="size-5 shrink-0 text-emerald-700" />
                          )}

                          {selected && !correct && (
                            <XCircle className="size-5 shrink-0 text-red-700" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        </>
      )}

      {/* SUBMISSION ERROR */}

      {error && view !== "blocked" && (
        <div
          role="alert"
          className="flex flex-col gap-3 border border-red-200 bg-red-50 p-4 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            {error}
          </div>

          {view === "answering" && remainingMs === 0 && (
            <button
              type="button"
              onClick={() => {
                autoSubmitAttemptedRef.current = true;
                void submitQuiz(true);
              }}
              className="shrink-0 font-semibold underline underline-offset-4"
            >
              Retry submission
            </button>
          )}

          {view === "results" && (
            <button
              type="button"
              onClick={() => void startQuiz(session?.id)}
              className="shrink-0 font-semibold underline underline-offset-4"
            >
              Retry retake
            </button>
          )}
        </div>
      )}

      {/* PERSISTENT ATTEMPT HISTORY */}

      {history.length > 0 && view !== "blocked" && (
        <section className="border border-[#1b1a17]/10 bg-white">
          <div className="flex items-center gap-3 border-b border-[#1b1a17]/10 p-5 sm:p-6">
            <History className="size-5" />

            <div>
              <h3 className="font-serif text-2xl">Attempt history</h3>

              <p className="mt-1 text-xs text-neutral-500">
                Your latest {history.length} saved attempts
              </p>
            </div>
          </div>

          <div className="divide-y divide-[#1b1a17]/10">
            {history.map((attempt, index) => (
              <div
                key={attempt.id}
                className="flex flex-wrap items-center justify-between gap-4 p-5 sm:px-6"
              >
                <div>
                  <p className="text-sm font-semibold">
                    Attempt {history.length - index}
                  </p>

                  <p className="mt-1 text-xs text-neutral-500">
                    {new Date(attempt.submittedAt).toLocaleString()}
                  </p>

                  <p className="mt-1 text-xs text-neutral-400">
                    {attempt.correctCount}/{attempt.totalQuestions} correct
                    {" · "}
                    {formatDuration(attempt.durationSeconds)}
                    {attempt.timedOut ? " · Timed out" : ""}
                    {" · "}
                    Revision {attempt.contentRevision}
                  </p>
                </div>

                <div className="text-right">
                  <p className="text-xl font-semibold tabular-nums">
                    {Math.round(attempt.scorePercent)}%
                  </p>

                  <p
                    className={`mt-1 text-xs font-medium ${
                      attempt.passed ? "text-emerald-700" : "text-red-700"
                    }`}
                  >
                    {attempt.passed ? "Passed" : "Not passed"}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {history.length === 0 &&
        view !== "loading" &&
        view !== "blocked" &&
        view !== "starting" && (
          <div className="border-t border-[#1b1a17]/10 pt-5 text-sm text-neutral-400">
            No previous quiz attempts.
          </div>
        )}
    </article>
  );
}
