"use client";

import * as React from "react";
import {
  Archive,
  ArrowLeft,
  Inbox,
  Loader2,
  Mail,
  MoreHorizontal,
  PanelLeft,
  Search,
  Send,
  SquarePen,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  type Audience,
  type EmailFolder,
  type EmailMessage,
  type Person,
  type Course,
  type EligibleStudent,
} from "@/lib/inbox/types";
import { inboxApi } from "@/lib/inbox/client";
import { conversationToEmail, courseFromApi, deliveryDetailToEmail, deliveryToEmail, sentAnnouncementToEmail, toPerson } from "@/lib/inbox/adapters";
import ContactSidebar, {
  AvatarMark,
  EmailRow,
  type AdminView,
} from "../ContactSidebar";

type StudentView = "inbox" | "unread" | "archived";

const ADMIN_VIEW_LABEL: Record<AdminView, string> = {
  inbox: "Inbox",
  sent: "Sent",
  all: "All",
};

function ReaderContent({
  email,
  student,
  onArchive,
  onRestore,
}: {
  email: EmailMessage;
  student?: boolean;
  onArchive?: () => void;
  onRestore?: () => void;
}) {
  const archived = email.folder === "archived";
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="shrink-0 border-b border-zinc-100 px-5 py-5 sm:px-8 sm:py-6">
        <h2 className="text-balance text-xl font-semibold tracking-tight text-zinc-950 sm:text-2xl">
          {email.subject}
        </h2>
      </div>
      <header className="flex shrink-0 items-start gap-3 border-b border-zinc-100 px-5 py-4 sm:px-8">
        <AvatarMark src={email?.src} person={email.sender} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-zinc-950">
            {email.sender.name}
          </p>
          <p className="truncate text-xs text-zinc-500">{email.sender.email}</p>
          <p className="mt-1 text-xs text-zinc-500">
            To {email.recipientLabel}
            {email.course ? ` · ${email.course.title}` : ""}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <time className="hidden text-xs text-zinc-500 sm:block">
            {new Date(email.sentAt).toLocaleString([], {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </time>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="More email actions"
          >
            <MoreHorizontal className="size-4" />
          </Button>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-7 sm:px-8 sm:py-8">
        {student && email.course && (
          <p className="mb-4 text-xs font-medium tracking-wide text-zinc-700">
            {email.course.title}
          </p>
        )}
        {email.thread?.length ? (
          <div className="mt-6 max-w-2xl divide-y divide-zinc-100">
            {email.thread.map((message) => (
              <article key={message.id} className="py-5 first:pt-0">
                <div className="mb-3 flex items-start gap-3">
                  <AvatarMark src={message.senderAvatar ?? ""} person={toPerson({ id: message.senderId, name: message.senderName, email: message.senderEmail, avatar: message.senderAvatar })} size="sm" />
                  <div className="min-w-0 flex-1"><p className="text-sm font-semibold text-zinc-900">{message.senderName}</p><p className="truncate text-xs text-zinc-500">{message.senderEmail}</p></div>
                  {message.createdAt && <time className="text-xs text-zinc-400">{new Date(message.createdAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</time>}
                </div>
                <h3 className="mb-2 text-sm font-semibold text-zinc-800">{message.subject || "(No subject)"}</h3>
                <p className="whitespace-pre-line text-[15px] leading-7 text-zinc-700">{message.body}</p>
              </article>
            ))}
          </div>
        ) : (
          <article className="mt-8 max-w-2xl space-y-5 text-[15px] leading-7 text-zinc-700">
            {email.body.map((paragraph, index) => <p key={index} className="whitespace-pre-line">{paragraph}</p>)}
          </article>
        )}
      </div>
      <footer className="flex shrink-0 items-center justify-end border-t border-zinc-100 px-5 py-3.5 sm:px-7">
        {student &&
          (archived ? (
            <Button type="button" variant="outline" onClick={onRestore}>
              <Undo2 className="size-4" />
              Restore
            </Button>
          ) : (
            <Button type="button" variant="outline" onClick={onArchive}>
              <Archive className="size-4" />
              Archive
            </Button>
          ))}
      </footer>
    </div>
  );
}

function ComposeSheet({
  open,
  onOpenChange,
  onSent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSent: (email: EmailMessage) => void;
}) {
  const [audience, setAudience] = React.useState<Audience>("administrator");
  const [recipientSearch, setRecipientSearch] = React.useState("");
  const [recipient, setRecipient] = React.useState<Person | undefined>();
  const [courseId, setCourseId] = React.useState("");
  const [studentIds, setStudentIds] = React.useState<string[]>([]);
  const [selectedStudents, setSelectedStudents] = React.useState<Map<string, EligibleStudent>>(new Map());
  const [choosingStudents, setChoosingStudents] = React.useState(false);
  const [courses, setCourses] = React.useState<Course[]>([]);
  const [people, setPeople] = React.useState<Person[]>([]);
  const [students, setStudents] = React.useState<EligibleStudent[]>([]);
  const [recipientCursor, setRecipientCursor] = React.useState<string | null>(null);
  const [recipientHasMore, setRecipientHasMore] = React.useState(false);
  const [searching, setSearching] = React.useState(false);
  const [formError, setFormError] = React.useState("");
  const [subject, setSubject] = React.useState("");
  const [body, setBody] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const sendingRef = React.useRef(false);
  const [confirming, setConfirming] = React.useState(false);
  const course = courses.find((item) => item.id === courseId);
  const recipientCount =
    audience === "course"
      ? choosingStudents ? studentIds.length : course?.eligibleCount || 0
      : recipient
        ? 1
        : 0;
  const valid = Boolean(
    subject.trim() &&
    body.trim() &&
    (audience === "administrator" ? recipient : course && recipientCount),
  );
  const reset = () => {
    setAudience("administrator");
    setRecipientSearch("");
    setRecipient(undefined);
    setCourseId("");
    setStudentIds([]);
    setSelectedStudents(new Map());
    setChoosingStudents(false);
    setSubject("");
    setBody("");
    setConfirming(false);
    setFormError("");
  };

  React.useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void inboxApi.courses(controller.signal).then((rows) => setCourses(rows.map(courseFromApi))).catch((error: unknown) => {
      if (!controller.signal.aborted) setFormError(error instanceof Error ? error.message : "Unable to load courses.");
    });
    return () => controller.abort();
  }, [open]);

  React.useEffect(() => {
    if (!open || audience !== "administrator" || recipient) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      void inboxApi.adminRecipients({ search: recipientSearch, signal: controller.signal }).then((page) => {
        setPeople(page.items.map(toPerson));
        setRecipientCursor(page.pagination.nextCursor);
        setRecipientHasMore(page.pagination.hasMore);
      }).catch((error: unknown) => {
        if (!controller.signal.aborted) setFormError(error instanceof Error ? error.message : "Unable to search administrators.");
      }).finally(() => { if (!controller.signal.aborted) setSearching(false); });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [open, audience, recipient, recipientSearch]);

  React.useEffect(() => {
    if (!open || audience !== "course" || !courseId || !choosingStudents) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      void inboxApi.students({ courseId, search: recipientSearch, signal: controller.signal }).then((page) => {
        setStudents(page.items);
        setRecipientCursor(page.pagination.nextCursor);
        setRecipientHasMore(page.pagination.hasMore);
      }).catch((error: unknown) => {
        if (!controller.signal.aborted) setFormError(error instanceof Error ? error.message : "Unable to search students.");
      }).finally(() => { if (!controller.signal.aborted) setSearching(false); });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [open, audience, courseId, choosingStudents, recipientSearch]);
  const submit = async () => {
    if (!valid || sending || sendingRef.current) return;
    if (audience === "course" && !confirming) {
      setConfirming(true);
      return;
    }
    sendingRef.current = true;
    setSending(true);
    try {
      let item: EmailMessage;
      if (audience === "administrator" && recipient) {
        const result = await inboxApi.sendPrivate({ recipientId: recipient.id, subject, body });
        item = {
          id: result.conversation.id, conversationId: result.conversation.id, folder: "inbox", sender: recipient,
          src: recipient.src, recipientLabel: "You", audience: "administrator", subject,
          preview: result.sentMessage.body.replace(/\s+/g, " ").slice(0, 120), body: result.sentMessage.body.split(/\n\s*\n/), sentAt: result.sentMessage.createdAt, isRead: true,
        };
      } else if (audience === "course" && course) {
        const result = await inboxApi.sendAnnouncement({
          courseId,
          recipientType: choosingStudents ? "selected_course_students" : "all_course_students",
          ...(choosingStudents ? { selectedStudentIds: studentIds } : {}),
          subject,
          body,
        });
        const sent = await inboxApi.sentAnnouncements();
        const created = sent.items.find((row) => row.id === result.announcement.id) ?? {
          ...result.announcement, body, preview: body.replace(/\s+/g, " ").slice(0, 180),
        };
        item = sentAnnouncementToEmail(created);
      } else return;
      onSent(item);
      toast.success(
        audience === "course"
          ? `Announcement sent to ${item.recipientCount} students`
          : `Email sent to ${recipient?.name}`,
      );
      reset();
      onOpenChange(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : "We could not send this email.";
      setFormError(message);
      toast.error(message);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!sending) {
          onOpenChange(next);
          if (!next) setConfirming(false);
        }
      }}
    >
      <SheetContent
        side="right"
        className="h-[100dvh] w-full max-w-none gap-0 p-0 sm:w-[min(680px,92vw)] sm:max-w-none"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-zinc-100 px-5 py-4">
          <div>
            <SheetTitle className="text-base font-semibold">
              New email
            </SheetTitle>
            <SheetDescription className="mt-0.5">
              Send an internal note or course announcement.
            </SheetDescription>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={() => onOpenChange(false)}
            aria-label="Close compose"
          >
            <X className="size-4" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-7">
          <div className="grid grid-cols-2 gap-2 rounded-lg bg-zinc-100 p-1">
            <button
              type="button"
              onClick={() => {
                setAudience("administrator");
                setConfirming(false);
              }}
              className={cn(
                "rounded-md px-3 py-2 text-sm font-medium transition",
                audience === "administrator"
                  ? "bg-white text-zinc-950 shadow-sm"
                  : "text-zinc-500",
              )}
            >
              Administrator
            </button>
            <button
              type="button"
              onClick={() => {
                setAudience("course");
                setConfirming(false);
              }}
              className={cn(
                "rounded-md px-3 py-2 text-sm font-medium transition",
                audience === "course"
                  ? "bg-white text-zinc-950 shadow-sm"
                  : "text-zinc-500",
              )}
            >
              Course announcement
            </button>
          </div>
          <div className="mt-6 space-y-5">
            <div>
              <label className="text-sm font-medium text-zinc-800">To</label>
              {audience === "course" ? (
                <div className="mt-2">
                  <select
                    value={courseId}
                    onChange={(event) => {
                      setCourseId(event.target.value);
                      setStudentIds([]);
                      setSelectedStudents(new Map());
                      setChoosingStudents(false);
                      setConfirming(false);
                    }}
                    className="h-10 w-full rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-zinc-500"
                  >
                    <option value="">Choose a published course</option>
                    {courses.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title} · {item.eligibleCount} students
                      </option>
                    ))}
                  </select>
                  {course && (
                    <p className="mt-2 text-xs text-zinc-500">
                      {choosingStudents
                        ? `Selected students · ${studentIds.length} recipients`
                        : `All eligible students · ${course.eligibleCount} recipients`}
                    </p>
                  )}
                </div>
              ) : (
                <div className="mt-2">
                  {recipient ? (
                    <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <AvatarMark src={recipient?.src} person={recipient} size="sm" />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">
                            {recipient.name}
                          </span>
                          <span className="block truncate text-xs text-zinc-500">
                            {recipient.email}
                          </span>
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        onClick={() => setRecipient(undefined)}
                        aria-label="Remove recipient"
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                  ) : (
                    <>
                      <Input
                        value={recipientSearch}
                        onChange={(event) =>
                          setRecipientSearch(event.target.value)
                        }
                        placeholder="Search administrators"
                        className="h-10"
                      />{" "}
                      <div className="mt-2 max-h-44 overflow-y-auto rounded-lg border border-zinc-200">
                        {people.map((person) => (
                          <button
                            key={person.id}
                            type="button"
                            onClick={() => {
                              setRecipient(person);
                              setRecipientSearch("");
                            }}
                            className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-zinc-50"
                          >
                            <AvatarMark src={person?.src} person={person} size="sm" />
                            <span className="min-w-0">
                              <span className="block truncate text-sm font-medium">
                                {person.name}
                              </span>
                              <span className="block truncate text-xs text-zinc-500">
                                {person.email}
                              </span>
                            </span>
                          </button>
                        ))}
                        {recipientHasMore && <button type="button" className="w-full border-t px-3 py-2 text-sm text-zinc-600" onClick={() => { const controller = new AbortController(); void inboxApi.adminRecipients({ search: recipientSearch, cursor: recipientCursor ?? undefined, signal: controller.signal }).then((page) => { setPeople((items) => [...items, ...page.items.map(toPerson)]); setRecipientCursor(page.pagination.nextCursor); setRecipientHasMore(page.pagination.hasMore); }).catch((error: unknown) => setFormError(error instanceof Error ? error.message : "Unable to load more administrators.")); }}>Load more</button>}
                        {searching && <p className="px-3 py-2 text-xs text-zinc-500">Searching…</p>}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
            {audience === "course" && course && (
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-sm font-medium text-zinc-800">
                    Recipients
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setChoosingStudents((value) => !value);
                      setStudentIds([]);
                      setSelectedStudents(new Map());
                      setRecipientSearch("");
                    }}
                    className="text-xs font-medium text-zinc-700"
                  >
                    {choosingStudents
                      ? "Send to all instead"
                      : "Choose specific students"}
                  </button>
                </div>
                {choosingStudents && (
                  <div className="mt-2">
                    <Input value={recipientSearch} onChange={(event) => setRecipientSearch(event.target.value)} placeholder="Search eligible students" className="h-10" />
                    {selectedStudents.size > 0 && <div className="my-2 flex flex-wrap gap-1.5">{Array.from(selectedStudents.values()).map((person) => <button key={person.id} type="button" onClick={() => { setStudentIds((ids) => ids.filter((id) => id !== person.id)); setSelectedStudents((current) => { const next = new Map(current); next.delete(person.id); return next; }); }} className="rounded-full bg-zinc-100 px-2.5 py-1 text-xs text-zinc-700">{person.name} ×</button>)}</div>}
                    <div className="max-h-48 overflow-y-auto rounded-lg border border-zinc-200">
                    {students.map((person) => (
                      <label
                        key={person.id}
                        className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-zinc-50"
                      >
                        <Checkbox
                          checked={studentIds.includes(person.id)}
                          onCheckedChange={(checked) =>
                            {
                              setStudentIds((ids) => checked ? [...new Set([...ids, person.id])] : ids.filter((id) => id !== person.id));
                              setSelectedStudents((current) => { const next = new Map(current); if (checked) next.set(person.id, person); else next.delete(person.id); return next; });
                            }
                          }
                        />
                        <AvatarMark src={toPerson(person).src} person={toPerson(person)} size="sm" />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">
                            {person.name}
                          </span>
                          <span className="block truncate text-xs text-zinc-500">
                            {person.email}
                          </span>
                        </span>
                      </label>
                    ))}
                    {!students.length && !searching && <p className="px-3 py-4 text-sm text-zinc-500">No eligible students found.</p>}
                    {recipientHasMore && <button type="button" className="w-full border-t px-3 py-2 text-sm text-zinc-600" onClick={() => { const controller = new AbortController(); void inboxApi.students({ courseId, search: recipientSearch, cursor: recipientCursor ?? undefined, signal: controller.signal }).then((page) => { setStudents((items) => [...items, ...page.items]); setRecipientCursor(page.pagination.nextCursor); setRecipientHasMore(page.pagination.hasMore); }).catch((error: unknown) => setFormError(error instanceof Error ? error.message : "Unable to load more students.")); }}>Load more students</button>}
                    </div>
                  </div>
                )}
              </div>
            )}
            <div>
              <label
                htmlFor="email-subject"
                className="text-sm font-medium text-zinc-800"
              >
                Subject
              </label>
              <Input
                id="email-subject"
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
                placeholder="A clear, helpful subject"
                className="mt-2 h-10"
              />
            </div>
            {formError && <p role="alert" className="text-sm text-red-600">{formError}</p>}
            <div>
              <label
                htmlFor="email-body"
                className="text-sm font-medium text-zinc-800"
              >
                Message
              </label>
              <Textarea
                id="email-body"
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder="Write your email here. Use a blank line for a new paragraph."
                className="mt-2 min-h-52 resize-y leading-6"
              />
            </div>
            {confirming && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-900">
                You are about to send this announcement to{" "}
                <strong>{recipientCount} students</strong>. Press Send again to
                confirm.
              </div>
            )}
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-between border-t border-zinc-100 bg-white px-5 py-4 sm:px-7">
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              reset();
              onOpenChange(false);
            }}
            disabled={sending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => void submit()}
            disabled={!valid || sending}
          >
            {sending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Send className="size-4" />
            )}
            {confirming ? "Confirm & send" : "Send"}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function AdminInbox() {
  const [emails, setEmails] = React.useState<EmailMessage[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState("");
  const [readerLoading, setReaderLoading] = React.useState(false);
  const [view, setView] = React.useState<AdminView>("inbox");
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState<EmailMessage | null>(null);
  const [composeOpen, setComposeOpen] = React.useState(false);
  const [sidebarOpen, setSidebarOpen] = React.useState(false);

  const refresh = React.useCallback(async () => {
    const controller = new AbortController();
    try {
      const [conversations, sent] = await Promise.all([
        inboxApi.conversations(controller.signal),
        inboxApi.sentAnnouncements({ signal: controller.signal }),
      ]);
      setEmails([...conversations.map(conversationToEmail).filter((item): item is EmailMessage => Boolean(item)), ...sent.items.map(sentAnnouncementToEmail)]);
      setLoadError("");
    } catch (error) {
      if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : "Unable to load inbox.");
    } finally { if (!controller.signal.aborted) setLoading(false); }
    return () => controller.abort();
  }, []);

  React.useEffect(() => { void Promise.resolve().then(() => refresh()); }, [refresh]);

  const displayed = emails.filter(
    (email) =>
      (view === "all" || email.folder === view) &&
      `${email.sender.name} ${email.recipientLabel} ${email.subject} ${email.preview}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );

  const open = async (email: EmailMessage) => {
    const next = !email.isRead ? { ...email, isRead: true } : email;
    setActive(next);
    setReaderLoading(true);
    setSidebarOpen(false);
    if (email.conversationId) {
      try {
        const detail = await inboxApi.conversation(email.conversationId);
        const latest = detail.messages[detail.messages.length - 1];
        if (latest) setActive((current) => current?.id === email.id ? { ...next, thread: detail.messages, subject: latest.subject || "(No subject)", sender: toPerson({ id: latest.senderId, name: latest.senderName, email: latest.senderEmail, avatar: latest.senderAvatar }), src: latest.senderAvatar ?? "", preview: latest.body.replace(/\s+/g, " ").slice(0, 120), body: latest.body.split(/\n\s*\n/), sentAt: latest.createdAt ?? next.sentAt } : current);
        await inboxApi.markConversationRead(email.conversationId);
        setEmails((all) => all.map((item) => item.id === email.id ? { ...item, isRead: true } : item));
        await refresh();
        setActive((current) => current && current.conversationId === email.conversationId ? { ...current, isRead: true } : current);
      } catch (error) { toast.error(error instanceof Error ? error.message : "Unable to open this conversation."); }
    }
    setReaderLoading(false);
  };

  const sidebarProps = {
    emails,
    displayed,
    view,
    query,
    active,
    setView,
    setQuery,
    setComposeOpen,
    open,
    loading,
    error: loadError,
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden lg:flex-row">
      {/* Desktop sidebar — inline, fixed width, full height */}
      <div className="hidden h-full min-h-0 lg:flex lg:w-[360px] lg:shrink-0">
        <ContactSidebar {...sidebarProps} />
      </div>

      {/* Mobile sidebar — Sheet */}
      <Sheet open={sidebarOpen} onOpenChange={setSidebarOpen}>
        <SheetContent
          side="left"
          showCloseButton={false}
          className="w-[88vw] max-w-sm gap-0 p-0 lg:hidden"
        >
          <SheetTitle className="sr-only">Contacts</SheetTitle>
          <ContactSidebar {...sidebarProps} withBorder={false} />
        </SheetContent>
      </Sheet>

      {/* Reader column */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {/* Mobile top bar */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 lg:hidden">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="flex h-9 items-center gap-2 rounded-md px-2 text-[15px] font-semibold text-zinc-950 outline-none transition-colors duration-100 hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500"
          >
            <PanelLeft size={17} strokeWidth={1.8} className="text-zinc-500" />
            {ADMIN_VIEW_LABEL[view]}
          </button>
          <Button
            type="button"
            size="icon-sm"
            onClick={() => setComposeOpen(true)}
            aria-label="Compose email"
          >
            <SquarePen className="size-4" />
          </Button>
        </div>

        {active ? readerLoading ? (
          <div className="flex flex-1 items-center justify-center text-sm text-zinc-500"><Loader2 className="mr-2 size-4 animate-spin" />Loading message…</div>
        ) : (
          <ReaderContent email={active} />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
            <Mail className="size-6 text-zinc-300" />
            <p className="text-sm font-medium text-zinc-700">
              Select an email to read it
            </p>
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="text-sm font-medium text-zinc-700 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-zinc-500 lg:hidden"
            >
              View messages
            </button>
          </div>
        )}
      </div>

      <ComposeSheet
        open={composeOpen}
        onOpenChange={setComposeOpen}
        onSent={(email) => {
          void refresh();
          setEmails((all) => [email, ...all.filter((item) => item.id !== email.id)]);
          setView(email.audience === "course" ? "sent" : "inbox");
        }}
      />
    </div>
  );
}

export function StudentInbox() {
  const [emails, setEmails] = React.useState<EmailMessage[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [readerLoading, setReaderLoading] = React.useState(false);
  const [loadError, setLoadError] = React.useState("");
  const [unreadCount, setUnreadCount] = React.useState(0);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [hasMore, setHasMore] = React.useState(false);
  const [view, setView] = React.useState<StudentView>("inbox");
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState<EmailMessage | null>(null);
  React.useEffect(() => {
    const controller = new AbortController();
    void Promise.resolve().then(() => {
      if (controller.signal.aborted) return null;
      setLoading(true);
      setLoadError("");
      return inboxApi.studentDeliveries({ folder: view === "unread" ? "unread" : view, signal: controller.signal });
    }).then((page) => {
      if (!page) return;
      setEmails(page.deliveries.map(deliveryToEmail));
      setUnreadCount(page.unreadCount);
      setNextCursor(page.pagination.nextCursor);
      setHasMore(page.pagination.hasMore);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : "Unable to load your inbox.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [view]);
  const displayed = emails.filter(
    (email) =>
      (view === "unread"
        ? email.folder === "inbox" && !email.isRead
        : email.folder === view) &&
      `${email.sender.name} ${email.course?.title ?? ""} ${email.subject} ${email.preview}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const open = async (email: EmailMessage) => {
    const next = !email.isRead ? { ...email, isRead: true } : email;
    setActive(next);
    setReaderLoading(true);
    if (!email.isRead) {
      setEmails((all) => all.map((item) => item.id === email.id ? next : item));
      setUnreadCount((count) => Math.max(0, count - 1));
    }
    try {
      const detail = await inboxApi.studentDelivery(email.id);
      setActive((current) => current?.id === email.id ? deliveryDetailToEmail(detail, next) : current);
      setEmails((all) => all.map((item) => item.id === email.id ? deliveryDetailToEmail(detail, next) : item));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to open this announcement.");
      if (!email.isRead) {
        setEmails((all) => all.map((item) => item.id === email.id ? email : item));
        setUnreadCount((count) => count + 1);
      }
    } finally { setReaderLoading(false); }
  };
  const move = async (folder: EmailFolder) => {
    if (!active) return;
    const next = { ...active, folder };
    setEmails((all) => all.map((item) => (item.id === next.id ? next : item)));
    setActive(null);
    try {
      await inboxApi.updateStudentDelivery(next.id, folder === "archived" ? "archive" : "unarchive");
      setEmails((all) => all.filter((item) => view === "archived" ? item.folder === "archived" : item.folder !== "archived"));
      toast.success(folder === "archived" ? "Email archived" : "Email restored to inbox");
    } catch (error) {
      setEmails((all) => all.map((item) => item.id === next.id ? active : item));
      setActive(active);
      toast.error(error instanceof Error ? error.message : "Unable to update this announcement.");
    }
  };

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await inboxApi.studentDeliveries({ folder: view === "unread" ? "unread" : view, cursor: nextCursor });
      setEmails((all) => [...all, ...page.deliveries.map(deliveryToEmail)]);
      setNextCursor(page.pagination.nextCursor);
      setHasMore(page.pagination.hasMore);
    } catch (error) { toast.error(error instanceof Error ? error.message : "Unable to load more messages."); }
    finally { setLoadingMore(false); }
  };
  return (
    <main className="mx-auto w-full max-w-7xl px-4 pb-10 sm:px-8 lg:px-12">
      <div className="border-b pb-5 pt-1">
        <p className="text-xs font-medium uppercase tracking-[0.16em] text-zinc-700">
          Messages
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-950">
          Inbox
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Updates from your CrestInEnglish instructors.
        </p>
      </div>
      <section className="mt-6 flex min-h-[min(680px,calc(100dvh-17rem))] overflow-hidden bg-white">
        <div
          className={cn(
            "w-full flex-col border-r border-zinc-200 lg:flex lg:w-[350px] lg:shrink-0",
            active ? "hidden" : "flex",
          )}
        >
          <div className="border-b border-zinc-100 p-4">
            <div className="relative max-w-md">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search announcements"
                className="h-9 border-zinc-200 bg-zinc-50 pl-9 text-sm shadow-none"
              />
            </div>
            <div className="mt-3 flex gap-1">
              {(["inbox", "unread", "archived"] as StudentView[]).map(
                (item) => (
                  <button
                    type="button"
                    key={item}
                    onClick={() => setView(item)}
                    className={cn(
                      "rounded-md px-2.5 py-1.5 text-xs font-medium capitalize",
                      view === item
                        ? "bg-zinc-900 text-white"
                        : "text-zinc-500 hover:bg-zinc-100",
                    )}
                  >
                  {item}{item === "unread" && unreadCount > 0 ? <span className="ml-1 tabular-nums">{unreadCount}</span> : null}
                  </button>
                ),
              )}
            </div>
          </div>
          {unreadCount > 0 && <p className="sr-only">{unreadCount} unread messages</p>}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {loading && <div className="flex items-center justify-center py-12 text-sm text-zinc-500"><Loader2 className="mr-2 size-4 animate-spin" />Loading messages…</div>}
            {loadError && <p role="alert" className="p-4 text-sm text-red-600">{loadError}</p>}
            {!loading && !loadError && displayed.length ? (
              displayed.map((email) => (
                <EmailRow
                  key={email.id}
                  email={email}
                  active={active?.id === email.id}
                  student
                  onOpen={() => open(email)}
                />
              ))
            ) : !loading && !loadError ? (
              <Empty
                text={
                  query
                    ? "No announcements match this search."
                    : view === "archived"
                      ? "Your archived announcements will appear here."
                      : "You are all caught up."
                }
              />
            ) : null}
            {hasMore && !loading && <button type="button" onClick={() => void loadMore()} disabled={loadingMore} className="w-full border-b px-4 py-3 text-sm text-zinc-600">{loadingMore ? "Loading…" : "Load more"}</button>}
          </div>
        </div>
        <div
          className={cn("min-w-0 flex-1", active ? "flex" : "hidden lg:flex")}
        >
          {active ? readerLoading ? (
            <div className="flex flex-1 items-center justify-center text-sm text-zinc-500"><Loader2 className="mr-2 size-4 animate-spin" />Loading announcement…</div>
          ) : (
            <div className="flex min-h-0 w-full flex-col">
              <button
                type="button"
                onClick={() => setActive(null)}
                className="flex h-12 shrink-0 items-center gap-2 border-b border-zinc-100 px-4 text-sm font-medium text-zinc-600 lg:hidden"
              >
                <ArrowLeft className="size-4" />
                Back to inbox
              </button>
              <ReaderContent
                email={active}
                student
                onArchive={() => move("archived")}
                onRestore={() => move("inbox")}
              />
            </div>
          ) : (
            <div className="hidden flex-1 items-center justify-center lg:flex">
              <div className="max-w-sm text-center">
                <Mail className="mx-auto size-6 text-zinc-300" />
                <p className="mt-3 text-sm font-medium text-zinc-700">
                  Select an announcement to read
                </p>
                <p className="mt-1 text-sm text-zinc-500">
                  Your course updates appear here.
                </p>
              </div>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="flex min-h-64 flex-col items-center justify-center px-6 text-center">
      <Inbox className="size-6 text-zinc-300" />
      <p className="mt-3 text-sm font-medium text-zinc-700">{text}</p>
    </div>
  );
}
