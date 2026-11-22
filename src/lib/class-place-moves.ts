import { bookingCancelTerms } from "./cancel-policy";
import { movableWith } from "./class-allowances";
import { getDb, withTransaction } from "./db";
import { membersOnlyRefusal, refuse } from "./entitlements";
import { houseRuleRefusal } from "./house-rules";
import { instantOf } from "./interval";
import { CUSTOMER_TAKES_PART, PARTICIPANT_TAKES_PART, bookingPlaces, guardianshipOf } from "./participants";
import { accountHasBooking, classOfferHolds, getBookingById, getClass, getCourt, getVenueClosure, offerClassPlace, venueHours } from "./store";
import { localDateOf, slotStartsAt } from "./time";
import type { Booking, ClassSession, Refusal } from "./types";

/**
 * A customer moving their own class place to another session of the same class, from *Can't come* (the team's decision of
 * 22 November 2026; docs/features/programmes.md#moving-your-own-place-to-another-session).
 *
 * - **Offered by the class, off by default.** A manager ticks *Customers may move their own place* for a weekly class
 *   (`classes.customer_moves`, on every session of its series); the desk does not (lib/roles.ts).
 * - **Before the venue's free-cancellation cutoff only**, the booking's own customer (the account that made it, or by its code and
 *   number) or a live guardian of the child on the place may move that one place to another session of the same class (its series)
 *   still to start, at the same price per place, with a place free (counting the waiting list's live offers), that the person is
 *   not in already, on a day the venue is open, within its house rules and, at a members-only venue, a membership on that date.
 *   After the cutoff can't come is the notice (lib/absence-notices.ts) and, where the class offers them, a make-up.
 * - **No money moves.** The enrolment keeps its booking, code, price, payment and cancellation terms; only its session changes (its
 *   class, court, date and times, as a class move changes them: lib/class-moves.ts). So a place whose money is tied to its own session
 *   is not moved this way: one paid with a pass entry (spent for that session), one of a term's enrolment (sold as one at the term's
 *   price), one still held for payment, a make-up place (already a free place in another session), and one whose session the venue
 *   moved and offered everything back for (that offer is the venue's). A place a membership included (lib/class-allowances.ts) moves
 *   only where the same membership includes the new session, on its date, with its month's allowance left; else `PMV_BENEFIT`.
 * - **Once per place.** `class_place_moves` keeps one row per booking; a second move is refused (`PMV_ONCE`). Staff move and cancel
 *   as before.
 * - **Under both classes' row locks**, taken in id order (so two moves crossing between the same two sessions cannot deadlock), then
 *   the booking's: every check is made again there, the place counted as an enrolment counts it (lib/store.ts `enrolPeople`), and the
 *   freed place is offered to the first session's waiting list once committed, as a cancellation's is (`offerClassPlace`).
 *
 * Telling people is the route's (lib/notify.ts `notifyRescheduled` as the customer's own change: their email with the new calendar
 * invite, and the venue's change alert where it asked for one).
 */

/** Who asks: a signed-in account, or the booking's customer by its code and number (My Booking). */
export type PlaceMoveActor = { kind: "account"; userId: number } | { kind: "guest" };

/** On the can't-come card: the place may be moved (`open`), or why not; null where the class does not offer it or it is too late. */
export type PlaceMoveState = { open: true } | { open: false; code: string; error: string } | null;

export interface PlaceMoveSession {
  classId: number;
  date: string;
  startMin: number;
  endMin: number;
  where: string;
  placesLeft: number;
}

interface Who {
  booker: boolean;
  /** The person on the place: null the customer themself, or a participant. */
  participantId: number | null;
}

/** Whether this actor may move this booking's place, and whose place it is; null: not theirs. */
async function whoMay(booking: Booking, actor: PlaceMoveActor): Promise<Who | null> {
  const places = await bookingPlaces(booking.id);
  // A class enrolment is one person's place.
  const place = places.find((p) => p.participantId !== null) ?? places[0];
  const participantId = place && !place.customer ? place.participantId : null;
  if (actor.kind === "guest") return { booker: true, participantId };
  if (await accountHasBooking(actor.userId, booking.id)) return { booker: true, participantId };
  if (participantId !== null && (await guardianshipOf(actor.userId, participantId, { live: true }))) return { booker: false, participantId };
  return null;
}

const zoneOf = async (venueId: number) => (await venueHours(venueId)).zone;

