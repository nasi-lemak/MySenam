import { getDb, withTransaction } from "./db";
import { validPlanToken, type GroupPlanView } from "./group-plans";
import { LISTED_PUBLICLY } from "./listing";
import { isPastSlot } from "./time";
import { venueZoneOf } from "./zones";

interface BookingMatch {
  id: number;
  status: string;
  payment_status: string;
  deposit_paid: number | string;
  total_price: number | string;
  hold_until: string | null;
  settled_attempt: boolean;
  unsettled_attempt: boolean;
  court_id: number;
  start_min: number;
  venue_id: number;
  time_zone: string | null;
  lat: number | null;
  lng: number | null;
}

/**
 * SQL, over a plan aliased `p`: its linked booking still stands as the group was told — the organiser's, confirmed and
 * not an unpaid hold (standingGroupBooking), on the shared court, date, start and length, at a venue still public.
 * What the plan page shows as confirmed, what a change notice compares, and what recovery refuses to replace.
 */
export const LINKED_BOOKING_STANDS = `EXISTS (
  SELECT 1 FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
  WHERE b.id = p.linked_booking_id AND b.user_id = p.owner_id AND c.id = p.proposed_court_id
    AND v.id = p.proposed_venue_id AND b.date::text = (p.dates::jsonb ->> p.selected_option)
    AND b.sport = (p.choices::jsonb ->> 'sport') AND b.start_min = p.proposed_start_min
    AND b.end_min = p.proposed_start_min + (p.choices::jsonb ->> 'minutes')::int
    AND b.status = 'confirmed' AND (b.payment_status = 'paid' OR b.deposit_paid > 0 OR b.hold_until IS NULL)
    AND ${LISTED_PUBLICLY} AND v.access = 'public'
)`;

/** No payment method or amount is sent to the shared plan. A temporary unpaid hold is not a booking confirmation. */
export function standingGroupBooking(row: Pick<BookingMatch, "status" | "payment_status" | "deposit_paid" | "hold_until">): boolean {
  return row.status === "confirmed" &&
    (row.payment_status === "paid" || Number(row.deposit_paid) > 0 || row.hold_until === null);
}

interface PlanForLink {
  choices: string; dates: string; selected_option: number | null; proposed_venue_id: number | null;
  proposed_court_id: number | null; proposed_start_min: number | null; booking_linked_at: string | null; linked_booking_id: number | null;
}

const PLAN_FOR_LINK = `SELECT choices, dates, selected_option, proposed_venue_id, proposed_court_id, proposed_start_min, booking_linked_at, linked_booking_id
  FROM group_plans WHERE id = ? AND owner_id = ? AND expires_at > now() AND recovery_revision = ?`;

/**
 * The organiser's one booking the plan would show (linkGroupBooking's rules), or null. `lock` takes the booking's row
 * lock, for linking; without it the answer is a reading, for telling the organiser that a booking is ready to show.
 */
