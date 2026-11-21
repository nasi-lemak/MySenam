/**
 * A booking's code as a person types it, made the code it is (docs/features/booking.md#finding-your-booking): any case, spaces
 * and a missing or different dash all forgiven, and the `MS-` of a single booking left off (`7K2PQX` is `MS-7K2PQX`).
 * A weekly booking's `SR-` must be typed, since its six characters alone could be either. Anything else is left as it
 * was, to be refused as any wrong code is.
 */
export function normaliseBookingCode(typed: string): string {
  const s = typed.trim().toUpperCase().replace(/[\s‐-―_.]+/g, "").replace(/-+/g, "-");
  const m = /^(MS|SR)-?([A-Z0-9]{6})$/.exec(s);
  if (m) return `${m[1]}-${m[2]}`;
  if (/^[A-Z0-9]{6}$/.test(s)) return `MS-${s}`;
  return typed.trim();
}
