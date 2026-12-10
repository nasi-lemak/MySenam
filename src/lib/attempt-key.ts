/**
 * A booking attempt's key, made in the browser (POST /api/bookings `attemptKey`; lib/booking-attempts.ts): random, of
 * letters, digits and dashes. The booking form makes one for each choice it opens and sends it with every try of it.
 */
export function newAttemptKey(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    // Not a secure context: made another way below.
  }
  const part = () => Math.random().toString(36).slice(2, 10).padEnd(8, "0");
  return `${Date.now().toString(36)}-${part()}-${part()}-${part()}`;
}
