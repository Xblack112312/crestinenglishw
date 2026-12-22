"use client";

/**
 * ContactSidebar — Admin Inbox contacts / email-list sidebar.
 *
 * Presentational: AdminInbox owns filtering, selection, and compose state.
 * `EmailRow` and `AvatarMark` live here (moved out of admin-inbox.tsx,
 * unchanged) so both files share one implementation. Import them back with:
 *
 *   import ContactSidebar, { AvatarMark, EmailRow, type AdminView } from "../ContactSidebar";
 *
 * SIZING: this component fills its container (`h-full w-full`) rather than
 * setting its own width — the caller decides width, since on desktop that's
 * a fixed inline column and on mobile/tablet it's whatever a Sheet panel is
 * sized to. `withBorder` controls the right-hand divider line; pass `false`
 * when rendering inside a Sheet (the sheet's own edge already separates it).
 *
 * ADJUST ME: the type import two lines down assumes `mock-email-service`
 * sits in a folder called "inbox" one level below the admin-inbox file
 * (inferred, not confirmed) — point it at the real path if it differs.
 */

import { useId, type ReactNode } from "react";
import {
  Inbox as InboxIcon,
  Mail,
  MailX,
  Search,
  SendHorizonal,
  SquarePen,
  X,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import type { EmailMessage, Person } from "@/lib/inbox/types";

export type AdminView = "inbox" | "sent" | "all";

/* ---------- Avatar (moved from admin-inbox.tsx, unchanged) ---------- */

export function AvatarMark({
  person,
  size = "md",
  src,
}: {
  person: Person;
  size?: "sm" | "md" | "lg";
  src: string;
}) {
  const sizes = {
    sm: "size-8 text-[10px]",
    md: "size-10 text-xs",
    lg: "size-12 text-sm",
  };
  return (
    <Avatar className={cn("shrink-0", sizes[size])}>
      {src ? (
        <AvatarImage src={src} />
      ) : (
        <AvatarFallback className={cn("font-semibold", person.color)}>
          {person.initials}
        </AvatarFallback>
      )}
    </Avatar>
  );
}

/* ---------- Row (moved from admin-inbox.tsx, unchanged) ---------- */

function dateLabel(value: string) {
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString())
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (now.getFullYear() === date.getFullYear())
    return date.toLocaleDateString([], { month: "short", day: "numeric" });
  return date.toLocaleDateString([], {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function EmailRow({
  email,
  active,
  onOpen,
  student,
}: {
  email: EmailMessage;
  active?: boolean;
  onOpen: () => void;
  student?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "group relative flex w-full min-w-0 gap-3 border-b border-zinc-100 px-4 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-zinc-500 sm:px-5",
        active ? "bg-zinc-50/75" : "hover:bg-zinc-50",
        !email.isRead && "bg-white",
      )}
    >
      {active && (
        <span className="absolute inset-y-2 left-0 w-0.5 rounded-r bg-zinc-600" />
      )}
      <AvatarMark src={email.src} person={email.sender} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <p
            className={cn(
              "min-w-0 flex-1 truncate text-sm",
              !email.isRead
                ? "font-semibold text-zinc-950"
                : "font-medium text-zinc-800",
            )}
          >
            {student
              ? email.sender.name
              : email.folder === "sent"
                ? email.recipientLabel
                : email.sender.name}
          </p>
          <time className="shrink-0 text-xs text-zinc-400">
            {dateLabel(email.sentAt)}
          </time>
        </div>
        <p className="mt-0.5 truncate text-[13px] font-medium text-zinc-700">
          {email.subject}
        </p>
        <p className="mt-0.5 truncate text-xs leading-5 text-zinc-500">
          {student && email.course ? `${email.course.title} · ` : ""}
          {email.preview}
        </p>
      </div>
      {!email.isRead && (
        <span
          aria-label="Unread"
          className="mt-2 size-2 shrink-0 rounded-full bg-zinc-500"
        />
      )}
    </button>
  );
}

/* ---------- Empty states ---------- */

function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: typeof Mail;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2.5 px-6 py-10 text-center">
      <Icon size={22} strokeWidth={1.5} className="text-zinc-300" />
      <p className="text-[13.5px] font-medium text-zinc-700">{title}</p>
      <p className="max-w-[220px] text-[12.5px] leading-[17px] text-zinc-400">
        {description}
      </p>
      {action}
    </div>
  );
}

/* ---------- Folder tabs ---------- */

const FOLDERS: { label: string; value: AdminView; icon: typeof InboxIcon }[] = [
  { label: "Inbox", value: "inbox", icon: InboxIcon },
  { label: "Sent", value: "sent", icon: SendHorizonal },
  { label: "All", value: "all", icon: Mail },
];

const VIEW_TITLE: Record<AdminView, string> = {
  inbox: "Inbox",
  sent: "Sent",
  all: "All",
};

/* ---------- Sidebar ---------- */

