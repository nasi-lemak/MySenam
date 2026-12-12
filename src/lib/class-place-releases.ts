import { logAction } from "./activity";
import { bookingCancelTerms, lateCancelTerms } from "./cancel-policy";
import { makeupOnBooking } from "./class-makeups";
import { getDb, withTransaction } from "./db";
import { refuse } from "./entitlements";
import { formatMinute } from "./interval";
import { CUSTOMER_TAKES_PART, PARTICIPANT_TAKES_PART, bookingPlaces, guardianshipOf } from "./participants";
import { accountHasBooking, classOfferHolds, getBookingById, getClass, hasOpenHire, offerClassPlace, venueHours } from "./store";
import { slotStartsAt } from "./time";
import type { Booking, ClassSession, Refusal } from "./types";

/**
 * Giving up one session's class place for somebody else (docs/features/programmes.md#giving-up-one-sessions-place), from *Can't
 * come*: the owner's brief of 12 December 2026, item 23. *Can't come* after the cutoff keeps the place (lib/absence-notices.ts); this
 * is the separate, explicit act of letting it go, on the terms the place was sold on, never new ones.
 *
 * - **What it is.** The enrolment for that one session is cancelled as a late cancellation the venue keeps all of
 *   (`late_cancelled = 1`, `late_kept_percent = 100`: the representation a give-back already has, lib/cancel-policy.ts), and a row of
 *   `class_place_releases` says it was given up. **Nothing is refunded**, a pass entry spent on it stays spent, a membership's
 *   monthly place stays used (lib/class-allowances.ts counts a late cancellation), an unused make-up earned by a notice for it lapses
 *   with the place (lib/class-makeups.ts `STANDS`), and a later call-off by the venue refunds only places still booked. The rest of a
 *   term, and every other booking, is untouched.
 * - **Only where the terms sold give nothing better.** Before the cutoff whoever booked it cancels with the venue's refund
 *   (`ABS_CANCEL_INSTEAD`); after it, where the booking's own terms let it be cancelled online for a share back or given back
 *   (`lateCancelTerms`), the card's *Cancel* does that (`RELEASE_CANCEL_LATE`). So this is for the default terms: past the cutoff,
 *   no cancelling online.
 * - **Supported places**: one person's place, paid in full (money, credit or a pass entry), not marked in the register by the venue
 *   nor checked in, no hired kit out, and not one whose session the venue moved and offered everything back for. Refused, with the
 *   reason: a place not yet paid or held for payment, or charged to an account (`RELEASE_UNPAID`: giving it up would cancel what is
 *   owed), a place at no price (a make-up, a membership's included place, a free class: `RELEASE_FREE`, as a late cancellation of a
 *   place nobody paid for would count as a strike), several people on one booking (`RELEASE_SEVERAL`).
 * - **Who.** Only whoever booked it (the account that made it, or by its code and number): a guardian who did not book it gives the
 *   notice but cannot surrender somebody else's place (`RELEASE_NOT_BOOKER`). A child's place given up by the account that booked it
 *   needs that account to be the child's live guardian still (`RELEASE_NOT_GUARDIAN`); by code and number, a child's place is given
 *   up only signed in (`RELEASE_SIGN_IN`), where that can be checked.
 * - **The waiting list first, under the class's lock.** The class's row and then the booking's are locked, every check made again,
 *   the place given up and the class's waiting list offered it (lib/store.ts `offerClassPlace`, the existing offer, which takes the same
 *   lock) in one transaction: an enrolment at the same moment either came first, or finds the place offered or free.
 * - **Taken back** (`takeBackPlace`) until the session starts, only while the place has not been offered to anybody on the waiting
 *   list since it was given up (`RELEASE_OFFERED`) and is still free (`RELEASE_TAKEN`: somebody booked it), under the same locks, so a
 *   place is never held twice. The enrolment is confirmed again as it was: its price, payment, pass entry and make-up as before.
 *
 * Staff see a `class.place_released` (and `class.place_taken_back`) entry in the activity log; nobody is emailed.
 */

/** Who asks: a signed-in account, or the booking's customer by its code and number (My Booking). */
export type ReleaseActor = { kind: "account"; userId: number; name: string } | { kind: "guest"; name: string };

/** What giving the place up does, as the place's own terms give it; said before anything is done. */
export interface ReleaseTerms {
  /** What was paid for it, which is not refunded (0 where a pass entry paid). */
  paid: number;
  /** Paid with a pass entry: the entry stays used. */
  pass: boolean;
  /** One session of a term's enrolment: the other sessions stay booked. */
  term: boolean;
  /** A make-up earned by a notice for this session, not used yet, is lost with the place. */
  makeupLost: boolean;
}

