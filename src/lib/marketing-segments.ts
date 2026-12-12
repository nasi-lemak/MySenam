/**
 * The groups of those who agreed to hear from a venue that its news can be narrowed to (lib/marketing.ts), as written
 * in a request and kept on a campaign. Client-safe: the dashboard's *News to customers* offers them from here.
 */

/** Not back for this many days. */
export const LAPSED_DAYS = [30, 60, 90] as const;
/** A membership ending within this many days. */
export const EXPIRING_DAYS = [14, 30] as const;
/** A regular of an activity: this many visits for it in the last `REGULAR_WINDOW_DAYS`. */
export const REGULAR_VISITS = 3;
export const REGULAR_WINDOW_DAYS = 90;

/**
 * Who of those who agreed a campaign goes to: everybody; those whose last visit was `days` or more ago, with nothing
 * booked since or ahead; those whose membership here ends within `days` and does not renew by itself or run on into
 * a later one; or the regulars of an activity. A visit is a confirmed booking here (a court, a class place), not
 * a no-show, on a day already past.
 */
export type Segment =
  | { kind: "all" }
  | { kind: "lapsed"; days: (typeof LAPSED_DAYS)[number] }
  | { kind: "expiring"; days: (typeof EXPIRING_DAYS)[number] }
  | { kind: "regulars"; sport: string };

/** A segment as written (`all`, `lapsed:60`, `expiring:30`, `regulars:badminton`), or null for anything else. */
export function readSegment(raw: unknown): Segment | null {
  if (raw === undefined || raw === null || raw === "" || raw === "all") return { kind: "all" };
  if (typeof raw !== "string") return null;
  const [kind, value] = raw.split(":");
  const n = Number(value);
  if (kind === "lapsed" && (LAPSED_DAYS as readonly number[]).includes(n)) return { kind, days: n as (typeof LAPSED_DAYS)[number] };
  if (kind === "expiring" && (EXPIRING_DAYS as readonly number[]).includes(n)) return { kind, days: n as (typeof EXPIRING_DAYS)[number] };
  if (kind === "regulars" && value && /^[a-z0-9_-]{1,40}$/.test(value)) return { kind, sport: value };
  return null;
}

export function segmentKey(s: Segment): string {
  return s.kind === "all" ? "all" : s.kind === "regulars" ? `regulars:${s.sport}` : `${s.kind}:${s.days}`;
}
