import { Resend } from "resend";

// The SDK reports a provider error when this is absent; email.ts turns that
// into an operational failure without ever exposing provider details publicly.
export const resend = new Resend(process.env.RESEND_API_KEY);

const senderPattern = /^(?:[^<>@\r\n]+\s<)?[^<>@\s]+@[^<>@\s]+>?$/;

/**
 * Read the configured sender address in a format accepted by Resend.
 *
 * Some dotenv files leave a trailing semicolon after a quoted value. Resend
 * rejects that value even though the address itself is valid, so normalize it
 * at the application boundary.
 */
export function getResendFromEmail(): string | null {
  const raw = process.env.RESEND_FROM_EMAIL?.trim();
  if (!raw) {
    return null;
  }

  let normalized = raw.replace(/;\s*$/, "").trim();
  if (
    normalized.length >= 2 &&
    ((normalized.startsWith('"') && normalized.endsWith('"')) ||
      (normalized.startsWith("'") && normalized.endsWith("'")))
  ) {
    normalized = normalized.slice(1, -1).trim();
  }

  return senderPattern.test(normalized) ? normalized : null;
}