/**
 * On the can't-come card: `open` (it may be given up, and what that does), `not` (why not, for a place a guardian who did not book
 * it sees, or one of a kind not given up this way), `released` (given up: whether it can still be taken back, or why not), or null:
 * before the cutoff for whoever booked it (cancelling is the way), over, or cancelled otherwise.
 */
export type PlaceReleaseState =
  | { status: "open"; terms: ReleaseTerms }
  | { status: "not"; code: string; error: string }
  | { status: "released"; takeBack: true }
  | { status: "released"; takeBack: false; code: string; error: string }
  | null;

interface Who {
  booker: boolean;
  /** The person on the place: null the customer themself (or a participant since erased), or a participant. */
  participantId: number | null;
  places: number;
}

/** Whether this actor speaks for this booking's place at all, and how; null: not theirs to see. */
async function whoIs(booking: Booking, actor: ReleaseActor): Promise<Who | null> {
  const places = await bookingPlaces(booking.id);
  const place = places.find((p) => p.participantId !== null) ?? places[0];
  const participantId = place && !place.customer ? place.participantId : null;
  if (actor.kind === "guest" || (await accountHasBooking(actor.userId, booking.id))) return { booker: true, participantId, places: places.length };
  if (participantId !== null && (await guardianshipOf(actor.userId, participantId, { live: true }))) return { booker: false, participantId, places: places.length };
  return null;
}

/** May this actor surrender this place: whoever booked it, and for a child's place, signed in as one of the child's live guardians. */
async function authorityRefusal(who: Who, actor: ReleaseActor): Promise<Refusal | null> {
  if (!who.booker) return refuse("RELEASE_NOT_BOOKER");
  if (who.participantId === null) return null;
  if (actor.kind === "guest") return refuse("RELEASE_SIGN_IN");
  const self = (await getDb().prepare("SELECT 1 AS x FROM participants WHERE id = ? AND linked_user_id = ?").get(who.participantId, actor.userId)) as { x: number } | undefined;
  if (self) return null;
  return (await guardianshipOf(actor.userId, who.participantId, { live: true })) ? null : refuse("RELEASE_NOT_GUARDIAN");
}

const hoursUntil = async (session: ClassSession, now: Date) =>
  (slotStartsAt(session.date, session.startMin / 60, (await venueHours(session.venueId)).zone).getTime() - now.getTime()) / 3_600_000;

/** Why this place cannot be given up now by this actor, or null. Asked on the card, and again under the locks. */
async function releaseRefusal(booking: Booking, session: ClassSession | null, who: Who, actor: ReleaseActor, now: Date): Promise<Refusal | null> {
  const db = getDb();
  if (!session || booking.classId === null) return refuse("ABS_NOT_CLASS");
  if (booking.status !== "confirmed") return refuse("ALREADY_CANCELLED");
  if (session.status !== "scheduled") return refuse("CLASS_CANCELLED");
  const hours = await hoursUntil(session, now);
  if (hours <= 0) return refuse("ABS_STARTED");
  const authority = await authorityRefusal(who, actor);
  if (authority) return authority;
  // The same test as cancelling (lib/time.ts isWithinCancelWindow): at or beyond the cutoff, it is still free to cancel.
  const terms = await bookingCancelTerms(booking.id);
  if (hours >= (terms?.cutoffHours ?? 0)) return refuse("ABS_CANCEL_INSTEAD");
  // The booking's own terms let it be cancelled online now, for a share back or given back: the card's Cancel does that.
  if (terms && lateCancelTerms(terms) !== null) return refuse("RELEASE_CANCEL_LATE");
  if (who.places !== 1) return refuse("RELEASE_SEVERAL");
  if (await db.prepare("SELECT 1 AS x FROM class_move_offers WHERE booking_id = ? AND cancelled_at IS NULL AND valid_until > ?::timestamptz").get(booking.id, now.toISOString()))
    return refuse("PMV_VENUE_MOVED");
  // The venue's marks come first: a place marked in the register by the desk or the instructor, or checked in, is the venue's.
  const marked =
    (await db.prepare("SELECT 1 AS x FROM attendance_marks WHERE kind = 'class' AND session_id = ? AND booking_id = ? AND marked_by_kind <> 'customer'").get(session.id, booking.id)) ||
    (await db.prepare("SELECT 1 AS x FROM check_ins WHERE booking_id = ?").get(booking.id));
  if (marked) return refuse("ABS_MARKED");
  if (await hasOpenHire(booking.id)) return refuse("KIT_STILL_OUT");
  if (Number(booking.totalPrice) <= 0) return refuse("RELEASE_FREE");
  if (booking.paymentStatus !== "paid") return refuse("RELEASE_UNPAID");
  return null;
}

/** The register keys of the place (lib/attendance.ts), for the make-up a notice for it earned. */
const keyOf = (booking: Booking, who: Who) => (who.participantId !== null ? `p:${booking.id}:${who.participantId}` : `c:${booking.id}`);

