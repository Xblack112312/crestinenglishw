"use client";

import Link from "next/link";
import { startTransition, useCallback, useEffect, useMemo, useState } from "react";

import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock3,
  FileText,
  Layers3,
  ListVideo,
  PlayCircle,
  RefreshCw,
  Video,
} from "lucide-react";

import MuxVideoPlayer from "@/components/student/learning/MuxVideoPlayer";
import QuizPlayer from "@/components/student/learning/QuizPlayer";

/* -------------------------------------------------------------------------- */
/* TYPES                                                                      */
/* -------------------------------------------------------------------------- */

type LessonBase = {
  _id: string;
  title: string;
  order: number;
  estimatedMinutes: number | null;
};

type TranscriptSegment = {
  startSeconds: number;
  endSeconds: number;
  text: string;
};

type VideoLesson = LessonBase & {
  type: "video";
  content: {
    description: string;
    transcript: string;
    transcriptStatus: string;
    transcriptSegments: TranscriptSegment[];
    video: {
      status: string;
      durationSeconds: number | null;
    };
  };
};

type ReadingSection = {
  _id: string;
  heading: string;
  body: string;
};

type ReadingLesson = LessonBase & {
  type: "reading";
  content: {
    intro: string;
    sections: ReadingSection[];
  };
};

type QuizOption = {
  _id: string;
  text: string;
};

type QuizQuestion = {
  _id: string;
  prompt: string;
  options: QuizOption[];
};

type QuizLesson = LessonBase & {
  type: "quiz";
  content: {
    instructions: string;
    passingScore: number;
    timeLimitMinutes: number | null;
    questions: QuizQuestion[];
  };
};

type LearningLesson = VideoLesson | ReadingLesson | QuizLesson;

type CourseModule = {
  _id: string;
  title: string;
  description: string;
  order: number;
  lessons: LearningLesson[];
};

type LearningCourse = {
  id: string;
  title: string;
  slug: string;
  shortDescription: string;
  thumbnail: string | null;
};

type LearningContent = {
  course: LearningCourse;
  revision: number;
  modules: CourseModule[];
  completedLessonKeys: string[];
};

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; data: LearningContent }
  | {
      kind: "error";
      reason:
        | "unauthenticated"
        | "forbidden"
        | "not-found"
        | "server"
        | "network"
        | "malformed";
    };

