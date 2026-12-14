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
  time_zone: string | null;
  lat: number | null;
  lng: number | null;
}

/** No payment method or amount is sent to the shared plan. A temporary unpaid hold is not a booking confirmation. */
export function standingGroupBooking(row: Pick<BookingMatch, "status" | "payment_status" | "deposit_paid" | "hold_until">): boolean {
  return row.status === "confirmed" &&
    (row.payment_status === "paid" || Number(row.deposit_paid) > 0 || row.hold_until === null);
}

/** A direct owner, exact proposed time and public venue are required. Do not infer ownership from a phone or email. */
export async function linkGroupBooking(id: string, ownerId: number, scope?: number[], revision = 0): Promise<boolean> {
  if (!validPlanToken(id)) return false;
  return withTransaction(async () => {
    const db = getDb();
    const plan = await db.prepare(`
      SELECT choices, dates, selected_option, proposed_venue_id, proposed_court_id, proposed_start_min, booking_linked_at, linked_booking_id
      FROM group_plans WHERE id = ? AND owner_id = ? AND expires_at > now() AND recovery_revision = ? FOR UPDATE
    `).get(id, ownerId, revision) as {
      choices: string; dates: string; selected_option: number | null; proposed_venue_id: number | null;
      proposed_court_id: number | null; proposed_start_min: number | null; booking_linked_at: string | null; linked_booking_id: number | null;
    } | undefined;
    if (!plan || plan.selected_option === null || plan.proposed_venue_id === null ||
        plan.proposed_court_id === null || plan.proposed_start_min === null ||
        (scope && !scope.includes(plan.proposed_venue_id))) return false;
    const choices = JSON.parse(plan.choices) as GroupPlanView["choices"];
    const date = (JSON.parse(plan.dates) as string[])[plan.selected_option];
    if (!date) return false;
    const rows = await db.prepare(`
      SELECT b.id, b.status, b.payment_status, b.deposit_paid, b.total_price, b.hold_until, v.time_zone, v.lat, v.lng,
        EXISTS (SELECT 1 FROM booking_attempt_bookings l JOIN booking_attempts a ON a.key = l.attempt_key
          WHERE l.booking_id = b.id AND a.settled_at IS NOT NULL) AS settled_attempt,
        EXISTS (SELECT 1 FROM booking_attempt_bookings l JOIN booking_attempts a ON a.key = l.attempt_key
          WHERE l.booking_id = b.id AND a.settled_at IS NULL) AS unsettled_attempt
      FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
      WHERE b.user_id = ? AND v.id = ? AND c.id = ? AND b.date = ? AND b.sport = ?
        AND b.start_min = ? AND b.end_min = ? AND b.status = 'confirmed'
        AND ${LISTED_PUBLICLY} AND v.access = 'public'
        AND b.class_id IS NULL AND b.coach_id IS NULL AND b.series_code IS NULL AND b.group_code IS NULL
        AND b.account_id IS NULL AND b.test IS NOT TRUE AND b.lane_on_arrival IS NOT TRUE AND COALESCE(b.games, 0) = 0
      ORDER BY b.id LIMIT 2 FOR UPDATE OF b
    `).all(ownerId, plan.proposed_venue_id, plan.proposed_court_id, date, choices.sport,
      plan.proposed_start_min, plan.proposed_start_min + choices.minutes) as BookingMatch[];
    if (rows.length !== 1) return false;
    const booking = rows[0];
    if (!standingGroupBooking(booking) || booking.unsettled_attempt ||
        isPastSlot(date, plan.proposed_start_min / 60, venueZoneOf(booking))) return false;
    // An unpaid counter-pay booking without a hold is shareable once its booking attempt completed.
    // Otherwise an unpaid row might still be in the process of having its online hold installed.
    if (booking.payment_status !== "paid" && Number(booking.deposit_paid) <= 0 &&
        Number(booking.total_price) > 0 && !booking.settled_attempt && plan.booking_linked_at === null) return false;
    if (plan.booking_linked_at !== null) return plan.linked_booking_id === booking.id;
    await db.prepare("UPDATE group_plans SET linked_booking_id = ?, booking_linked_at = now() WHERE id = ?").run(booking.id, id);
    return true;
  });
}