async function termsOf(booking: Booking, who: Who, now: Date): Promise<ReleaseTerms> {
  const pass = booking.paidVia === "pass";
  const makeup = await makeupOnBooking(booking.id, [keyOf(booking, who)], now);
  return { paid: pass ? 0 : Number(booking.totalPrice), pass, term: booking.seriesCode !== null, makeupLost: makeup?.status === "available" };
}

interface ReleaseRow {
  id: number;
  released_at: string;
  taken_back_at: string | null;
}

const releaseOf = async (bookingId: number) =>
  (await getDb().prepare("SELECT id, released_at, taken_back_at FROM class_place_releases WHERE booking_id = ?").get(bookingId)) as ReleaseRow | undefined;

/** Why a place given up cannot be taken back now, or null. Asked on the card, and again under the locks. */
async function takeBackRefusal(booking: Booking, session: ClassSession | null, row: ReleaseRow | undefined, who: Who, actor: ReleaseActor, now: Date): Promise<Refusal | null> {
  const db = getDb();
  if (!row || row.taken_back_at !== null || booking.status !== "cancelled") return refuse("RELEASE_NOT_GIVEN_UP");
  if (!session || session.status !== "scheduled") return refuse("CLASS_CANCELLED");
  if ((await hoursUntil(session, now)) <= 0) return refuse("ABS_STARTED");
  const authority = await authorityRefusal(who, actor);
  if (authority) return authority;
  // Offered to somebody on the waiting list since it was given up (whether they took it, let it lapse or still hold it): theirs.
  if (await db.prepare("SELECT 1 AS x FROM waitlist WHERE class_id = ? AND offered_at IS NOT NULL AND offered_at >= ?").get(session.id, row.released_at))
    return refuse("RELEASE_OFFERED");
  // Booked by somebody since, or held by a live offer of a place freed another way: no place to come back to.
  if (session.enrolled + (await classOfferHolds(session.id)) + 1 > session.capacity) return refuse("RELEASE_TAKEN");
  // The same person enrolled again in the meantime: they have their place.
  const again =
    who.participantId !== null
      ? await db.prepare(`SELECT b.id FROM bookings b WHERE b.class_id = ? AND b.status = 'confirmed' AND ${PARTICIPANT_TAKES_PART("b")}`).get(session.id, who.participantId)
      : await db.prepare(`SELECT b.id FROM bookings b WHERE b.class_id = ? AND b.phone_key = phone_key(?) AND b.status = 'confirmed' AND ${CUSTOMER_TAKES_PART("b")}`).get(session.id, booking.phone.trim());
  if (again) return refuse("ALREADY_ENROLLED");
  return null;
}

/** Where giving up this place stands for this actor, for the can't-come card; null where there is nothing to say. */
export async function placeReleaseState(bookingId: number, actor: ReleaseActor, now = new Date()): Promise<PlaceReleaseState> {
  const booking = await getBookingById(bookingId);
  if (!booking || booking.classId === null) return null;
  const who = await whoIs(booking, actor);
  if (!who) return null;
  const session = await getClass(booking.classId);
  if (!session || (await hoursUntil(session, now)) <= 0) return null;
  if (booking.status !== "confirmed") {
    const row = await releaseOf(booking.id);
    if (!row || row.taken_back_at !== null) return null;
    const why = await takeBackRefusal(booking, session, row, who, actor, now);
    // Called off by the venue since: nothing is left to give up or take back.
    if (why?.code === "CLASS_CANCELLED") return null;
    return why ? { status: "released", takeBack: false, code: why.code ?? "", error: why.error } : { status: "released", takeBack: true };
  }
  const why = await releaseRefusal(booking, session, who, actor, now);
  // Before the cutoff, whoever booked it cancels it with the venue's refund: the card already says so.
  if (why?.code === "ABS_CANCEL_INSTEAD" || why?.code === "CLASS_CANCELLED" || why?.code === "ABS_STARTED") return null;
  return why ? { status: "not", code: why.code ?? "", error: why.error } : { status: "open", terms: await termsOf(booking, who, now) };
}

type Found = { booking: Booking; who: Who };

async function find(bookingId: number, actor: ReleaseActor): Promise<Found | Refusal> {
  const booking = await getBookingById(bookingId);
  if (!booking) return refuse("BOOKING_NOT_FOUND");
  const who = await whoIs(booking, actor);
  if (!who) return refuse("BOOKING_NOT_FOUND");
  if (booking.classId === null) return refuse("ABS_NOT_CLASS");
  return { booking, who };
}