async function bookingToShow(plan: PlanForLink, ownerId: number, scope: number[] | undefined, lock: boolean): Promise<BookingMatch | null> {
  if (plan.selected_option === null) return null;
  const proposed = plan.proposed_venue_id !== null && plan.proposed_court_id !== null && plan.proposed_start_min !== null;
  if (!proposed && plan.booking_linked_at !== null) return null;
  if (proposed && scope && !scope.includes(plan.proposed_venue_id!)) return null;
  const choices = JSON.parse(plan.choices) as GroupPlanView["choices"];
  const date = (JSON.parse(plan.dates) as string[])[plan.selected_option];
  if (!date) return null;
  const where = proposed
    ? { sql: "AND v.id = ? AND c.id = ? AND b.start_min = ? AND b.end_min = ?",
      params: [plan.proposed_venue_id!, plan.proposed_court_id!, plan.proposed_start_min!, plan.proposed_start_min! + choices.minutes] }
    : { sql: `AND b.start_min BETWEEN ? AND ? AND b.end_min - b.start_min = ?${scope ? ` AND v.id IN (${scope.map(() => "?").join(",") || "NULL"})` : ""}`,
      params: [choices.fromHour * 60, choices.toHour * 60, choices.minutes, ...(scope ?? [])] };
  const rows = await getDb().prepare(`
    SELECT b.id, b.status, b.payment_status, b.deposit_paid, b.total_price, b.hold_until, b.court_id, b.start_min, v.id AS venue_id, v.time_zone, v.lat, v.lng,
      EXISTS (SELECT 1 FROM booking_attempt_bookings l JOIN booking_attempts a ON a.key = l.attempt_key
        WHERE l.booking_id = b.id AND a.settled_at IS NOT NULL) AS settled_attempt,
      EXISTS (SELECT 1 FROM booking_attempt_bookings l JOIN booking_attempts a ON a.key = l.attempt_key
        WHERE l.booking_id = b.id AND a.settled_at IS NULL) AS unsettled_attempt
    FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
    WHERE b.user_id = ? AND b.date = ? AND b.sport = ? ${where.sql} AND b.status = 'confirmed'
      AND ${LISTED_PUBLICLY} AND v.access = 'public' AND c.capacity <= 1
      AND b.class_id IS NULL AND b.coach_id IS NULL AND b.series_code IS NULL AND b.group_code IS NULL
      AND b.account_id IS NULL AND b.test IS NOT TRUE AND b.lane_on_arrival IS NOT TRUE AND COALESCE(b.games, 0) = 0
    ORDER BY b.id LIMIT 2${lock ? " FOR UPDATE OF b" : ""}
  `).all(ownerId, date, choices.sport, ...where.params) as BookingMatch[];
  if (rows.length !== 1) return null;
  const booking = rows[0];
  if (!standingGroupBooking(booking) || booking.unsettled_attempt ||
      isPastSlot(date, booking.start_min / 60, venueZoneOf(booking))) return null;
  // An unpaid counter-pay booking without a hold is shareable once its booking attempt completed.
  // Otherwise an unpaid row might still be in the process of having its online hold installed.
  if (booking.payment_status !== "paid" && Number(booking.deposit_paid) <= 0 &&
      Number(booking.total_price) > 0 && !booking.settled_attempt && plan.booking_linked_at === null) return null;
  return booking;
}

/**
 * A direct owner, the plan's chosen date, length and activity, and a public venue are required. Do not infer ownership
 * from a phone or email. With a proposal, only the proposed court and start; without one (the organiser booked first,
 * or the venue moved the booking), the organiser's one booking that day starting in the plan's hours, which then becomes
 * the plan's court and time. Two such bookings are ambiguous and refused.
 */
export async function linkGroupBooking(id: string, ownerId: number, scope?: number[], revision = 0): Promise<boolean> {
  if (!validPlanToken(id)) return false;
  return withTransaction(async () => {
    const db = getDb();
    const plan = await db.prepare(`${PLAN_FOR_LINK} FOR UPDATE`).get(id, ownerId, revision) as PlanForLink | undefined;
    if (!plan) return false;
    const booking = await bookingToShow(plan, ownerId, scope, true);
    if (!booking) return false;
    if (plan.booking_linked_at !== null) return plan.linked_booking_id === booking.id;
    await db.prepare(`UPDATE group_plans SET proposed_venue_id = ?, proposed_court_id = ?, proposed_start_min = ?,
      linked_booking_id = ?, booking_linked_at = now() WHERE id = ?`).run(booking.venue_id, booking.court_id, booking.start_min, booking.id, id);
    // Interest is not a confirmed place, and is never carried into bookings, games or a replacement.
    await db.prepare("DELETE FROM group_plan_interests WHERE plan_id = ?").run(id);
    return true;
  });
}

/**
 * For the organiser's next step only: whether *Show the group my booking* would now succeed, so the page can make it
 * the one obvious action once they have booked. A reading; linking itself rechecks everything under the locks.
 */
export async function groupBookingReady(plan: GroupPlanView, ownerId: number, scope?: number[]): Promise<boolean> {
  if (!plan.owner || plan.linked || plan.selected === null) return false;
  const row = await getDb().prepare(`${PLAN_FOR_LINK} AND booking_linked_at IS NULL`).get(plan.id, ownerId, plan.revision) as PlanForLink | undefined;
  return !!row && (await bookingToShow(row, ownerId, scope, false)) !== null;
}
