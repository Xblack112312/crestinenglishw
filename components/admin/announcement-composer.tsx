"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, Loader2, Search, Send, Users, X } from "lucide-react";
import { toast } from "sonner";

import { adminApi } from "@/lib/messaging/demo-data";
import type { AnnouncementCourse, SentAnnouncement, StudentSummary } from "@/types/messaging";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";

const SUBJECT_MAX = 120;
const BODY_MAX = 2000;

interface AnnouncementComposerProps {
  onSent: (announcement: SentAnnouncement) => void;
}

export function AnnouncementComposer({ onSent }: AnnouncementComposerProps) {
  const [courses, setCourses] = React.useState<AnnouncementCourse[] | null>(null);
  const [courseId, setCourseId] = React.useState<string | null>(null);

  const [audienceMode, setAudienceMode] = React.useState<"all" | "selected">("all");
  const [selectedStudents, setSelectedStudents] = React.useState<Map<string, StudentSummary>>(new Map());

  const [subject, setSubject] = React.useState("");
  const [body, setBody] = React.useState("");

  const [reviewing, setReviewing] = React.useState(false);
  const [sending, setSending] = React.useState(false);

  const selectedCourse = courses?.find((c) => c.id === courseId) ?? null;

  React.useEffect(() => {
    adminApi.getCourses().then((list) => {
      setCourses(list);
      setCourseId((prev) => prev ?? list[0]?.id ?? null);
    });
  }, []);

  // Changing course invalidates any per-course student selection.
  function handleCourseChange(id: string) {
    setCourseId(id);
    setSelectedStudents(new Map());
  }

  const recipientCount =
    audienceMode === "all" ? selectedCourse?.eligibleStudentCount ?? 0 : selectedStudents.size;

  const subjectError = subject.length === 0 ? null : subject.length > SUBJECT_MAX ? "Subject is too long." : null;
  const bodyError = body.trim().length === 0 ? null : body.length > BODY_MAX ? "Message is too long." : null;

  const canReview =
    !!courseId &&
    subject.trim().length > 0 &&
    body.trim().length > 0 &&
    !subjectError &&
    !bodyError &&
    recipientCount > 0;

  async function handleConfirmSend() {
    if (!courseId) return;
    setSending(true);
    try {
      const announcement = await adminApi.sendAnnouncement({
        courseId,
        subject: subject.trim(),
        body: body.trim(),
        audience:
          audienceMode === "all" ? { mode: "all" } : { mode: "selected", studentIds: [...selectedStudents.keys()] },
      });
      onSent(announcement);
      toast.success("Announcement sent", {
        description: `Delivered to ${announcement.recipientCount} ${announcement.recipientCount === 1 ? "student" : "students"}.`,
      });
      setSubject("");
      setBody("");
      setSelectedStudents(new Map());
      setAudienceMode("all");
      setReviewing(false);
    } catch {
      toast.error("Couldn't send announcement", { description: "Please try again." });
      // Content is intentionally preserved so nothing is lost on failure.
    } finally {
      setSending(false);
    }
  }

  if (reviewing && selectedCourse) {
    return (
      <div className="mx-auto flex max-w-xl flex-col gap-6 py-2">
        <div>
          <h3 className="text-[15px] font-semibold text-zinc-900">Review before sending</h3>
          <p className="mt-0.5 text-[13px] text-zinc-500">Double-check the audience — this can&apos;t be recalled.</p>
        </div>

        <dl className="divide-y divide-zinc-100 rounded-xl border border-zinc-200">
          <Row label="Course" value={selectedCourse.name} />
          <Row label="Audience" value={audienceMode === "all" ? "All eligible students" : "Selected students only"} />
          <Row label="Recipients" value={`${recipientCount} ${recipientCount === 1 ? "student" : "students"}`} />
          <Row label="Subject" value={subject} />
        </dl>

        <div>
          <p className="mb-1.5 text-[12px] font-medium uppercase tracking-wide text-zinc-400">Message</p>
          <p className="whitespace-pre-wrap rounded-xl bg-zinc-50 px-4 py-3 text-[14px] leading-relaxed text-zinc-700">
            {body}
          </p>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <Button variant="outline" onClick={() => setReviewing(false)} disabled={sending} className="flex-1">
            <ChevronLeft className="h-4 w-4" />
            Back to edit
          </Button>
          <Button onClick={handleConfirmSend} disabled={sending} className="flex-1">
            {sending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Sending…
              </>
            ) : (
              <>
                <Send className="h-4 w-4" /> Send announcement
              </>
            )}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-7 py-2">
      {/* 1. Course selection */}
      <section>
        <h3 className="mb-3 text-[13px] font-medium text-zinc-500">Course</h3>
        {!courses ? (
          <div className="grid gap-2">
            <Skeleton className="h-14 w-full rounded-xl" />
            <Skeleton className="h-14 w-full rounded-xl" />
          </div>
        ) : (
          <div className="grid gap-2">
            {courses.map((course) => {
              const active = course.id === courseId;
              return (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => handleCourseChange(course.id)}
                  className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left transition-colors duration-150 ${
                    active ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-200 hover:border-zinc-300"
                  }`}
                >
                  <span className="text-[14px] font-medium">{course.name}</span>
                  <span className={`text-[12.5px] ${active ? "text-zinc-300" : "text-zinc-500"}`}>
                    {course.eligibleStudentCount} eligible
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Recipients */}
      <section>
        <h3 className="mb-3 text-[13px] font-medium text-zinc-500">Recipients</h3>
        <div className="mb-3 inline-flex rounded-lg bg-zinc-100 p-1">
          {(["all", "selected"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setAudienceMode(mode)}
              className={`rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors duration-150 ${
                audienceMode === mode ? "bg-white text-zinc-900 shadow-sm" : "text-zinc-500 hover:text-zinc-700"
              }`}
            >
              {mode === "all" ? "All eligible students" : "Selected students"}
            </button>
          ))}
        </div>

        {audienceMode === "all" ? (
          <p className="rounded-xl bg-zinc-50 px-4 py-3 text-[13px] text-zinc-600">
            Will be sent to all <strong>{selectedCourse?.eligibleStudentCount ?? 0}</strong> students currently
            eligible for {selectedCourse?.name ?? "this course"}. Eligibility is re-checked at send time.
          </p>
        ) : courseId ? (
          <StudentPicker
            courseId={courseId}
            selected={selectedStudents}
            onChangeSelected={setSelectedStudents}
          />
        ) : null}
      </section>

      {/* 3. Content */}
      <section className="flex flex-col gap-4">
        <h3 className="text-[13px] font-medium text-zinc-500">Message</h3>
        <div>
          <Input
            value={subject}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setSubject(e.target.value.slice(0, SUBJECT_MAX + 20))}
            placeholder="Subject"
            className="h-11 rounded-xl border-zinc-200 text-[14px]"
          />
          <div className="mt-1 flex justify-end">
            <span className={`text-[12px] ${subjectError ? "text-red-500" : "text-zinc-400"}`}>
              {subject.length}/{SUBJECT_MAX}
            </span>
          </div>
        </div>
        <div>
          <Textarea
            value={body}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setBody(e.target.value.slice(0, BODY_MAX + 100))}
            placeholder="Write the announcement…"
            rows={6}
            className="resize-none rounded-xl border-zinc-200 text-[14px] leading-relaxed"
          />
          <div className="mt-1 flex justify-end">
            <span className={`text-[12px] ${bodyError ? "text-red-500" : "text-zinc-400"}`}>
              {body.length}/{BODY_MAX}
            </span>
          </div>
        </div>
      </section>

      <Button onClick={() => setReviewing(true)} disabled={!canReview} className="h-11 w-full rounded-xl">
        Review &amp; send
        {recipientCount > 0 ? ` to ${recipientCount} ${recipientCount === 1 ? "student" : "students"}` : ""}
      </Button>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <dt className="text-[13px] text-zinc-500">{label}</dt>
      <dd className="truncate text-[13px] font-medium text-zinc-900">{value}</dd>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Searchable, paginated student picker
// ---------------------------------------------------------------------------

function StudentPicker({
  courseId,
  selected,
  onChangeSelected,
}: {
  courseId: string;
  selected: Map<string, StudentSummary>;
  onChangeSelected: (next: Map<string, StudentSummary>) => void;
}) {
  const [query, setQuery] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [loading, setLoading] = React.useState(true);
  const [results, setResults] = React.useState<StudentSummary[]>([]);
  const [totalCount, setTotalCount] = React.useState(0);
  const [hasMore, setHasMore] = React.useState(false);

  // Reset pagination (never the selection) when the search term changes.
  React.useEffect(() => {
      React.startTransition(() => setPage(1));
  }, [query, courseId]);

  React.useEffect(() => {
    let cancelled = false;
    React.startTransition(() => setLoading(true));
    adminApi.searchStudents(courseId, query, page).then((res) => {
      if (cancelled) return;
      setResults(res.students);
      setTotalCount(res.totalCount);
      setHasMore(res.hasMore);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [courseId, query, page]);

  function toggle(student: StudentSummary) {
    const next = new Map(selected);
    if (next.has(student.id)) next.delete(student.id);
    else next.set(student.id, student);
    onChangeSelected(next);
  }

  function remove(id: string) {
    const next = new Map(selected);
    next.delete(id);
    onChangeSelected(next);
  }

  return (
    <div className="flex flex-col gap-3">
      {selected.size > 0 ? (
        <div className="flex flex-wrap gap-1.5 rounded-xl bg-zinc-50 p-2.5">
          <span className="flex items-center gap-1 px-1 text-[12px] font-medium text-zinc-500">
            <Users className="h-3.5 w-3.5" /> {selected.size} selected
          </span>
          {[...selected.values()].map((s) => (
            <span
              key={s.id}
              className="flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-[12.5px] text-zinc-700 shadow-sm"
            >
              {s.name}
              <button
                type="button"
                onClick={() => remove(s.id)}
                aria-label={`Remove ${s.name}`}
                className="text-zinc-400 hover:text-zinc-700"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
        <Input
          value={query}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value)}
          placeholder="Search students by name or email…"
          className="h-10 rounded-xl border-zinc-200 pl-9 text-[13.5px]"
        />
      </div>

      <div className="max-h-64 overflow-y-auto rounded-xl border border-zinc-200">
        {loading ? (
          <div className="space-y-2 p-3">
            <Skeleton className="h-9 w-full rounded-lg" />
            <Skeleton className="h-9 w-full rounded-lg" />
            <Skeleton className="h-9 w-full rounded-lg" />
          </div>
        ) : results.length === 0 ? (
          <p className="px-4 py-6 text-center text-[13px] text-zinc-400">No students match &quot;{query}&quot;.</p>
        ) : (
          <ul className="divide-y divide-zinc-100">
            {results.map((student) => {
              const checked = selected.has(student.id);
              return (
                <li key={student.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-zinc-50">
                    <Checkbox checked={checked} onCheckedChange={() => toggle(student)} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-medium text-zinc-800">{student.name}</p>
                      <p className="truncate text-[12px] text-zinc-500">{student.email}</p>
                    </div>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {totalCount > 0 ? (
        <div className="flex items-center justify-between text-[12.5px] text-zinc-500">
          <span>{totalCount} matching students</span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="w-8 text-center">{page}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              disabled={!hasMore}
              onClick={() => setPage((p) => p + 1)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
