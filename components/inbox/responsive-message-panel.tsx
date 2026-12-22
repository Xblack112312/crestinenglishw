"use client";

import * as React from "react";
import { X } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { useIsDesktop } from "@/lib/use-media-query";

interface ResponsiveMessagePanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Rendered in the header, next to the title — avatar, course badge, etc. */
  headerLeading?: React.ReactNode;
  title: string;
  description?: string;
  /** Rendered below the header metadata, above the scrollable body. */
  meta?: React.ReactNode;
  /** Fixed at the bottom — composer or action bar. Omit for read-only content. */
  footer?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Shared container for every message-reading / message-writing surface in
 * this feature: admin conversations, announcement detail, student reader.
 *
 * Desktop  -> centered Dialog, fixed-height, internal scroll.
 * Mobile   -> bottom Sheet sized to ~92% of the viewport, internal scroll,
 *             so the header and footer stay reachable without nested
 *             scroll containers competing with the page.
 *
 * Uses shadcn's Dialog + Sheet (both ship by default) rather than the Vaul
 * Drawer, so no new dependency is required. If the project already has
 * `components/ui/drawer.tsx`, swap the mobile branch for that instead —
 * the props here map over directly.
 */
export function ResponsiveMessagePanel({
  open,
  onOpenChange,
  headerLeading,
  title,
  description,
  meta,
  footer,
  children,
}: ResponsiveMessagePanelProps) {
  const isDesktop = useIsDesktop();

  const header = (
    <div className="flex items-start gap-3">
      {headerLeading}
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-[15px] font-semibold text-zinc-900">{title}</h2>
        {description ? <p className="truncate text-[13px] text-zinc-500">{description}</p> : null}
      </div>
    </div>
  );

  if (isDesktop) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className="flex h-[min(680px,85vh)] max-w-[640px] flex-col gap-0 overflow-hidden p-0 duration-200"
          showCloseButton={false}
        >
          <DialogHeader className="shrink-0 border-b border-zinc-100 px-6 py-4">
            <DialogTitle asChild>
              <div>{header}</div>
            </DialogTitle>
            {description ? <DialogDescription className="sr-only">{description}</DialogDescription> : null}
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="Close"
              className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300"
            >
              <X className="h-4 w-4" />
            </button>
          </DialogHeader>
          {meta ? <div className="shrink-0 border-b border-zinc-100 px-6 py-3">{meta}</div> : null}
          <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
          {footer ? <div className="shrink-0 border-t border-zinc-100 px-4 py-3">{footer}</div> : null}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="flex h-[92vh] flex-col gap-0 rounded-t-2xl p-0 duration-200"
      >
        <SheetHeader className="shrink-0 border-b border-zinc-100 px-4 pb-3 pt-5 text-left">
          <SheetTitle asChild>
            <div>{header}</div>
          </SheetTitle>
          {description ? <SheetDescription className="sr-only">{description}</SheetDescription> : null}
        </SheetHeader>
        {meta ? <div className="shrink-0 border-b border-zinc-100 px-4 py-3">{meta}</div> : null}
        <div className="flex-1 overflow-y-auto px-4 py-4">{children}</div>
        {footer ? (
          <div className="shrink-0 border-t border-zinc-100 px-3 py-2.5" style={{ paddingBottom: "max(0.625rem, env(safe-area-inset-bottom))" }}>
            {footer}
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