/** Why this place cannot be moved at all (whatever session it would go to), or null. */
async function placeRefusal(booking: Booking, from: ClassSession, now: Date): Promise<Refusal | null> {
  const db = getDb();
  if (booking.status !== "confirmed") return refuse("ALREADY_CANCELLED");
  if (from.status !== "scheduled") return refuse("CLASS_CANCELLED");
  const zone = await zoneOf(from.venueId);
  const hours = (slotStartsAt(from.date, from.startMin / 60, zone).getTime() - now.getTime()) / 3_600_000;
  if (hours <= 0) return refuse("CLASS_STARTED");
  if (!from.customerMoves || !from.seriesCode) return refuse("PMV_OFF");
  // The same test as cancelling (lib/time.ts isWithinCancelWindow): at or beyond the cutoff it is still free to cancel, and to move.
  const cutoffHours = (await bookingCancelTerms(booking.id))?.cutoffHours ?? 0;
  if (hours < cutoffHours) return refuse("PMV_CUTOFF");
  if (await db.prepare("SELECT 1 AS x FROM class_place_moves WHERE booking_id = ?").get(booking.id)) return refuse("PMV_ONCE");
  if (booking.seriesCode) return refuse("PMV_TERM");
  if (await db.prepare("SELECT 1 AS x FROM pass_entries WHERE booking_id = ? AND delta < 0").get(booking.id)) return refuse("PMV_PASS");
  if (booking.holdUntil && booking.paymentStatus !== "paid") return refuse("PMV_HELD");
  if (await db.prepare("SELECT 1 AS x FROM class_makeups WHERE used_booking_id = ?").get(booking.id)) return refuse("PMV_MAKEUP");
  if (await db.prepare("SELECT 1 AS x FROM class_move_offers WHERE booking_id = ? AND cancelled_at IS NULL AND valid_until > ?::timestamptz").get(booking.id, now.toISOString()))
    return refuse("PMV_VENUE_MOVED");
  // The venue's marks come first: a place marked in the register, or checked in, is the venue's to move.
  const marked =
    (await db.prepare("SELECT 1 AS x FROM attendance_marks WHERE kind = 'class' AND session_id = ? AND booking_id = ?").get(from.id, booking.id)) ||
    (await db.prepare("SELECT 1 AS x FROM check_ins WHERE booking_id = ?").get(booking.id));
  if (marked) return refuse("ABS_MARKED");
  return null;
}

/**
 * Why the place cannot go to this session, or null: another of the same class, still to start, at the same price, with room; a
 * place a membership included, only where the same membership includes this session too, with its month's allowance left
 * (lib/class-allowances.ts `movableWith`, under the membership's row lock when moving).
 */
async function sessionRefusal(booking: Booking, who: Who, from: ClassSession, to: ClassSession, now: Date, lock = false): Promise<Refusal | null> {
  if (to.id === from.id || to.seriesCode !== from.seriesCode || to.venueId !== from.venueId) return refuse("PMV_OTHER_CLASS");
  if (to.status !== "scheduled") return refuse("CLASS_CANCELLED");
  const zone = await zoneOf(to.venueId);
  if (slotStartsAt(to.date, to.startMin / 60, zone).getTime() <= now.getTime()) return refuse("CLASS_STARTED");
  // The same price only (the team's decision): no money moves, so nothing is owed either way.
  if (Number(to.price) !== Number(from.price)) return refuse("PMV_PRICE");
  if (await getVenueClosure(to.venueId, to.date)) return refuse("VENUE_CLOSED");
  const already =
    who.participantId !== null
      ? await getDb().prepare(`SELECT b.id FROM bookings b WHERE b.class_id = ? AND b.status = 'confirmed' AND ${PARTICIPANT_TAKES_PART("b")}`).get(to.id, who.participantId)
      : await getDb()
          .prepare(`SELECT b.id FROM bookings b WHERE b.class_id = ? AND b.phone_key = phone_key(?) AND b.status = 'confirmed' AND ${CUSTOMER_TAKES_PART("b")}`)
          .get(to.id, booking.phone.trim());
  if (already) return refuse("ALREADY_ENROLLED");
  // A place, as an enrolment counts one: those taken and those offered to its waiting list.
  if (to.enrolled + (await classOfferHolds(to.id)) + 1 > to.capacity) return refuse("CLASS_FULL");
  // Priced at nothing by a membership: it stays so only where that membership includes the new session, with a place of its month left.
  if (!(await movableWith(booking.id, to, { lock }))) return refuse("PMV_BENEFIT");
  return null;
}

