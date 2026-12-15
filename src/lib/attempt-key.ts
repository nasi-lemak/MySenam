/**
 * Versioned booking-attempt keys carry their creation time, so a late retry cannot become
 * a new booking merely because the replay record has been removed. The time is not authentication.
 * A fresh key is made for a new selection, not for a retry.
 */
export const ATTEMPT_REPLAY_DAYS = 7;
/**
 * How far ahead of the server a key's time may be: the time is the browser's, and phones are often kept minutes or hours
 * fast, so a tight allowance would refuse every booking from them. A day, which the retirement marker outlives
 * (lib/privacy.ts keeps a versioned key's marker `ATTEMPT_MARKER_DAYS` after its record goes).
 */
export const MAX_CLOCK_AHEAD_MS = 86_400_000;
/** Days a retired versioned key's marker is kept after its record is deleted: longer than `MAX_CLOCK_AHEAD_MS`. */
export const ATTEMPT_MARKER_DAYS = 2;
const VERSIONED_KEY = /^v1-([0-9]{13})-([A-Za-z0-9-]{16,80})$/;

/** Legacy keys remain accepted; a malformed versioned key must not fall back to legacy behavior. */
export function isAttemptKeyFormat(key: string): boolean {
  return /^[A-Za-z0-9-]{16,100}$/.test(key) && (!key.startsWith("v1-") || VERSIONED_KEY.test(key));
}

/** Whether a key with no completed booking may start a booking now (server clock). */
export function attemptKeyCanStart(key: string, now = Date.now()): boolean {
  if (!isAttemptKeyFormat(key)) return false;
  if (!key.startsWith("v1-")) return true;
  const issued = Number(VERSIONED_KEY.exec(key)![1]);
  return issued <= now + MAX_CLOCK_AHEAD_MS && issued >= now - ATTEMPT_REPLAY_DAYS * 86_400_000;
}

export function newAttemptKey(): string {
  const prefix = `v1-${Date.now()}-`;
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return prefix + crypto.randomUUID();
  } catch {
    // Not a secure context: made another way below.
  }
  const part = () => Math.random().toString(36).slice(2, 10).padEnd(8, "0");
  return prefix + `${part()}-${part()}-${part()}`;
}
