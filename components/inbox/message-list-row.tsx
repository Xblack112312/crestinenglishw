"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function formatTimestamp(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const daysDiff = Math.round((+now - +date) / 86_400_000);
  if (daysDiff < 7) return date.toLocaleDateString(undefined, { weekday: "short" });
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

interface MessageListRowProps {
  avatarName: string;
  avatarUrl?: string;
  title: string;
  /** Small secondary line under the title — course name, etc. Optional. */
  subtitle?: string;
  preview: string;
  timestamp: string;
  unreadCount?: number;
  /** "count" shows a numeric badge (conversations); "dot" shows a plain
   *  unread dot, which reads better for single messages like announcements. */
  indicator?: "count" | "dot";
  selected?: boolean;
  onClick: () => void;
}

export function MessageListRow({
  avatarName,
  avatarUrl,
  title,
  subtitle,
  preview,
  timestamp,
  unreadCount = 0,
  indicator = "count",
  selected = false,
  onClick,
}: MessageListRowProps) {
  const unread = unreadCount > 0;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={selected ? "true" : undefined}
      className={`group flex w-full min-w-0 items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300 ${
        selected ? "bg-zinc-900" : "hover:bg-zinc-100"
      }`}
    >
      <Avatar className="h-9 w-9 shrink-0">
        <AvatarImage src={avatarUrl} alt="" />
        <AvatarFallback
          className={`text-[12px] font-medium ${selected ? "bg-zinc-700 text-zinc-100" : "bg-zinc-200 text-zinc-600"}`}
        >
          {initials(avatarName)}
        </AvatarFallback>
      </Avatar>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span
            className={`truncate text-[14px] ${
              selected ? "text-white" : unread ? "font-semibold text-zinc-900" : "font-medium text-zinc-800"
            }`}
          >
            {title}
          </span>
          <span className={`shrink-0 text-[12px] ${selected ? "text-zinc-300" : "text-zinc-400"}`}>
            {formatTimestamp(timestamp)}
          </span>
        </div>
        {subtitle ? (
          <p className={`truncate text-[12.5px] ${selected ? "text-zinc-300" : "text-zinc-500"}`}>{subtitle}</p>
        ) : null}
        <p
          className={`mt-0.5 truncate text-[13px] ${
            selected ? "text-zinc-300" : unread ? "text-zinc-700" : "text-zinc-500"
          }`}
        >
          {preview}
        </p>
      </div>

      {unread && indicator === "count" ? (
        <span
          className={`mt-1 flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-medium ${
            selected ? "bg-white text-zinc-900" : "bg-zinc-900 text-white"
          }`}
        >
          {unreadCount > 9 ? "9+" : unreadCount}
        </span>
      ) : null}
      {unread && indicator === "dot" ? (
        <span
          className={`mt-2 h-2 w-2 shrink-0 rounded-full ${selected ? "bg-white" : "bg-blue-500"}`}
          aria-label="Unread"
        />
      ) : null}
    </button>
  );
}