/* -------------------------------------------------------------------------- */
/* API RESPONSE VALIDATION                                                    */
/* -------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function numberValue(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseLesson(value: unknown): LearningLesson | null {
  if (!isRecord(value) || !isRecord(value.content)) return null;

  const base: LessonBase = {
    _id: stringValue(value._id),
    title: stringValue(value.title),
    order: numberValue(value.order) ?? 0,
    estimatedMinutes: numberValue(value.estimatedMinutes),
  };

  if (!base._id || !base.title) return null;

  const content = value.content;

  if (value.type === "video") {
    const video = isRecord(content.video) ? content.video : null;

    if (!video) return null;

    const segments = Array.isArray(content.transcriptSegments)
      ? content.transcriptSegments
          .filter(isRecord)
          .filter(
            (segment) =>
              typeof segment.startSeconds === "number" &&
              typeof segment.endSeconds === "number" &&
              typeof segment.text === "string",
          )
          .map((segment) => ({
            startSeconds: segment.startSeconds as number,
            endSeconds: segment.endSeconds as number,
            text: segment.text as string,
          }))
      : [];

    return {
      ...base,
      type: "video",
      content: {
        description: stringValue(content.description),
        transcript: stringValue(content.transcript),
        transcriptStatus: stringValue(content.transcriptStatus),
        transcriptSegments: segments,
        video: {
          status: stringValue(video.status),
          durationSeconds: numberValue(video.durationSeconds),
        },
      },
    };
  }

  if (value.type === "reading") {
    const sections: ReadingSection[] = [];

    if (Array.isArray(content.sections)) {
      for (const section of content.sections) {
        if (!isRecord(section)) return null;

        if (
          typeof section.heading !== "string" ||
          typeof section.body !== "string"
        ) {
          return null;
        }

        sections.push({
          _id: stringValue(section._id),
          heading: section.heading,
          body: section.body,
        });
      }
    }

    return {
      ...base,
      type: "reading",
      content: {
        intro: stringValue(content.intro),
        sections,
      },
    };
  }

  if (value.type === "quiz") {
    if (!Array.isArray(content.questions)) return null;

    const questions: QuizQuestion[] = [];

    for (const question of content.questions) {
      if (
        !isRecord(question) ||
        typeof question._id !== "string" ||
        typeof question.prompt !== "string" ||
        !Array.isArray(question.options)
      ) {
        return null;
      }

      const options: QuizOption[] = [];

      for (const option of question.options) {
        if (
          !isRecord(option) ||
          typeof option._id !== "string" ||
          typeof option.text !== "string"
        ) {
          return null;
        }

        options.push({
          _id: option._id,
          text: option.text,
        });
      }

      questions.push({
        _id: question._id,
        prompt: question.prompt,
        options,
      });
    }

    return {
      ...base,
      type: "quiz",
      content: {
        instructions: stringValue(content.instructions),
        passingScore: numberValue(content.passingScore) ?? 60,
        timeLimitMinutes: numberValue(content.timeLimitMinutes),
        questions,
      },
    };
  }

  return null;
}

function parseContentResponse(value: unknown): LearningContent | null {
  if (!isRecord(value) || !isRecord(value.course)) return null;

  const course = value.course;

  if (
    typeof course.id !== "string" ||
    typeof course.title !== "string" ||
    !Array.isArray(value.modules)
  ) {
    return null;
  }

  const modules: CourseModule[] = [];
  const progress = isRecord(value.progress) ? value.progress : null;
  const completedLessonKeys =
    progress && Array.isArray(progress.completedLessonKeys)
      ? progress.completedLessonKeys.filter(
          (key): key is string => typeof key === "string" && key.length > 0,
        )
      : [];

  for (const courseModule of value.modules) {
    if (
      !isRecord(courseModule) ||
      typeof courseModule._id !== "string" ||
      typeof courseModule.title !== "string" ||
      !Array.isArray(courseModule.lessons)
    ) {
      return null;
    }

    const lessons: LearningLesson[] = [];

    for (const rawLesson of courseModule.lessons) {
      const lesson = parseLesson(rawLesson);

      if (!lesson) return null;

      lessons.push(lesson);
    }

    modules.push({
      _id: courseModule._id,
      title: courseModule.title,
      description: stringValue(courseModule.description),
      order: numberValue(courseModule.order) ?? 0,
      lessons,
    });
  }

  return {
    course: {
      id: course.id,
      title: course.title,
      slug: stringValue(course.slug),
      shortDescription: stringValue(course.shortDescription),
      thumbnail: stringValue(course.thumbnail) || null,
    },
    revision: numberValue(value.revision) ?? 0,
    modules,
    completedLessonKeys,
  };
}

/* -------------------------------------------------------------------------- */
/* HELPERS                                                                    */
/* -------------------------------------------------------------------------- */

function formatDuration(minutes: number | null) {
  if (minutes === null || minutes <= 0) return null;

  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;

  return remaining > 0 ? `${hours}h ${remaining}m` : `${hours}h`;
}

function lessonTypeLabel(type: LearningLesson["type"]) {
  switch (type) {
    case "video":
      return "Video lesson";
    case "reading":
      return "Reading";
    case "quiz":
      return "Quiz";
  }
}

function LessonIcon({
  type,
  className,
}: {
  type: LearningLesson["type"];
  className?: string;
}) {
  if (type === "video") {
    return <PlayCircle className={className} />;
  }

  if (type === "reading") {
    return <FileText className={className} />;
  }

  return <ClipboardList className={className} />;
}

/* -------------------------------------------------------------------------- */
/* LEARNING STUDIO                                                            */
/* -------------------------------------------------------------------------- */

