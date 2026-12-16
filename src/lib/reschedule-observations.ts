import { getDb } from "./db";

/** Only completed customer moves, written inside the transaction that moves the booking. */
export async function recordCustomerReschedule(bookingId: number, noticeMinutes: number, dateChanged: boolean): Promise<void> {
  await getDb().prepare("INSERT INTO customer_reschedule_events (booking_id, notice_minutes, date_changed) VALUES (?, ?, ?)")
    .run(bookingId, Math.max(0, Math.floor(noticeMinutes)), dateChanged);
}

export interface RescheduleObservations {
  days: number;
  changes: number;
  bookings: number;
  shortNotice: number;
  dateChanges: number;
  repeatedNumbers: number;
}

/** Venue-local descriptive signals, not fraud findings. A shared or unverified number is not an identity.
 * No names, phone numbers or booking identifiers leave this query. Exclude erased numbers from grouping, and test bookings from the report.
 * Count changes, not released inventory: a move can overlap its previous slot or a shared resource.
 */
export async function rescheduleObservations(venueId: number): Promise<RescheduleObservations> {
  const row = await getDb().prepare(
    `WITH recent AS (
       SELECT e.booking_id, e.notice_minutes, e.date_changed, b.phone_key
         FROM customer_reschedule_events e
         JOIN bookings b ON b.id = e.booking_id
         JOIN courts c ON c.id = b.court_id
        WHERE c.venue_id = ? AND NOT b.test AND e.moved_at >= now() - interval '30 days'
     ), repeated AS (
       SELECT phone_key FROM recent WHERE phone_key IS NOT NULL AND phone_key <> ''
        GROUP BY phone_key HAVING COUNT(*) >= 3 AND COUNT(DISTINCT booking_id) >= 2
     )
     SELECT COUNT(*)::int AS changes, COUNT(DISTINCT booking_id)::int AS bookings,
            (COUNT(*) FILTER (WHERE notice_minutes < 1440))::int AS short_notice,
            (COUNT(*) FILTER (WHERE date_changed))::int AS date_changes,
            (SELECT COUNT(*)::int FROM repeated) AS repeated_numbers
       FROM recent`
  ).get(venueId) as { changes: number; bookings: number; short_notice: number; date_changes: number; repeated_numbers: number };
  return { days: 30, changes: row.changes, bookings: row.bookings, shortNotice: row.short_notice, dateChanges: row.date_changes, repeatedNumbers: row.repeated_numbers };
}