/** The venue's rules for the new date, as for a booking moved by its customer: the house rules, and a members-only venue's cover. */
async function venueRulesRefusal(booking: Booking, who: Who, to: ClassSession): Promise<Refusal | null> {
  const madeBy = ((await getDb().prepare("SELECT user_id FROM bookings WHERE id = ?").get(booking.id)) as { user_id: number | null } | undefined)?.user_id ?? null;
  const rules = await houseRuleRefusal({ venueId: to.venueId, phone: booking.phone, userId: madeBy, dates: [to.date], excluding: booking.id, online: true });
  if (rules) return rules;
  const court = await getCourt(to.courtId);
  if (!court) return refuse("CLASS_NOT_FOUND");
  const name = who.participantId !== null ? (((await getDb().prepare("SELECT name FROM booking_participants WHERE booking_id = ? AND participant_id = ?").get(booking.id, who.participantId)) as { name: string | null } | undefined)?.name ?? "") : "";
  return membersOnlyRefusal({
    venueId: to.venueId,
    court,
    classId: to.id,
    participants: who.participantId !== null ? [{ id: who.participantId, name }] : [],
    customer: who.participantId === null ? { phone: booking.phone, userId: madeBy, by: "customer" } : null,
    dates: [to.date],
  });
}

interface Found {
  booking: Booking;
  from: ClassSession;
  who: Who;
}

async function find(bookingId: number, actor: PlaceMoveActor): Promise<Found | Refusal> {
  if (!Number.isInteger(bookingId) || bookingId <= 0) return refuse("BOOKING_NOT_FOUND");
  const booking = await getBookingById(bookingId);
  if (!booking) return refuse("BOOKING_NOT_FOUND");
  const who = await whoMay(booking, actor);
  if (!who) return refuse("BOOKING_NOT_FOUND");
  if (booking.classId === null) return refuse("ABS_NOT_CLASS");
  const from = await getClass(booking.classId);
  if (!from) return refuse("CLASS_NOT_FOUND");
  return { booking, from, who };
}

/**
 * What the can't-come card shows of moving the place: null where the class does not offer it, or it is past the cutoff, begun or
 * cancelled (can't come is then the notice); otherwise open, or the reason this place is not moved this way (paid with a pass
 * entry, part of a term, moved once already...).
 */
export async function placeMoveState(bookingId: number, actor: PlaceMoveActor, now = new Date()): Promise<PlaceMoveState> {
  const found = await find(bookingId, actor);
  if ("ok" in found) return null;
  const why = await placeRefusal(found.booking, found.from, now);
  if (!why) return { open: true };
  const quiet = ["ALREADY_CANCELLED", "CLASS_CANCELLED", "CLASS_STARTED", "PMV_OFF", "PMV_CUTOFF"];
  if (quiet.includes(why.code ?? "")) return null;
  return { open: false, code: why.code ?? "", error: why.error };
}

/** The sessions this place may move to: the same class's others still to start, at the same price, with a place free. Soonest first. */
export async function placeMoveOptions(bookingId: number, actor: PlaceMoveActor, now = new Date()): Promise<{ ok: true; sessions: PlaceMoveSession[] } | Refusal> {
  const found = await find(bookingId, actor);
  if ("ok" in found) return found;
  const { booking, from, who } = found;
  const why = await placeRefusal(booking, from, now);
  if (why) return why;
  const ids = (await getDb()
    .prepare("SELECT id FROM classes WHERE series_code = ? AND id <> ? AND status = 'scheduled' AND date >= ? ORDER BY date, start_min")
    .all(from.seriesCode, from.id, localDateOf(now.toISOString(), await zoneOf(from.venueId)))) as { id: number }[];
  const sessions: PlaceMoveSession[] = [];
  for (const { id } of ids) {
    const to = await getClass(id);
    if (!to || (await sessionRefusal(booking, who, from, to, now))) continue;
    sessions.push({ classId: to.id, date: to.date, startMin: to.startMin, endMin: to.endMin, where: to.courtName, placesLeft: to.capacity - to.enrolled - (await classOfferHolds(to.id)) });
  }
  return { ok: true, sessions };
}

class Refused extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.code ?? "PMV_REFUSED");
  }
}

/**
 * Move the place: the enrolment to that session, its booking, code, price and payment as they are. Both classes' rows are locked in
 * id order, then the booking's, and every check made again under them; the move is recorded once (`class_place_moves`). The freed
 * place is offered to the first session's waiting list once committed.
 */
