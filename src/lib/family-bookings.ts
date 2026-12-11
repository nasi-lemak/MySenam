import { getDb } from "./db";
import { isLocale, type Locale } from "./i18n";
import { customerCourtName } from "./lanes";
import { ACCOUNT_BOOKING } from "./store";
import { addDays, slotStartsAt, todayISO } from "./time";
import { venueZoneOf } from "./zones";

/**
 * A family's sessions (docs/features/booking.md#a-familys-sessions): the upcoming bookings of the children an account is a guardian
 * of, whoever made them (the account itself, another guardian, the venue's counter), and a guardian's copy of the day-before
 * reminder for those somebody else booked.
 *
 * Only live relationships count (lib/participants.ts: not revoked, not paused for a manager's review, not archived by this guardian):
 * an adult whose relationship ended, or whose request still waits, sees none of the child's sessions and is sent no copy. Each
 * session names only this guardian's own children on it, by the name the guardian knows them by; nobody else on the booking, not the
 * booking's code, its price or who made it (only whether this account did). A child's name is shown to their guardians only.
 */

export interface FamilySession {
  bookingId: number;
  /** This guardian's children taking part in it, by name: never anybody else on the booking. */
  names: string[];
  participantIds: number[];
  date: string;
  startMin: number;
  endMin: number;
  zone: string;
  venueName: string;
  /** The court or room, as a customer is told it (a lane given on arrival is not named before). */
  where: string;
  /** The class it is a place in, by name; null for a court booking or a lesson. */
  classTitle: string | null;
  /** A lesson: its coach, by the name the venue shows them by (B144); null for a court booking or a class. */
  coachName: string | null;
  sport: string;
  /** Made by this account (or under its proved address): its own card is in the account's bookings too. */
  bookedByYou: boolean;
}

interface Row {
  id: number;
  date: string;
  start_min: number;
  end_min: number;
  sport: string;
  lane_on_arrival: boolean | null;
  checked_in_at: string | null;
  court: string;
  venue: string;
  time_zone: string | null;
  lat: number | null;
  lng: number | null;
  class_name: string | null;
  coach_name: string | null;
  pid: number;
  display_name: string;
  mine: boolean | number;
}

/** SQL: participant `alias` is somebody account `?` acts for as a guardian now (a live relationship of their own). */
const LIVE_GUARDIAN = (alias: string) =>
  `EXISTS (SELECT 1 FROM participant_guardians g WHERE g.participant_id = ${alias}.id AND g.user_id = ?
     AND g.revoked_at IS NULL AND g.suspended_at IS NULL AND g.archived_at IS NULL)`;

