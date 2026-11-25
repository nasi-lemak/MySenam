import { getDb } from "./db";

/**
 * The platform overview (the team's decisions of 23 November 2026; docs/operations/pilot-daily-operations.md#platform-overview):
 * for the platform owner, every venue on one screen with whether it is in use. Counts only: no customer is named, nor any
 * booking. A venue is a draft until it first went live (`published_at`), suspended while taken off (`suspended_at`, by the
 * owner or for an unpaid invoice, the business's own suspension included), live otherwise.
 *
 * Bookings are those made (by when they were made, whatever became of them since) in the last 7 and 30 days, leaving out
 * test bookings made while the venue was a draft and the demo's. Staff last seen is the latest time any account working at
 * the venue (its branch staff, or a manager of its business) signed in or used the dashboard, which the app writes at most
 * once a day (lib/admin-auth.ts `markSeen`): a day's precision. Open support cases are those not closed that concern it.
 * Of the 30 days' bookings, those that came through MySenam's own search and listings (`bookings.source`, lib/booking-source.ts):
 * what the marketplace brings each venue. Bookings made before channels were kept are not among them.
 */

/** Days without a booking, or without staff signing in, after which a venue is flagged. */
export const QUIET_DAYS = 14;

export type VenueState = "draft" | "live" | "suspended";

export interface OverviewVenue {
  id: number;
  name: string;
  area: string;
  businessName: string | null;
  status: VenueState;
  bookings7: number;
  bookings30: number;
  /** Of `bookings30`, those that came through MySenam's own search and listings (`source` = `marketplace`). */
  marketplace30: number;
  /** When it was last made a booking at, within the last 30 days; null for none in that time. */
  lastBookingAt: string | null;
  staffLastSeen: string | null;
  openCases: number;
  /** Live, and no booking made in the last QUIET_DAYS days. */
  quietLive: boolean;
  /** No member of staff seen in the last QUIET_DAYS days (or ever). */
  staffAway: boolean;
}

interface Row {
  id: number;
  name: string;
  area: string;
  business_name: string | null;
  published_at: string | null;
  suspended_at: string | null;
  bookings7: number;
  bookings30: number;
  marketplace30: number;
  bookings_quiet: number;
  /** Live for at least QUIET_DAYS, so a quiet fortnight is the venue's, not a new venue's first days. */
  live_long: boolean;
  last_booking_at: string | null;
  staff_last_seen: string | null;
  staff_recent: number;
  open_cases: number;
}

export async function platformOverview(): Promise<OverviewVenue[]> {
  const rows = (await getDb()
    .prepare(
      `WITH made AS (
         SELECT c.venue_id,
                COUNT(*) FILTER (WHERE b.created_at >= datetime('now', '-7 days'))::int AS bookings7,
                COUNT(*)::int AS bookings30,
                COUNT(*) FILTER (WHERE b.came_from = 'marketplace')::int AS marketplace30,
                COUNT(*) FILTER (WHERE b.created_at >= datetime('now', '-${QUIET_DAYS} days'))::int AS bookings_quiet,
                MAX(b.created_at) AS last_booking_at
           FROM bookings b JOIN courts c ON c.id = b.court_id
          WHERE b.created_at >= datetime('now', '-30 days') AND NOT b.test AND b.demo = 0
          GROUP BY c.venue_id
       ),
       seen AS (
         SELECT v.id AS venue_id, MAX(a.last_seen_at) AS staff_last_seen,
                COUNT(*) FILTER (WHERE a.last_seen_at >= datetime('now', '-${QUIET_DAYS} days'))::int AS staff_recent
           FROM venues v JOIN staff_venue_roles r ON r.venue_id = v.id JOIN admins a ON a.id = r.admin_id
          GROUP BY v.id
       ),
       cases AS (
         SELECT venue_id, COUNT(*)::int AS open_cases FROM support_cases WHERE status <> 'closed' AND venue_id IS NOT NULL GROUP BY venue_id
       )
       SELECT v.id, v.name, v.area, bz.name AS business_name, v.published_at, v.suspended_at,
              (v.published_at IS NOT NULL AND v.published_at <= datetime('now', '-${QUIET_DAYS} days')) AS live_long,
              COALESCE(m.bookings7, 0) AS bookings7, COALESCE(m.bookings30, 0) AS bookings30, COALESCE(m.marketplace30, 0) AS marketplace30, COALESCE(m.bookings_quiet, 0) AS bookings_quiet,
              m.last_booking_at, s.staff_last_seen, COALESCE(s.staff_recent, 0) AS staff_recent, COALESCE(k.open_cases, 0) AS open_cases
         FROM venues v
         LEFT JOIN businesses bz ON bz.id = v.business_id
         LEFT JOIN made m ON m.venue_id = v.id
         LEFT JOIN seen s ON s.venue_id = v.id
         LEFT JOIN cases k ON k.venue_id = v.id
        ORDER BY v.name, v.id`
    )
    .all()) as Row[];
  return rows.map((r) => {
    const status: VenueState = r.published_at === null ? "draft" : r.suspended_at !== null ? "suspended" : "live";
    return {
      id: r.id,
      name: r.name,
      area: r.area,
      businessName: r.business_name,
      status,
      bookings7: Number(r.bookings7),
      bookings30: Number(r.bookings30),
      marketplace30: Number(r.marketplace30),
      lastBookingAt: r.last_booking_at,
      staffLastSeen: r.staff_last_seen,
      openCases: Number(r.open_cases),
      quietLive: status === "live" && Boolean(r.live_long) && Number(r.bookings_quiet) === 0,
      staffAway: Number(r.staff_recent) === 0,
    };
  });
}