export async function movePlace(
  bookingId: number,
  toClassId: number,
  actor: PlaceMoveActor,
  now = new Date()
): Promise<{ ok: true; booking: Booking; from: ClassSession; to: ClassSession } | Refusal> {
  const found = await find(bookingId, actor);
  if ("ok" in found) return found;
  if (!Number.isInteger(toClassId) || toClassId <= 0) return refuse("CLASS_NOT_FOUND");
  const db = getDb();
  let moved: { from: ClassSession; to: ClassSession };
  try {
    moved = await withTransaction(async () => {
      const ids = [found.from.id, toClassId].sort((a, b) => a - b);
      await db.prepare("SELECT id FROM classes WHERE id IN (?, ?) ORDER BY id FOR UPDATE").all(ids[0], ids[1]);
      await db.prepare("SELECT id FROM bookings WHERE id = ? FOR UPDATE").get(bookingId);
      // Everything read again under the locks: the booking, both sessions, and who takes part.
      const booking = await getBookingById(bookingId);
      if (!booking) throw new Refused(refuse("BOOKING_NOT_FOUND"));
      if (booking.classId !== found.from.id) throw new Refused(refuse("PMV_ONCE"));
      const from = await getClass(found.from.id);
      const to = await getClass(toClassId);
      if (!from) throw new Refused(refuse("CLASS_NOT_FOUND"));
      if (!to) throw new Refused(refuse("CLASS_NOT_FOUND"));
      const why = (await placeRefusal(booking, from, now)) ?? (await sessionRefusal(booking, found.who, from, to, now, true)) ?? (await venueRulesRefusal(booking, found.who, to));
      if (why) throw new Refused(why);
      const recorded = await db
        .prepare(
          `INSERT INTO class_place_moves (venue_id, booking_id, from_class_id, to_class_id, from_date, from_start_min, to_date, to_start_min, by_user_id, by_kind)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (booking_id) DO NOTHING`
        )
        .run(from.venueId, booking.id, from.id, to.id, from.date, from.startMin, to.date, to.startMin, actor.kind === "account" ? actor.userId : null, found.who.booker ? "customer" : "guardian");
      if (recorded.changes !== 1) throw new Refused(refuse("PMV_ONCE"));
      // The enrolment moves as a class move moves it (lib/class-moves.ts): court, date, minutes and moments; nothing else.
      const zone = await zoneOf(to.venueId);
      const done = await db
        .prepare("UPDATE bookings SET class_id = ?, court_id = ?, date = ?, start_min = ?, end_min = ?, starts_at = ?, ends_at = ? WHERE id = ? AND class_id = ? AND status = 'confirmed'")
        .run(to.id, to.courtId, to.date, to.startMin, to.endMin, instantOf(to.date, to.startMin, zone).toISOString(), instantOf(to.date, to.endMin, zone).toISOString(), booking.id, from.id);
      if (done.changes !== 1) throw new Refused(refuse("PMV_ONCE"));
      return { from, to: (await getClass(to.id))! };
    });
  } catch (err) {
    if (err instanceof Refused) return err.refusal;
    throw err;
  }
  // The place it left goes to whoever has waited longest, as a cancellation's does.
  await offerClassPlace(moved.from.id);
  return { ok: true, booking: (await getBookingById(bookingId))!, from: (await getClass(moved.from.id))!, to: moved.to };
}

/** Where a place a customer moved came from, by booking, for one session's roster: the date of the session it left. */
export async function placesMovedInto(classId: number): Promise<Map<number, string>> {
  const rows = (await getDb().prepare("SELECT booking_id, from_date FROM class_place_moves WHERE to_class_id = ?").all(classId)) as { booking_id: number; from_date: string }[];
  return new Map(rows.map((r) => [r.booking_id, r.from_date]));
}

/** A manager lets customers move their own place, or stops it, on every session of a weekly class (`PMV_NO_SERIES` for a one-off). */
export async function setClassPlaceMoves(classId: number, on: unknown): Promise<{ ok: true; sessions: number; on: boolean } | Refusal> {
  if (typeof on !== "boolean") return refuse("PMV_SETTING");
  const session = await getClass(classId);
  if (!session) return refuse("CLASS_NOT_FOUND");
  if (!session.seriesCode) return refuse("PMV_NO_SERIES");
  const done = await getDb().prepare("UPDATE classes SET customer_moves = ? WHERE series_code = ?").run(on, session.seriesCode);
  return { ok: true, sessions: done.changes, on };
}

/** An account erased: the moves it made keep their place on the booking and no longer name the account. */
export async function forgetPlaceMovesOfUser(userId: number): Promise<void> {
  await getDb().prepare("UPDATE class_place_moves SET by_user_id = NULL WHERE by_user_id = ?").run(userId);
}