/** The account's children's sessions still to come, soonest first. */
export async function familySessions(userId: number, locale: Locale = "en", now = new Date()): Promise<FamilySession[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT b.id, b.date, b.start_min, b.end_min, b.sport, b.lane_on_arrival, ci.checked_in_at,
              c.name AS court, v.name AS venue, v.time_zone, v.lat, v.lng, cl.name AS class_name, k.name AS coach_name,
              p.id AS pid, p.display_name,
              CASE WHEN ${ACCOUNT_BOOKING("b")} THEN 1 ELSE 0 END AS mine
         FROM booking_participants bp
         JOIN participants p ON p.id = bp.participant_id
         JOIN bookings b ON b.id = bp.booking_id
         JOIN courts c ON c.id = b.court_id
         JOIN venues v ON v.id = c.venue_id
         LEFT JOIN classes cl ON cl.id = b.class_id
         LEFT JOIN coaches k ON k.id = b.coach_id
         LEFT JOIN check_ins ci ON ci.booking_id = b.id
        WHERE bp.takes_part_as = 'participant' AND b.status = 'confirmed' AND b.demo = 0 AND b.date >= ?
          AND ${LIVE_GUARDIAN("p")}
        ORDER BY b.date, b.start_min, b.id, bp.id`
    )
    .all(userId, userId, addDays(todayISO(), -1), userId)) as Row[];
  const out = new Map<number, FamilySession>();
  for (const r of rows) {
    const zone = venueZoneOf({ time_zone: r.time_zone, lat: r.lat, lng: r.lng });
    if (slotStartsAt(r.date, r.start_min / 60, zone).getTime() <= now.getTime()) continue;
    const had = out.get(r.id);
    if (had) {
      if (!had.participantIds.includes(r.pid)) {
        had.participantIds.push(r.pid);
        had.names.push(r.display_name);
      }
      continue;
    }
    out.set(r.id, {
      bookingId: r.id,
      names: [r.display_name],
      participantIds: [r.pid],
      date: r.date,
      startMin: r.start_min,
      endMin: r.end_min,
      zone,
      venueName: r.venue,
      where: customerCourtName(r.court, { ...(r.lane_on_arrival === true ? { laneOnArrival: true as const } : {}), checkedInAt: r.checked_in_at }, locale),
      classTitle: r.class_name,
      coachName: r.class_name ? null : (r.coach_name ?? null),
      sport: r.sport,
      bookedByYou: r.mine === true || r.mine === 1,
    });
  }
  return [...out.values()];
}

// ------------------------------------------------------------------ a guardian's copy of the reminder

/**
 * Turn a guardian's copy of the day-before reminder for one child on or off (off by default). Only this account's own live
 * relationship to them; anybody else's child, or one whose relationship ended, is not found.
 */
export async function setReminderCopy(userId: number, participantId: unknown, on: boolean): Promise<boolean> {
  const id = Number(participantId);
  if (!Number.isInteger(id) || id <= 0) return false;
  const done = await getDb()
    .prepare(
      `UPDATE participant_guardians SET reminder_copy = ?
        WHERE participant_id = ? AND user_id = ? AND revoked_at IS NULL AND suspended_at IS NULL AND archived_at IS NULL`
    )
    .run(on, id, userId);
  return done.changes > 0;
}

/** The children this account has asked for reminder copies of. */
export async function reminderCopiesOf(userId: number): Promise<number[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT DISTINCT participant_id FROM participant_guardians
        WHERE user_id = ? AND reminder_copy AND revoked_at IS NULL AND suspended_at IS NULL AND archived_at IS NULL`
    )
    .all(userId)) as { participant_id: number }[];
  return rows.map((r) => r.participant_id);
}

export interface ReminderCopy {
  userId: number;
  name: string;
  email: string;
  locale: Locale;
  /** Their own children on the booking: all the copy names. */
  names: string[];
}

/**
 * Who gets a copy of a booking's day-before reminder: each guardian of a child on it who asked (`reminder_copy`), by a live
 * relationship, at the address their account has proved, who did not make the booking and is not the address it already goes to.
 */
export async function reminderCopiesFor(bookingId: number): Promise<ReminderCopy[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT DISTINCT u.id AS user_id, u.name, u.email, u.locale, p.id AS pid, p.display_name
         FROM bookings b
         JOIN booking_participants bp ON bp.booking_id = b.id AND bp.takes_part_as = 'participant'
         JOIN participants p ON p.id = bp.participant_id
         JOIN participant_guardians g ON g.participant_id = p.id AND g.reminder_copy
              AND g.revoked_at IS NULL AND g.suspended_at IS NULL AND g.archived_at IS NULL
         JOIN users u ON u.id = g.user_id
        WHERE b.id = ? AND u.email_confirmed_at IS NOT NULL AND u.email IS NOT NULL AND u.email <> ''
          AND u.id IS DISTINCT FROM b.user_id AND lower(u.email) <> lower(COALESCE(b.email, ''))
        ORDER BY u.id, p.id`
    )
    .all(bookingId)) as { user_id: number; name: string; email: string; locale: string | null; pid: number; display_name: string }[];
  const out = new Map<number, ReminderCopy>();
  for (const r of rows) {
    const had = out.get(r.user_id);
    if (had) {
      if (!had.names.includes(r.display_name)) had.names.push(r.display_name);
      continue;
    }
    out.set(r.user_id, { userId: r.user_id, name: r.name, email: r.email, locale: r.locale && isLocale(r.locale) ? r.locale : "en", names: [r.display_name] });
  }
  return [...out.values()];
}