/** Lock the class's row, then the booking's (the order every class change takes), and read both again under them. */
async function lockBoth(booking: Booking): Promise<{ booking: Booking; session: ClassSession | null }> {
  const db = getDb();
  await db.prepare("SELECT id FROM classes WHERE id = ? FOR UPDATE").get(booking.classId);
  await db.prepare("SELECT id FROM bookings WHERE id = ? FOR UPDATE").get(booking.id);
  return { booking: (await getBookingById(booking.id))!, session: await getClass(booking.classId as number) };
}

class Undone extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.code ?? "refused");
  }
}

/** As the activity log names a customer's own act (no name: the log outlives an erased account). */
const byCustomer = (actor: ReleaseActor) => ({ id: null, name: actor.kind === "account" ? "Customer, signed in" : "Customer, by booking code" });
const when = (b: Booking) => `${b.date} ${formatMinute(b.startMin)}`;

export type ReleaseResult = { ok: true; booking: Booking; offered: boolean } | Refusal;

/**
 * Give the place up for this one session: the enrolment cancelled with nothing refunded, the waiting list offered the place, in one
 * transaction under the class's and the booking's locks. `offered`: somebody on the waiting list was offered it.
 */
export async function releasePlace(bookingId: number, actor: ReleaseActor, now = new Date()): Promise<ReleaseResult> {
  const found = await find(bookingId, actor);
  if ("ok" in found) return found;
  try {
    const done = await withTransaction(async () => {
      const db = getDb();
      const { booking, session } = await lockBoth(found.booking);
      const why = await releaseRefusal(booking, session, found.who, actor, now);
      if (why) throw new Undone(why);
      const terms = await termsOf(booking, found.who, now);
      const claimed = await db
        .prepare("UPDATE bookings SET status = 'cancelled', late_cancelled = 1, late_kept_percent = 100 WHERE id = ? AND status = 'confirmed'")
        .run(booking.id);
      if (claimed.changes !== 1) throw new Undone(refuse("ALREADY_CANCELLED"));
      // Asked again with the row claimed, as a cancellation asks it: an arrival recorded at the same moment is the venue's.
      if (await db.prepare("SELECT 1 AS x FROM check_ins WHERE booking_id = ?").get(booking.id)) throw new Undone(refuse("ABS_MARKED"));
      await db
        .prepare(
          `INSERT INTO class_place_releases (venue_id, booking_id, class_id, session_date, by_user_id, released_at)
           VALUES (?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT (booking_id) DO UPDATE SET class_id = EXCLUDED.class_id, session_date = EXCLUDED.session_date, by_user_id = EXCLUDED.by_user_id,
             released_at = EXCLUDED.released_at, taken_back_at = NULL`
        )
        .run(session!.venueId, booking.id, session!.id, session!.date, actor.kind === "account" ? actor.userId : null);
      // The class's waiting list, through its own offer and under the same lock: the place is offered before anybody else can take it.
      const offered = (await offerClassPlace(session!.id)) !== null;
      await logAction(byCustomer(actor), {
        venueId: session!.venueId,
        action: "class.place_released",
        bookingCode: booking.code,
        detail: `${session!.name}, ${when(booking)}: given up for this session by its customer, nothing refunded${terms.pass ? " (the pass entry stays used)" : ""}${offered ? "; offered to the waiting list" : ""}`,
      });
      return { booking: { ...booking, status: "cancelled" as const }, offered };
    });
    return { ok: true, ...done };
  } catch (err) {
    if (err instanceof Undone) return err.refusal;
    throw err;
  }
}

/** Take a place given up back, before the session starts, while nobody has been offered it and it is still free. */
export async function takeBackPlace(bookingId: number, actor: ReleaseActor, now = new Date()): Promise<{ ok: true; booking: Booking } | Refusal> {
  const found = await find(bookingId, actor);
  if ("ok" in found) return found;
  try {
    return await withTransaction(async () => {
      const db = getDb();
      const { booking, session } = await lockBoth(found.booking);
      const row = await releaseOf(booking.id);
      const why = await takeBackRefusal(booking, session, row, found.who, actor, now);
      if (why) throw new Undone(why);
      const back = await db
        .prepare("UPDATE bookings SET status = 'confirmed', late_cancelled = 0, late_kept_percent = NULL WHERE id = ? AND status = 'cancelled' AND late_cancelled = 1")
        .run(booking.id);
      if (back.changes !== 1) throw new Undone(refuse("RELEASE_NOT_GIVEN_UP"));
      await db.prepare("UPDATE class_place_releases SET taken_back_at = datetime('now') WHERE id = ?").run(row!.id);
      await logAction(byCustomer(actor), {
        venueId: session!.venueId,
        action: "class.place_taken_back",
        bookingCode: booking.code,
        detail: `${session!.name}, ${when(booking)}: taken back by its customer before anybody was offered it`,
      });
      return { ok: true as const, booking: { ...booking, status: "confirmed" as const } };
    });
  } catch (err) {
    if (err instanceof Undone) return err.refusal;
    throw err;
  }
}
