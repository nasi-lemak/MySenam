import { getDb } from "./db";
import { ACCOUNT_BOOKING } from "./store";
import { OPEN_TO_CUSTOMERS } from "./listing";
import { reviewable, reviewPath } from "./reviews";
import { addDays, slotStartsAt, todayISO } from "./time";
import { venueZoneOf } from "./zones";
import { bookingWhat } from "./booking-words";
import { customerCourtName } from "./lanes";
import { shortDate } from "./region";
import { formatMinute } from "./interval";
import { followUpKind, recentSessionEnd, type PostSession } from "./post-session";
import type { T } from "./i18n";

type Candidate = {
  id: number; code: string; user_id: number | null; date: string; end_min: number; ends_at: string | Date | null;
  time_zone: string | null; lat: number | null; lng: number | null;
  open_to_customers: boolean; hosted_game: number | null; has_game: boolean;
};

/** Bounded, private lookup from the same account ownership rule as My Booking.
 * The existing review eligibility check is the final attendance/payment gate.
 * Do not promote family sessions booked by somebody else, accepted games on
 * another account's booking, or competition results as if they were visits. */
export async function readPostSession(userId: number, t: T, now = new Date()): Promise<PostSession | null> {
  const rows = await getDb().prepare(`SELECT b.id, b.code, b.user_id, b.date, b.end_min, b.ends_at,
      v.time_zone, v.lat, v.lng, (${OPEN_TO_CUSTOMERS} AND v.closed_at IS NULL AND v.access = 'public') AS open_to_customers,
      (SELECT g.id FROM open_games g WHERE g.booking_id = b.id AND g.host_id = ? AND g.status <> 'cancelled' ORDER BY g.id DESC LIMIT 1) AS hosted_game,
      EXISTS (SELECT 1 FROM open_games g WHERE g.booking_id = b.id AND g.status <> 'cancelled') AS has_game
    FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
    WHERE ${ACCOUNT_BOOKING("b")} AND b.status = 'confirmed' AND b.no_show = 0 AND b.demo = 0 AND NOT b.test
      AND COALESCE(b.released_unpaid, 0) = 0 AND (b.hold_until IS NULL OR b.payment_status = 'paid')
      AND b.date BETWEEN ? AND ? AND (b.ends_at IS NULL OR b.ends_at <= ?)
    ORDER BY b.date DESC, b.end_min DESC, b.id DESC LIMIT 12`)
    .all(userId, userId, userId, addDays(todayISO(), -4), addDays(todayISO(), 1), now.toISOString()) as Candidate[];
  const candidates = rows.map(row => ({ row, end: row.ends_at ? new Date(row.ends_at).getTime()
    : slotStartsAt(row.date, row.end_min / 60, venueZoneOf(row)).getTime() }))
    .filter(x => recentSessionEnd(x.end, now.getTime())).sort((a, b) => b.end - a.end || b.row.id - a.row.id);
  for (const { row, end } of candidates.slice(0, 5)) {
    const can = await reviewable(row.code, now);
    if (!can.ok) continue;
    const { booking, venueName, courtName, existing } = can.value;
    if (booking.id !== row.id || booking.test || booking.releasedUnpaid || booking.noShow ||
        (booking.holdUntil && booking.paymentStatus === "unpaid")) continue;
    // reviewable reads a fresh booking: don't promote a moved/extended session with stale timing.
    const actualEnd = booking.endsAt ? Date.parse(booking.endsAt) : slotStartsAt(booking.date, booking.endHour, venueZoneOf(row)).getTime();
    if (end !== actualEnd || !recentSessionEnd(actualEnd, now.getTime())) continue;
    // Review eligibility is not proof of attendance. Use neutral wording. Fetch the class/coach title only if relevant.
    const labels = booking.classId != null || booking.coachId != null
      ? await getDb().prepare("SELECT cl.name AS class_title, k.name AS coach_name FROM bookings b LEFT JOIN classes cl ON cl.id = b.class_id LEFT JOIN coaches k ON k.id = b.coach_id WHERE b.id = ?").get(booking.id) as { class_title: string | null; coach_name: string | null } | undefined
      : undefined;
    const kind = followUpKind(booking, row.hosted_game != null);
    return {
      key: String(booking.id), title: bookingWhat(t, { ...booking, courtName: customerCourtName(courtName, booking, t.locale),
        classTitle: labels?.class_title, coachName: labels?.coach_name }), venue: venueName,
      when: t("agenda.when", { day: shortDate(booking.date, t.locale, true), from: formatMinute(booking.startMin, t.locale), to: formatMinute(booking.endMin, t.locale) }),
      sport: booking.sport, endsAt: actualEnd, kind,
      detailsHref: "/my-booking?code=" + encodeURIComponent(booking.code),
      ...(row.open_to_customers && kind === "hosted" && row.hosted_game != null ? { againGame: Number(row.hosted_game) } : {}),
      // The existing booking-again route only accepts the direct account owner, not verified-email ownership.
      ...(row.open_to_customers && kind === "court" && !row.has_game && row.user_id === userId ? { againCode: booking.code } : {}),
      ...(!existing ? { reviewHref: reviewPath(booking.code) } : {}),
    };
  }
  return null;
}
