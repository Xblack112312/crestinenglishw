export const INITIAL_SESSION_EPOCH = 1;
export const SESSION_MAX_AGE_SECONDS = 8 * 60 * 60;

export function parseSessionEpoch(rawValue: string | undefined): number {
  const raw = rawValue?.trim() || String(INITIAL_SESSION_EPOCH);
  const epoch = Number(raw);

  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(epoch) || epoch < INITIAL_SESSION_EPOCH) {
    throw new Error("AUTH_SESSION_EPOCH must be a positive integer.");
  }

  return epoch;
}

export function isSessionEpoch(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= INITIAL_SESSION_EPOCH
  );
}

export function isValidSessionSubject(value: unknown): value is string {
  return typeof value === "string" && /^[a-f\d]{24}$/i.test(value);
}

export function getSessionCookieName(secure: boolean): string {
  return `${secure ? "__Secure-" : ""}next-auth.session-token`;
}
