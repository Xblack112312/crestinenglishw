"use client";

import * as React from "react";
import { SendHorizonal, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

interface MessageComposerProps {
  onSend: (body: string) => Promise<void> | void;
  placeholder?: string;
  disabled?: boolean;
}

/**
 * Enter sends, Shift+Enter inserts a newline. Guards against double
 * submission (both via the disabled state and an in-flight ref so a fast
 * double Enter can't fire twice before React re-renders).
 */
export function MessageComposer({ onSend, placeholder = "Write a message…", disabled }: MessageComposerProps) {
  const [value, setValue] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const inFlight = React.useRef(false);
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  const canSend = value.trim().length > 0 && !sending && !disabled;

  async function handleSend() {
    if (!canSend || inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    const body = value.trim();
    try {
      await onSend(body);
      setValue("");
      textareaRef.current?.focus();
    } finally {
      setSending(false);
      inFlight.current = false;
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  }

  return (
    <div className="flex items-end gap-2">
      <Textarea
        ref={textareaRef}
        value={value}
        onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setValue(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        disabled={disabled || sending}
        rows={1}
        className="max-h-32 min-h-[40px] resize-none rounded-xl border-zinc-200 py-2.5 text-[14px] shadow-none focus-visible:ring-zinc-300"
      />
      <Button
        type="button"
        size="icon"
        onClick={handleSend}
        disabled={!canSend}
        aria-label="Send message"
        className="h-10 w-10 shrink-0 rounded-xl"
      >
        {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizonal className="h-4 w-4" />}
      </Button>
    </div>
  );
}