export default function LearningStudio({ courseId }: { courseId: string }) {
  const [state, setState] = useState<LoadState>({
    kind: "loading",
  });

  const [attempt, setAttempt] = useState(0);

  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const [collapsedModules, setCollapsedModules] = useState<Set<string>>(
    () => new Set(),
  );

  const [outlineOpen, setOutlineOpen] = useState(false);
  const [completionSavingKey, setCompletionSavingKey] = useState<string | null>(
    null,
  );
  const [completionError, setCompletionError] = useState<string | null>(null);

  /* ------------------------------------------------------------------------ */
  /* FETCH COURSE CONTENT                                                     */
  /* ------------------------------------------------------------------------ */

  useEffect(() => {
    const controller = new AbortController();

    startTransition(() => {
      setState({ kind: "loading" });
      setSelectedKey(null);
      setCompletionSavingKey(null);
      setCompletionError(null);
    });

    async function loadContent() {
      try {
        const response = await fetch(
          `/api/courses/${encodeURIComponent(courseId)}/content`,
          {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            headers: {
              Accept: "application/json",
            },
            signal: controller.signal,
          },
        );

        if (controller.signal.aborted) return;

        if (response.status === 401) {
          setState({ kind: "error", reason: "unauthenticated" });
          return;
        }

        if (response.status === 403) {
          setState({ kind: "error", reason: "forbidden" });
          return;
        }

        if (response.status === 404) {
          setState({ kind: "error", reason: "not-found" });
          return;
        }

        if (!response.ok) {
          setState({ kind: "error", reason: "server" });
          return;
        }

        const body: unknown = await response.json();

        if (controller.signal.aborted) return;

        const data = parseContentResponse(body);

        if (!data) {
          setState({ kind: "error", reason: "malformed" });
          return;
        }

        setState({
          kind: "ready",
          data,
        });
      } catch (error) {
        if (controller.signal.aborted) return;

        if (process.env.NODE_ENV === "development") {
          console.error("[Learning Studio]", error);
        }

        setState({
          kind: "error",
          reason: "network",
        });
      }
    }

    void loadContent();

    return () => controller.abort();
  }, [courseId, attempt]);

  const retry = useCallback(() => {
    setAttempt((previous) => previous + 1);
  }, []);

  /* ------------------------------------------------------------------------ */
  /* LESSON SELECTION                                                         */
  /* ------------------------------------------------------------------------ */

  const data = state.kind === "ready" ? state.data : null;

  const lessonEntries = useMemo(() => {
    if (!data) return [];

    return data.modules.flatMap((module) =>
      module.lessons.map((lesson) => ({
        module,
        lesson,
        key: `${module._id}:${lesson._id}`,
      })),
    );
  }, [data]);

  const foundIndex = lessonEntries.findIndex(
    (entry) => entry.key === selectedKey,
  );

  const activeIndex = foundIndex >= 0 ? foundIndex : 0;

  const activeEntry = lessonEntries[activeIndex] ?? null;

  const previousEntry = activeIndex > 0 ? lessonEntries[activeIndex - 1] : null;

  const nextEntry =
    activeIndex < lessonEntries.length - 1
      ? lessonEntries[activeIndex + 1]
      : null;

  const selectLesson = (key: string) => {
    setSelectedKey(key);
    setOutlineOpen(false);
    setCompletionError(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const toggleModule = (moduleId: string) => {
    setCollapsedModules((previous) => {
      const next = new Set(previous);

      if (next.has(moduleId)) {
        next.delete(moduleId);
      } else {
        next.add(moduleId);
      }

      return next;
    });
  };

  const completedLessonKeys = useMemo(
    () => new Set(data?.completedLessonKeys ?? []),
    [data],
  );

  const markLessonComplete = useCallback(
    async (key: string) => {
      if (!data || completedLessonKeys.has(key) || completionSavingKey === key) {
        return;
      }

      const entry = lessonEntries.find((item) => item.key === key);
      if (!entry) return;

      setCompletionSavingKey(key);
      setCompletionError(null);

      try {
        const response = await fetch(
          `/api/courses/${encodeURIComponent(courseId)}/modules/${encodeURIComponent(entry.module._id)}/lessons/${encodeURIComponent(entry.lesson._id)}/progress`,
          {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify({ action: "complete" }),
          },
        );
        const body: unknown = await response.json().catch(() => null);

        if (!response.ok) {
          throw new Error(
            isRecord(body) && typeof body.error === "string"
              ? body.error
              : "Unable to save lesson progress.",
          );
        }

        setState((current) => {
          if (current.kind !== "ready") return current;

          return {
            kind: "ready",
            data: {
              ...current.data,
              completedLessonKeys: [
                ...new Set([...current.data.completedLessonKeys, key]),
              ],
            },
          };
        });
      } catch (error) {
        setCompletionError(
          error instanceof Error
            ? error.message
            : "Unable to save lesson progress.",
        );
      } finally {
        setCompletionSavingKey(null);
      }
    },
    [
      completedLessonKeys,
      completionSavingKey,
      courseId,
      data,
      lessonEntries,
    ],
  );

  /* ------------------------------------------------------------------------ */
  /* LOADING STATE                                                            */
  /* ------------------------------------------------------------------------ */

  if (state.kind === "loading") {
    return (
      <div className="min-h-[70vh] bg-[#f7f6f2] px-4 py-8 sm:px-8">
        <div className="mx-auto max-w-[1500px] animate-pulse space-y-8">
          <div className="h-4 w-40 bg-neutral-200" />
          <div className="h-10 max-w-xl bg-neutral-200" />

          <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="aspect-video bg-neutral-200" />
            <div className="h-[500px] bg-neutral-200" />
          </div>

          <span className="sr-only">Loading your learning space...</span>
        </div>
      </div>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* ERROR STATE                                                              */
  /* ------------------------------------------------------------------------ */

  if (state.kind === "error") {
    const messages = {
      unauthenticated: {
        title: "Your learning space is waiting.",
        description: "Please sign in to access your course.",
      },
      forbidden: {
        title: "This course is not currently available.",
        description:
          "Your account does not currently have access to this course. Check your enrollment or contact support.",
      },
      "not-found": {
        title: "We couldn't find this course.",
        description:
          "This course may have been unpublished or the course link may be incorrect.",
      },
      server: {
        title: "Something went wrong.",
        description:
          "We couldn't retrieve your published course content. Please try again.",
      },
      network: {
        title: "You're having connection trouble.",
        description:
          "Check your internet connection and try loading your course again.",
      },
      malformed: {
        title: "We received unexpected course data.",
        description:
          "The course content could not be displayed safely. Please try again.",
      },
    };

    const message = messages[state.reason];

    return (
      <div className="min-h-[70vh] px-5 py-20">
        <div className="mx-auto max-w-2xlpy-12">
          <p className="text-xs font-medium uppercase tracking-[0.25em] text-neutral-500">
            Learning studio
          </p>

          <h1 className="mt-6 font-serif text-4xl tracking-tight text-[#1b1a17] sm:text-6xl">
            {message.title}
          </h1>

          <p className="mt-5 max-w-xl leading-relaxed text-neutral-600">
            {message.description}
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            {(state.reason === "network" ||
              state.reason === "server" ||
              state.reason === "malformed") && (
              <button
                type="button"
                onClick={retry}
                className="inline-flex min-h-12 items-center gap-2 bg-[#1b1a17] px-6 text-sm font-medium text-white transition hover:bg-neutral-700"
              >
                <RefreshCw className="size-4" />
                Try again
              </button>
            )}

            <Link
              href="/my-courses"
              className="inline-flex min-h-12 items-center gap-2 border border-[#1b1a17]/20 px-6 text-sm font-medium text-[#1b1a17] transition hover:bg-[#1b1a17]/5"
            >
              <ArrowLeft className="size-4" />
                to my courses
            </Link>
          </div>
        </div>
      </div>
    );
  }

  /* ------------------------------------------------------------------------ */
  /* EMPTY COURSE RELEASE                                                     */
  /* ------------------------------------------------------------------------ */

  const totalLessons = lessonEntries.length;
  const completedLessons = completedLessonKeys.size;

  const estimatedTotalMinutes = lessonEntries.reduce(
    (total, entry) => total + (entry.lesson.estimatedMinutes ?? 0),
    0,
  );

  return (
    <div className="min-h-screen text-[#1b1a17]">
      <div className="mx-auto max-w-[1600px] px-4 py-6 sm:px-8 lg:px-10">
        {/* COURSE HEADER */}

        <header className="border-b border-[#1b1a17]/15 pb-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <Link
              href="/my-courses"
              className="inline-flex items-center gap-2 text-sm text-neutral-500 transition hover:text-[#1b1a17]"
            >
              <ArrowLeft className="size-4" />
              My courses
            </Link>

            <div className="flex items-center gap-2 text-[10px] font-medium uppercase tracking-[0.2em] text-neutral-500">
              <BookOpen className="size-4" />
              Learning studio
            </div>
          </div>

          <div className="mt-10 grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.25em] text-neutral-500">
                Your classroom
              </p>

              <h1 className="mt-4 max-w-4xl font-serif text-4xl leading-tight tracking-tight sm:text-5xl lg:text-6xl">
                {data!.course.title}
              </h1>

              {data!.course.shortDescription && (
                <p className="mt-4 max-w-2xl text-sm leading-relaxed text-neutral-600 sm:text-base">
                  {data!.course.shortDescription}
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-5 text-xs text-neutral-500 lg:pb-2">
              <div className="flex items-center gap-2">
                <Layers3 className="size-4" />
                {data!.modules.length}{" "}
                {data!.modules.length === 1 ? "module" : "modules"}
              </div>

              <div className="flex items-center gap-2">
                <ListVideo className="size-4" />
                {totalLessons} {totalLessons === 1 ? "lesson" : "lessons"}
              </div>

              <div className="flex items-center gap-2">
                <CheckCircle2 className="size-4" />
                {completedLessons} completed
              </div>

              {estimatedTotalMinutes > 0 && (
                <div className="flex items-center gap-2">
                  <Clock3 className="size-4" />
                  {formatDuration(estimatedTotalMinutes)}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* MOBILE COURSE OUTLINE TOGGLE */}

        <div className="py-5 lg:hidden">
          <button
            type="button"
            onClick={() => setOutlineOpen((previous) => !previous)}
            aria-expanded={outlineOpen}
            aria-controls="learning-outline"
            className="flex min-h-12 w-full items-center justify-between border border-[#1b1a17]/15 bg-white px-4 text-sm font-medium"
          >
            <span className="flex items-center gap-2">
              <BookOpen className="size-4" />
              Course contents
            </span>

            <ChevronDown
              className={`size-4 transition-transform ${
                outlineOpen ? "rotate-180" : ""
              }`}
            />
          </button>
        </div>

        {/* MAIN LEARNING AREA */}

        <div className="grid items-start gap-8 pb-20 lg:grid-cols-[minmax(0,1fr)_370px] lg:gap-12 lg:pt-8">
          {/* CURRENT LESSON */}

          <section className="min-w-0">
            {activeEntry ? (
              <>
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.15em] text-neutral-500">
                    <span>{activeEntry.module.title}</span>
                    <ChevronRight className="size-3" />
                    <span>{lessonTypeLabel(activeEntry.lesson.type)}</span>
                  </div>

                  <span className="text-xs text-neutral-400">
                    Lesson {activeIndex + 1} of {totalLessons}
                  </span>
                </div>

                <div className="min-w-0">
                  {activeEntry.lesson.type === "video" && (
                    <div className="space-y-7">
                      {activeEntry.lesson.content.video.status === "ready" ? (
                        <MuxVideoPlayer
                          key={activeEntry.key}
                          courseId={courseId}
                          moduleId={activeEntry.module._id}
                          lessonId={activeEntry.lesson._id}
                          title={activeEntry.lesson.title}
                          onEnded={() => void markLessonComplete(activeEntry.key)}
                        />
                      ) : (
                        <div className="flex aspect-video flex-col items-center justify-center gap-3 bg-[#1b1a17] p-6 text-center text-white">
                          <Video className="size-10 text-white/50" />

                          <h2 className="font-serif text-2xl">
                            Video unavailable
                          </h2>

                          <p className="max-w-md text-sm leading-relaxed text-white/60">
                            This video is not ready for playback yet. Please try
                            again later.
                          </p>
                        </div>
                      )}

                      <div className="border-b border-[#1b1a17]/15 pb-8">
                        <h2 className="font-serif text-3xl sm:text-4xl">
                          {activeEntry.lesson.title}
                        </h2>

                        {activeEntry.lesson.content.description && (
                          <p className="mt-4 max-w-3xl whitespace-pre-wrap text-sm leading-8 text-neutral-600 sm:text-base">
                            {activeEntry.lesson.content.description}
                          </p>
                        )}

                        {activeEntry.lesson.content.transcriptStatus ===
                          "ready" &&
                          activeEntry.lesson.content.transcript && (
                            <details className="mt-7 border-t border-[#1b1a17]/10 pt-5">
                              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-medium">
                                <span className="flex items-center gap-2">
                                  <FileText className="size-4" />
                                  Read lesson transcript
                                </span>
                                <ChevronDown className="size-4" />
                              </summary>

                              <div className="mt-5 whitespace-pre-wrap text-sm leading-8 text-neutral-600">
                                {activeEntry.lesson.content.transcript}
                              </div>
                            </details>
                          )}
                      </div>
                    </div>
                  )}

                  {activeEntry.lesson.type === "reading" && (
                    <article className="bg-white px-6 py-8 shadow-sm sm:px-10 sm:py-12">
                      <div className="mb-8 flex items-center gap-2 text-xs font-medium uppercase tracking-[0.2em] text-neutral-500">
                        <FileText className="size-4" />
                        Reading lesson
                      </div>

                      <h2 className="font-serif text-3xl leading-tight sm:text-5xl">
                        {activeEntry.lesson.title}
                      </h2>

                      {activeEntry.lesson.content.intro && (
                        <p className="mt-7 whitespace-pre-wrap text-lg leading-9 text-neutral-600">
                          {activeEntry.lesson.content.intro}
                        </p>
                      )}

                      <div className="mt-10 space-y-10">
                        {activeEntry.lesson.content.sections.map(
                          (section, index) => (
                            <section
                              key={section._id || index}
                              className="border-t border-[#1b1a17]/10 pt-7"
                            >
                              <p className="mb-4 text-xs font-medium uppercase tracking-[0.2em] text-neutral-400">
                                Section {String(index + 1).padStart(2, "0")}
                              </p>

                              {section.heading && (
                                <h3 className="font-serif text-2xl sm:text-3xl">
                                  {section.heading}
                                </h3>
                              )}

                              <div className="mt-4 whitespace-pre-wrap text-base leading-8 text-neutral-600">
                                {section.body}
                              </div>
                            </section>
                          ),
                        )}
                      </div>
                    </article>
                  )}

                  {activeEntry.lesson.type === "quiz" && (
                    <QuizPlayer
                      key={activeEntry.key}
                      courseId={courseId}
                      moduleId={activeEntry.module._id}
                      lessonId={activeEntry.lesson._id}
                      contentRevision={data!.revision}
                      title={activeEntry.lesson.title}
                      instructions={activeEntry.lesson.content.instructions}
                      questions={activeEntry.lesson.content.questions}
                      passingScore={activeEntry.lesson.content.passingScore}
                      timeLimitMinutes={
                        activeEntry.lesson.content.timeLimitMinutes
                      }
                      onCompleted={() => void markLessonComplete(activeEntry.key)}
                    />
                  )}
                </div>

                <div className="mt-8 border border-[#1b1a17]/10 bg-white p-4 sm:flex sm:items-center sm:justify-between sm:gap-5 sm:p-5">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-medium">
                      {completedLessonKeys.has(activeEntry.key) ? (
                        <CheckCircle2
                          className="size-5 fill-[#1b1a17] text-white"
                          aria-hidden
                        />
                      ) : (
                        <span
                          className="size-5 rounded-full border border-[#1b1a17]/30"
                          aria-hidden
                        />
                      )}
                      {completedLessonKeys.has(activeEntry.key)
                        ? "Lesson completed"
                        : "Finished this lesson?"}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-neutral-500">
                      {completedLessonKeys.has(activeEntry.key)
                        ? "Your progress is saved to your account."
                        : "Mark it complete to keep your course progress up to date."}
                    </p>
                    {completionError && (
                      <p role="alert" className="mt-2 text-xs text-red-700">
                        {completionError}
                      </p>
                    )}
                  </div>

                  {!completedLessonKeys.has(activeEntry.key) && (
                    <button
                      type="button"
                      disabled={completionSavingKey === activeEntry.key}
                      onClick={() => void markLessonComplete(activeEntry.key)}
                      className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 bg-[#1b1a17] px-5 text-sm font-medium text-white transition hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-50 sm:mt-0 sm:w-auto"
                    >
                      <CheckCircle2 className="size-4" aria-hidden />
                      {completionSavingKey === activeEntry.key
                        ? "Saving..."
                        : "Mark complete"}
                    </button>
                  )}
                </div>

                {/* LESSON NAVIGATION */}

                <div className="mt-10 flex items-center justify-between gap-4 border-t border-[#1b1a17]/15 pt-6">
                  <button
                    type="button"
                    disabled={!previousEntry}
                    onClick={() =>
                      previousEntry && selectLesson(previousEntry.key)
                    }
                    className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-neutral-700 transition hover:text-black disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <ArrowLeft className="size-4" />
                    <span>Previous lesson</span>
                  </button>

                  <button
                    type="button"
                    disabled={!nextEntry}
                    onClick={() => nextEntry && selectLesson(nextEntry.key)}
                    className="inline-flex min-h-11 items-center gap-2 bg-[#1b1a17] px-5 text-sm font-medium text-white transition hover:bg-neutral-700 disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <span>Next lesson</span>
                    <ArrowRight className="size-4" />
                  </button>
                </div>
              </>
            ) : (
              <div className="flex min-h-[420px] flex-col items-center justify-center border border-dashed border-[#1b1a17]/20 bg-white p-8 text-center">
                <BookOpen className="size-10 text-neutral-400" />

                <h2 className="mt-5 font-serif text-3xl">
                  Your classroom is being prepared.
                </h2>

                <p className="mt-3 max-w-md text-sm leading-relaxed text-neutral-500">
                  This published course currently has no lessons available.
                </p>
              </div>
            )}
          </section>

          {/* COURSE OUTLINE */}

          <aside
            id="learning-outline"
            className={
              outlineOpen ? "block" : "hidden lg:sticky lg:top-8 lg:block"
            }
          >
            <div className="border border-[#1b1a17]/10 bg-white">
              <div className="border-b border-[#1b1a17]/10 p-5 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-neutral-400">
                      Course outline
                    </p>

                    <h2 className="mt-2 font-serif text-2xl">
                      Your curriculum
                    </h2>
                  </div>

                  <div className="flex size-10 items-center justify-center bg-[#f1efe9]">
                    <BookOpen className="size-5" />
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between text-xs text-neutral-500">
                  <span>{data!.modules.length} modules</span>
                  <span>{totalLessons} lessons</span>
                </div>
              </div>

              <div className="max-h-[70vh] overflow-y-auto">
                {data!.modules.map((module, moduleIndex) => {
                  const expanded = !collapsedModules.has(module._id);

                  const activeModule = activeEntry?.module._id === module._id;

                  return (
                    <section
                      key={module._id}
                      className="border-b border-[#1b1a17]/10 last:border-b-0"
                    >
                      <button
                        type="button"
                        onClick={() => toggleModule(module._id)}
                        aria-expanded={expanded}
                        className={`flex min-h-[76px] w-full items-center justify-between gap-3 px-5 py-4 text-left transition hover:bg-[#f7f6f2] sm:px-6 ${
                          activeModule ? "bg-[#f7f6f2]" : ""
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-neutral-400">
                            Module {String(moduleIndex + 1).padStart(2, "0")}
                          </p>

                          <h3 className="mt-1.5 line-clamp-2 text-sm font-semibold">
                            {module.title}
                          </h3>

                          <p className="mt-1 text-xs text-neutral-400">
                            {module.lessons.length}{" "}
                            {module.lessons.length === 1 ? "lesson" : "lessons"}
                          </p>
                        </div>

                        <ChevronDown
                          className={`size-4 shrink-0 text-neutral-500 transition-transform ${
                            expanded ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      {expanded && (
                        <div className="pb-3">
                          {module.lessons.map((lesson) => {
                            const key = `${module._id}:${lesson._id}`;

                            const isActive = activeEntry?.key === key;

                            return (
                              <button
                                key={lesson._id}
                                type="button"
                                onClick={() => selectLesson(key)}
                                aria-current={isActive ? "step" : undefined}
                                className={`flex w-full items-start gap-3 px-5 py-3 text-left transition sm:px-6 ${
                                  isActive
                                    ? "border-l-2 border-[#1b1a17] bg-[#f1efe9]"
                                    : "border-l-2 border-transparent hover:bg-[#f7f6f2]"
                                }`}
                              >
                                <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center bg-[#f1efe9] text-neutral-600">
                                  <LessonIcon
                                    type={lesson.type}
                                    className="size-4"
                                  />
                                </div>

                                <div className="min-w-0 flex-1">
                                  <p
                                    className={`text-sm leading-snug ${
                                      isActive
                                        ? "font-semibold text-[#1b1a17]"
                                        : "text-neutral-700"
                                    }`}
                                  >
                                    {lesson.title}
                                  </p>

                                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-neutral-400">
                                    <span>{lessonTypeLabel(lesson.type)}</span>

                                    {lesson.estimatedMinutes !== null && (
                                      <>
                                        <span>·</span>
                                        <span>
                                          {formatDuration(
                                            lesson.estimatedMinutes,
                                          )}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </div>

                                {completedLessonKeys.has(key) && (
                                  <CheckCircle2
                                    className="mt-1 size-4 shrink-0 fill-[#1b1a17] text-white"
                                    aria-label="Completed lesson"
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>

              <div className="border-t border-[#1b1a17]/10 p-4">
                <p className="text-center text-[10px] uppercase tracking-[0.16em] text-neutral-400">
                  Course revision {data!.revision}
                </p>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