interface ContactSidebarProps {
  /** Full, unfiltered set — used to show a per-folder unread count. */
  emails: EmailMessage[];
  /** Already filtered by `view` + `query` in AdminInbox. */
  displayed: EmailMessage[];
  view: AdminView;
  query: string;
  active: EmailMessage | null;
  setView: (view: AdminView) => void;
  setQuery: (query: string) => void;
  setComposeOpen: (open: boolean) => void;
  open: (email: EmailMessage) => void;
  /** Show the right-hand divider. Set false inside a Sheet. Defaults to true. */
  withBorder?: boolean;
  loading?: boolean;
  error?: string;
}

function ContactSidebar({
  emails,
  displayed,
  view,
  query,
  active,
  setView,
  setQuery,
  setComposeOpen,
  open,
  withBorder = true,
  loading = false,
  error = "",
}: ContactSidebarProps) {
  const searchInputId = useId();
  const isSearching = query.trim().length > 0;
  const folderUnreadCount = (folder: AdminView) =>
    emails.filter((e) => (folder === "all" || e.folder === folder) && !e.isRead)
      .length;
  const headerUnreadCount = folderUnreadCount(view);

  return (
    <section
      aria-label="Email contacts"
      className={cn(
        "flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden bg-white",
        withBorder && "border-r border-zinc-200",
      )}
    >
      {/* Header */}
      <header className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-zinc-100 px-4">
        <span className="flex min-w-0 items-baseline gap-1.5">
          <h2 className="truncate text-[17px] font-semibold leading-none text-zinc-950">
            {VIEW_TITLE[view]}
          </h2>
          {headerUnreadCount > 0 && (
            <span className="shrink-0 text-[12.5px] leading-none text-zinc-400">
              {headerUnreadCount} unread
            </span>
          )}
        </span>

        <button
          type="button"
          onClick={() => setComposeOpen(true)}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-zinc-900 pl-2.5 pr-3 text-[13px] font-medium text-white outline-none transition-colors duration-100 hover:bg-zinc-800 focus-visible:ring-2 focus-visible:ring-zinc-500 active:bg-zinc-950"
        >
          <SquarePen size={15} strokeWidth={1.8} />
          Compose
        </button>
      </header>

      {/* Search */}
      <div className="shrink-0 px-4 pb-2.5 pt-3">
        <label htmlFor={searchInputId} className="sr-only">
          Search emails
        </label>
        <div className="flex h-9 items-center gap-2 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 transition-colors duration-100 focus-within:border-zinc-400 focus-within:bg-white">
          <Search
            size={15}
            strokeWidth={1.8}
            className="shrink-0 text-zinc-400"
          />
          <input
            id={searchInputId}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search Mail"
            className="min-w-0 flex-1 bg-transparent text-[13.5px] text-zinc-900 placeholder:text-zinc-400 outline-none"
          />
          {isSearching && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear search"
              className="shrink-0 rounded-sm text-zinc-400 outline-none transition-colors duration-100 hover:text-zinc-700 focus-visible:ring-2 focus-visible:ring-zinc-500"
            >
              <X size={14} strokeWidth={1.8} />
            </button>
          )}
        </div>
      </div>

      {/* Folder tabs */}
      <div className="shrink-0 px-4 pb-3">
        <div className="flex items-center gap-[2px] rounded-md bg-zinc-100 p-[2px]">
          {FOLDERS.map(({ label, value, icon: Icon }) => {
            const isActive = view === value;
            const count = folderUnreadCount(value);
            return (
              <button
                key={value}
                type="button"
                onClick={() => setView(value)}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "flex h-7 flex-1 items-center justify-center gap-1.5 rounded-[5px] text-[12.5px] font-medium outline-none transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-zinc-500",
                  isActive
                    ? "bg-white text-zinc-950 shadow-sm"
                    : "text-zinc-500 hover:text-zinc-800",
                )}
              >
                <Icon size={13} strokeWidth={1.8} />
                {label}
                {count > 0 && (
                  <span
                    className={cn(
                      "text-[10.5px] font-semibold",
                      isActive ? "text-zinc-600" : "text-zinc-400",
                    )}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Email list */}
      {loading ? (
        <div className="flex flex-1 items-center justify-center text-sm text-zinc-500">Loading messages…</div>
      ) : error ? (
        <div role="alert" className="px-5 py-8 text-center text-sm text-red-600">{error}</div>
      ) : displayed.length === 0 ? (
        isSearching ? (
          <EmptyState
            icon={MailX}
            title="No results"
            description={`Nothing matches "${query}". Try a different search.`}
            action={
              <button
                type="button"
                onClick={() => setQuery("")}
                className="mt-1 text-[12.5px] font-medium text-zinc-700 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-zinc-500"
              >
                Clear search
              </button>
            }
          />
        ) : (
          <EmptyState
            icon={Mail}
            title={`No messages in ${VIEW_TITLE[view].toLowerCase()}`}
            description="New emails will show up here as they arrive."
          />
        )
      ) : (
        <ul
          role="list"
          aria-label={`${VIEW_TITLE[view]} messages`}
          className="min-h-0 flex-1 overflow-y-auto"
        >
          {displayed.map((email) => (
            <li key={email.id} role="listitem">
              <EmailRow
                email={email}
                active={active?.id === email.id}
                onOpen={() => open(email)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default ContactSidebar;
