import { getDb, withTransaction } from "./db";
import { refuse } from "./entitlements";
import { policyCheck } from "./limits";
import { guardianshipOf, PARTICIPANT_TAKES_PART } from "./participants";
import { accountHasBooking, classOfferHolds, enrolPeople, getBookingById, getClass, venueHours } from "./store";
import { addDays, localDateOf, slotStartsAt } from "./time";
import type { Booking, ClassSession, Refusal } from "./types";
import { waiverRefusal } from "./waivers";

/**
 * Make-ups for an absence told in advance (the owner's decision of 21 November 2026; docs/features/programmes.md#make-ups).
 *
 * - **Offered by the class.** A manager turns it on for a weekly class (`classes.makeup_days`, on every session of its series, off by
 *   default) with a number of days; the desk does not (lib/roles.ts).
 * - **Earned** by an absence notice given after the venue's free-cancellation cutoff and before the session starts
 *   (lib/absence-notices.ts `giveNotice`), on a session of a class that offers one: one make-up for that place, recorded with the
 *   notice, the booking's place, the session and an expiry (the missed session's date plus the class's days). Once per notice.
 * - **Withdrawn** while unused when the notice is taken back (the customer's *Coming after all?*) or the venue marks over it with
 *   anything but excused (lib/attendance.ts). Once used, the notice is not taken back (`ABS_MAKEUP_USED`); a mark over it leaves the
 *   make-up place as it is.
 * - **Used** for one place in another session of the same class (its series) on or before the expiry, that has room, by whoever may
 *   act for the place: the booking's own customer (the account that made it, or by its code and number), or a live guardian of the
 *   child on it. It is an ordinary enrolment (lib/store.ts `enrolPeople`: the class's row lock, its capacity and waiting-list holds, a
 *   members' class's membership, the venue's house rules, its waiver) at a price of nothing, the make-up locked and marked used in
 *   the same transaction, so it gives one place once. No payment, refund, pass entry, credit or receipt; the missed session's place
 *   stays as it was, and nothing is offered to a waiting list.
 * - **Given back** when its place is cancelled by the venue, or by its customer before the cutoff (`restoreMakeupTx`): unused again,
 *   its expiry kept, or 7 days from the cancellation where that has passed. A customer's cancellation after the cutoff loses it.
 * - **Expired**: a make-up past its last day cannot be used and says so; nothing runs to expire it, every check compares dates.
 *
 * Everything here rests on the customer's word, as the notice does.
 */

export type MakeupStatus = "available" | "used" | "expired";

export interface Makeup {
  id: number;
  /** The enrolment whose session was missed. */
  bookingId: number;
  bookingCode: string;
  /** The missed session. */
  classId: number;
  className: string;
  venueName: string;
  missedDate: string;
  /** The last day a session may be on to be made up in. */
  expiresOn: string;
  status: MakeupStatus;
  /** Whom it is for, where that is a child on the place (shown to their guardians only); null for the customer's own place. */
  forName: string | null;
  participantId: number | null;
  /** The session it was used in, and the make-up place's code. */
  used: { classId: number; date: string; startMin: number; bookingCode: string | null } | null;
}

/** Who asks: a signed-in account, or the missed booking's own customer by its code and number (My Booking). */
export type MakeupActor = { kind: "account"; userId: number } | { kind: "guest"; bookingId: number };

interface MakeupRow {
  id: number;
  venue_id: number;
  class_id: number;
  series_code: string;
  booking_id: number;
  person_key: string;
  participant_id: number | null;
  missed_date: string;
  expires_on: string;
  withdrawn_at: unknown;
  used_at: unknown;
  used_booking_id: number | null;
  used_class_id: number | null;
  /** Withdrawn, or unused with the missed booking cancelled since (`STANDS`). */
  gone: boolean;
}

/**
 * A make-up stands while it is not withdrawn and, until it is used, while the missed booking is still confirmed: a place cancelled after
 * the notice (a late cancel the venue's terms allow, or the venue calling the session off, which refunds it) takes its unused make-up
 * with it, so nobody is both refunded and given a place.
 */
const STANDS = (alias = "class_makeups") =>
  `${alias}.withdrawn_at IS NULL AND (${alias}.used_at IS NOT NULL OR EXISTS (SELECT 1 FROM bookings bm WHERE bm.id = ${alias}.booking_id AND bm.status = 'confirmed'))`;

const SELECT = `SELECT id, venue_id, class_id, series_code, booking_id, person_key, participant_id, missed_date, expires_on, withdrawn_at, used_at,
                       used_booking_id, used_class_id, NOT (${STANDS()}) AS gone FROM class_makeups`;

const zoneOf = async (venueId: number) => (await venueHours(venueId)).zone;

function statusOf(r: Pick<MakeupRow, "used_at" | "expires_on">, today: string): MakeupStatus {
  if (r.used_at) return "used";
  return today > r.expires_on ? "expired" : "available";
}

async function describe(r: MakeupRow, now: Date): Promise<Makeup> {
  const db = getDb();
  const missed = (await db
    .prepare("SELECT cl.name, v.name AS venue, b.code FROM classes cl JOIN courts c ON c.id = cl.court_id JOIN venues v ON v.id = c.venue_id JOIN bookings b ON b.id = ? WHERE cl.id = ?")
    .get(r.booking_id, r.class_id)) as { name: string; venue: string; code: string } | undefined;
  const forName =
    r.participant_id !== null
      ? (((await db.prepare("SELECT name FROM booking_participants WHERE booking_id = ? AND participant_id = ?").get(r.booking_id, r.participant_id)) as { name: string | null } | undefined)?.name ??
        ((await db.prepare("SELECT display_name AS name FROM participants WHERE id = ?").get(r.participant_id)) as { name: string } | undefined)?.name ??
        null)
      : null;
  let used: Makeup["used"] = null;
  if (r.used_at && r.used_class_id !== null) {
    const at = (await db
      .prepare("SELECT cl.date, cl.start_min, b.code FROM classes cl LEFT JOIN bookings b ON b.id = ? WHERE cl.id = ?")
      .get(r.used_booking_id, r.used_class_id)) as { date: string; start_min: number; code: string | null } | undefined;
    if (at) used = { classId: r.used_class_id, date: at.date, startMin: at.start_min, bookingCode: at.code };
  }
  return {
    id: r.id,
    bookingId: r.booking_id,
    bookingCode: missed?.code ?? "",
    classId: r.class_id,
    className: missed?.name ?? "",
    venueName: missed?.venue ?? "",
    missedDate: r.missed_date,
    expiresOn: r.expires_on,
    status: statusOf(r, localDateOf(now.toISOString(), await zoneOf(r.venue_id))),
    forName,
    participantId: r.participant_id,
    used,
  };
}

// ------------------------------------------------------------------ the class's setting (a manager's)

/**
 * Turn make-ups on (`days`, 1 to 365) or off (null) for a weekly class: every session of its series, as its other settings are kept.
 * A one-off session has no other session to make up in (`MAKEUP_NO_SERIES`). Make-ups already earned keep their expiry.
 */
export async function setClassMakeups(classId: number, days: unknown): Promise<{ ok: true; sessions: number; days: number | null } | Refusal> {
  const session = await getClass(classId);
  if (!session) return refuse("CLASS_NOT_FOUND");
  if (!session.seriesCode) return refuse("MAKEUP_NO_SERIES");
  const n = days === null ? null : Number(days);
  if (n !== null && (!Number.isInteger(n) || n < 1 || n > 365)) return refuse("MAKEUP_DAYS");
  const done = await getDb().prepare("UPDATE classes SET makeup_days = ? WHERE series_code = ?").run(n, session.seriesCode);
  return { ok: true, sessions: done.changes, days: n };
}

// ------------------------------------------------------------------ earned and withdrawn (in the register's own transaction)

/**
 * Inside the transaction that records a customer's notice (lib/attendance.ts `recordAbsenceNotice`): earn one make-up for this place
 * on this session, where its class offers make-ups. Called only for a notice given after the cutoff and before the start
 * (lib/absence-notices.ts decides). A live one for the place already stands: nothing more.
 */
export async function earnMakeupTx(
  session: { id: number; venueId: number; date: string },
  person: { key: string; bookingId: number; participantId: number | null; userId: number | null },
  markId: number | null,
  now: Date
): Promise<boolean> {
  const db = getDb();
  const cls = (await db.prepare("SELECT makeup_days, series_code FROM classes WHERE id = ?").get(session.id)) as { makeup_days: number | null; series_code: string | null } | undefined;
  if (!cls?.makeup_days || !cls.series_code) return false;
  const made = await db
    .prepare(
      `INSERT INTO class_makeups (venue_id, class_id, series_code, booking_id, person_key, participant_id, user_id, mark_id, missed_date, expires_on, earned_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::timestamptz)
       ON CONFLICT (class_id, person_key) WHERE withdrawn_at IS NULL DO NOTHING`
    )
    .run(
      session.venueId, session.id, cls.series_code, person.bookingId, person.key, person.participantId, person.participantId === null ? person.userId : null,
      markId, session.date, addDays(session.date, cls.makeup_days), now.toISOString()
    );
  return made.changes > 0;
}

/** A use of a make-up refused a withdrawal of its notice: thrown inside the transaction so nothing of it is kept. */
export class MakeupInUse extends Error {
  constructor() {
    super("ABS_MAKEUP_USED");
  }
}

/**
 * Inside the register's transaction: the notice for these places is gone (taken back) or marked over. Each live make-up earned on them
 * is locked; unused ones are withdrawn. A used one: taking the notice back is refused (`MakeupInUse`, thrown so the transaction keeps
 * nothing), a mark over it leaves the make-up place as it is.
 */
export async function withdrawMakeupsTx(classId: number, keys: string[], why: "taken_back" | "marked_over", now: Date): Promise<number> {
  if (keys.length === 0) return 0;
  const db = getDb();
  const rows = (await db
    .prepare(`SELECT id, used_at FROM class_makeups WHERE class_id = ? AND withdrawn_at IS NULL AND person_key IN (${keys.map(() => "?").join(",")}) FOR UPDATE`)
    .all(classId, ...keys)) as { id: number; used_at: unknown }[];
  if (why === "taken_back" && rows.some((r) => r.used_at)) throw new MakeupInUse();
  let n = 0;
  for (const r of rows) {
    if (r.used_at) continue;
    await db.prepare("UPDATE class_makeups SET withdrawn_at = ?::timestamptz, withdrawn_why = ? WHERE id = ?").run(now.toISOString(), why, r.id);
    n++;
  }
  return n;
}

// ------------------------------------------------------------------ used (in the enrolment's own transaction)

/**
 * Inside the enrolment's transaction, after the class's row lock (lib/store.ts `enrolPeopleOnce`): this make-up locked, unused and
 * live, for this session (another of the same class, on or before its last day). A refusal where not.
 */
export async function holdMakeupTx(makeupId: number, session: ClassSession): Promise<Refusal | null> {
  const row = (await getDb().prepare(`${SELECT} WHERE id = ? FOR UPDATE`).get(makeupId)) as MakeupRow | undefined;
  if (!row || row.gone) return refuse("MAKEUP_NOT_FOUND");
  if (row.used_at) return refuse("MAKEUP_USED");
  return placeRefusal(row, session, new Date());
}

/** Inside the same transaction: the make-up used, by this place. Never twice (`used_at` is set only where it was not). */
export async function markMakeupUsedTx(makeupId: number, bookingId: number, classId: number, byUserId: number | null): Promise<void> {
  const done = await getDb()
    .prepare("UPDATE class_makeups SET used_at = now(), used_booking_id = ?, used_class_id = ?, used_by_user_id = ? WHERE id = ? AND used_at IS NULL AND withdrawn_at IS NULL")
    .run(bookingId, classId, byUserId, makeupId);
  if (done.changes !== 1) throw new Error("A make-up was used twice under its own lock.");
}

/** How long a make-up given back after its last day has passed stays usable, from the cancellation. */
export const RESTORED_DAYS = 7;

/**
 * Inside the transaction that cancels a booking, with its row claimed (lib/store.ts: `customerCancel` before the cutoff,
 * `adminCancelBooking` for staff and the venue, `cancelClassSession`): where the booking is a make-up place, its make-up, locked,
 * comes back unused, keeping its expiry, or `RESTORED_DAYS` from the cancellation where that has passed. A booking that is no
 * make-up place, or one already given back, changes nothing (the make-up no longer points at it). A customer's cancellation after
 * the cutoff does not call this: the make-up is lost, as a late cancellation loses a paid place.
 */
export async function restoreMakeupTx(bookingId: number, now = new Date()): Promise<boolean> {
  const db = getDb();
  const row = (await db.prepare("SELECT id, venue_id, expires_on FROM class_makeups WHERE used_booking_id = ? AND used_at IS NOT NULL FOR UPDATE").get(bookingId)) as
    | { id: number; venue_id: number; expires_on: string }
    | undefined;
  if (!row) return false;
  const today = localDateOf(now.toISOString(), await zoneOf(row.venue_id));
  const expires = row.expires_on < today ? addDays(today, RESTORED_DAYS) : row.expires_on;
  const done = await db
    .prepare(
      `UPDATE class_makeups SET used_at = NULL, used_booking_id = NULL, used_class_id = NULL, used_by_user_id = NULL, expires_on = ?,
              restores = restores + 1, restored_at = ?::timestamptz
        WHERE id = ? AND used_booking_id = ?`
    )
    .run(expires, now.toISOString(), row.id, bookingId);
  return done.changes === 1;
}

/** Why this session cannot be the make-up's, or null: another session of the same class, still to start, on or before its last day. */
async function placeRefusal(row: MakeupRow, session: ClassSession, now: Date): Promise<Refusal | null> {
  const zone = await zoneOf(row.venue_id);
  if (localDateOf(now.toISOString(), zone) > row.expires_on) return refuse("MAKEUP_EXPIRED");
  if (session.id === row.class_id || session.seriesCode !== row.series_code || session.venueId !== row.venue_id) return refuse("MAKEUP_OTHER_CLASS");
  if (session.date > row.expires_on) return refuse("MAKEUP_OUT_OF_WINDOW", { date: row.expires_on });
  if (session.status !== "scheduled") return refuse("CLASS_CANCELLED");
  if (slotStartsAt(session.date, session.startMin / 60, zone).getTime() <= now.getTime()) return refuse("CLASS_STARTED");
  return null;
}

// ------------------------------------------------------------------ the customer's side

/** Whether this actor may use (and see) this make-up: the missed booking's own customer, or a live guardian of the child on its place. */
async function holds(row: MakeupRow, actor: MakeupActor): Promise<{ booker: boolean } | null> {
  if (actor.kind === "guest") return actor.bookingId === row.booking_id ? { booker: true } : null;
  if (await accountHasBooking(actor.userId, row.booking_id)) return { booker: true };
  if (row.participant_id !== null && (await guardianshipOf(actor.userId, row.participant_id, { live: true }))) return { booker: false };
  return null;
}

async function rowFor(makeupId: number, actor: MakeupActor): Promise<{ row: MakeupRow; booker: boolean } | Refusal> {
  if (!Number.isInteger(makeupId) || makeupId <= 0) return refuse("MAKEUP_NOT_FOUND");
  const row = (await getDb().prepare(`${SELECT} WHERE id = ?`).get(makeupId)) as MakeupRow | undefined;
  if (!row || row.gone) return refuse("MAKEUP_NOT_FOUND");
  const may = await holds(row, actor);
  return may ? { row, booker: may.booker } : refuse("MAKEUP_NOT_FOUND");
}

/** The live make-up earned on this booking's place(s) that this actor speaks for, if any (the can't-come card). */
export async function makeupOnBooking(bookingId: number, keys: string[], now = new Date()): Promise<Makeup | null> {
  if (keys.length === 0) return null;
  const row = (await getDb()
    .prepare(`${SELECT} WHERE booking_id = ? AND ${STANDS()} AND person_key IN (${keys.map(() => "?").join(",")}) ORDER BY id DESC LIMIT 1`)
    .get(bookingId, ...keys)) as MakeupRow | undefined;
  return row ? describe(row, now) : null;
}

/**
 * The live make-ups this account may see: those on its own bookings' places, and those of the children it is a live guardian of,
 * whoever booked them. Newest first; the account page's list (the default) keeps those still to use and those used or expired in the
 * last 30 days, the data export (`all`) every one.
 */
export async function makeupsForAccount(userId: number, now = new Date(), all = false): Promise<Makeup[]> {
  const recent = all ? "" : " AND expires_on >= ?";
  const rows = (await getDb()
    .prepare(
      `${SELECT} WHERE ${STANDS()}${recent} AND (
          booking_id IN (SELECT b.id FROM bookings b WHERE b.user_id = ?)
          OR participant_id IN (SELECT g.participant_id FROM participant_guardians g
                                 WHERE g.user_id = ? AND g.revoked_at IS NULL AND g.suspended_at IS NULL AND g.archived_at IS NULL))
        ORDER BY id DESC${all ? "" : " LIMIT 50"}`
    )
    .all(...(all ? [] : [addDays(localDateOf(now.toISOString()), -30)]), userId, userId)) as MakeupRow[];
  const out: Makeup[] = [];
  for (const r of rows) if (await holds(r, { kind: "account", userId })) out.push(await describe(r, now));
  return out;
}

/** The make-up on a booking for its own customer by code and number (My Booking). */
export async function makeupForGuest(bookingId: number, now = new Date()): Promise<Makeup | null> {
  const row = (await getDb().prepare(`${SELECT} WHERE booking_id = ? AND ${STANDS()} ORDER BY id DESC LIMIT 1`).get(bookingId)) as MakeupRow | undefined;
  return row ? describe(row, now) : null;
}

export interface MakeupSession {
  classId: number;
  date: string;
  startMin: number;
  endMin: number;
  where: string;
  placesLeft: number;
}

/**
 * The sessions this make-up may be used in: the same class's other sessions still to start, on or before its last day, with a place
 * free (counting the waiting list's live offers, as an enrolment does), that the person is not in already. Soonest first.
 */
export async function makeupOptions(makeupId: number, actor: MakeupActor, now = new Date()): Promise<{ ok: true; makeup: Makeup; sessions: MakeupSession[] } | Refusal> {
  const found = await rowFor(makeupId, actor);
  if ("ok" in found) return found;
  const { row } = found;
  const makeup = await describe(row, now);
  if (makeup.status !== "available") return { ok: true, makeup, sessions: [] };
  const booking = await getBookingById(row.booking_id);
  const db = getDb();
  const ids = (await db
    .prepare(
      `SELECT cl.id FROM classes cl
        WHERE cl.series_code = ? AND cl.id <> ? AND cl.status = 'scheduled' AND cl.date <= ? AND cl.date >= ?
          AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.class_id = cl.id AND b.status = 'confirmed' AND ${
            row.participant_id !== null ? PARTICIPANT_TAKES_PART("b") : "b.phone_key = phone_key(?) AND NOT EXISTS (SELECT 1 FROM booking_participants bpx WHERE bpx.booking_id = b.id AND bpx.takes_part_as = 'participant')"
          })
        ORDER BY cl.date, cl.start_min`
    )
    .all(row.series_code, row.class_id, row.expires_on, localDateOf(now.toISOString(), await zoneOf(row.venue_id)), row.participant_id ?? booking?.phone ?? "")) as { id: number }[];
  const sessions: MakeupSession[] = [];
  for (const { id } of ids) {
    const c = await getClass(id);
    if (!c || (await placeRefusal(row, c, now))) continue;
    const left = c.capacity - c.enrolled - (await classOfferHolds(c.id));
    if (left <= 0) continue;
    sessions.push({ classId: c.id, date: c.date, startMin: c.startMin, endMin: c.endMin, where: c.courtName, placesLeft: left });
  }
  return { ok: true, makeup, sessions };
}

/**
 * Use a make-up: one place in that session, for the person whose place earned it, at no price. The venue's rules for booking a class
 * are asked as an enrolment online asks them (lib/limits.ts `policyCheck`: the venue open, a members-only venue's access, its house
 * rules, a refused number, strikes; its waiver), then the enrolment itself (`enrolPeople`: the class's row lock and capacity, a
 * members' class's membership), with the make-up locked and marked used in its transaction. The booking is made in the name and number
 * of whoever uses it: the missed booking's own, or a co-guardian's own account's.
 */
export async function takeMakeup(
  makeupId: number,
  classId: number,
  actor: MakeupActor,
  now = new Date()
): Promise<{ ok: true; booking: Booking; session: ClassSession; makeup: Makeup } | Refusal> {
  const found = await rowFor(makeupId, actor);
  if ("ok" in found) return found;
  const { row, booker } = found;
  if (row.used_at) return refuse("MAKEUP_USED");
  const session = await getClass(classId);
  if (!session) return refuse("CLASS_NOT_FOUND");
  const wrong = await placeRefusal(row, session, now);
  if (wrong) return wrong;
  const missed = await getBookingById(row.booking_id);
  if (!missed) return refuse("MAKEUP_NOT_FOUND");
  // Who books it: the missed booking's customer, or a co-guardian as themself.
  let contact = { name: missed.name, phone: missed.phone, email: missed.email ?? undefined };
  const userId = actor.kind === "account" ? actor.userId : undefined;
  if (!booker && actor.kind === "account") {
    const u = (await getDb().prepare("SELECT name, phone, email FROM users WHERE id = ?").get(actor.userId)) as { name: string; phone: string | null; email: string | null } | undefined;
    if (!u?.phone) return refuse("PHONE_NEEDED");
    contact = { name: u.name, phone: u.phone, email: u.email ?? undefined };
  }
  const child = row.participant_id !== null ? { id: row.participant_id, name: (await describe(row, now)).forName ?? "" } : null;
  const answer = await policyCheck("customer", {
    venueId: session.venueId,
    phone: contact.phone,
    signedIn: actor.kind === "account",
    userId: userId ?? null,
    dates: [session.date],
    canPayOnline: false,
    placesForOthers: child !== null,
    participants: child ? [child] : [],
    customerTakesPart: child === null,
  });
  if (answer.refusal) return answer.refusal;
  const unsigned = await waiverRefusal(session.venueId, contact.phone, false, child?.id ?? null);
  if (unsigned) return unsigned;
  const made = await enrolPeople({
    classId: session.id,
    name: contact.name,
    phone: contact.phone,
    email: contact.email,
    userId,
    people: [child],
    addedBy: { userId: userId ?? null },
    madeOn: "customer",
    makeup: { id: row.id, byUserId: userId ?? null },
  });
  if (!made.ok) return made;
  const after = (await getDb().prepare(`${SELECT} WHERE id = ?`).get(row.id)) as MakeupRow;
  return { ok: true, booking: made.bookings[0], session: (await getClass(session.id))!, makeup: await describe(after, now) };
}

// ------------------------------------------------------------------ the venue's side

export interface MakeupMark {
  /** A make-up place: the missed session it makes up for. */
  of: { classId: number; date: string } | null;
  /** On a missed session: the make-up the notice earned, its last day, and where it was used. */
  earned: { until: string; usedOn: string | null; status: MakeupStatus } | null;
}

/**
 * What the register and the roster show of make-ups on one class session: by booking, the make-up places in it (with the session
 * each makes up for), and by register key, the make-ups earned on it. Withdrawn ones are not shown.
 */
export async function makeupsOfSession(classId: number, now = new Date()): Promise<{ places: Map<number, { classId: number; date: string }>; earned: Map<string, MakeupMark["earned"]> }> {
  const db = getDb();
  const placeRows = (await db
    .prepare("SELECT used_booking_id, class_id, missed_date FROM class_makeups WHERE used_class_id = ? AND used_booking_id IS NOT NULL")
    .all(classId)) as { used_booking_id: number; class_id: number; missed_date: string }[];
  const places = new Map(placeRows.map((r) => [r.used_booking_id, { classId: r.class_id, date: r.missed_date }]));
  const earnedRows = (await db
    .prepare(
      `SELECT m.person_key, m.expires_on, m.used_at, m.venue_id, u.date AS used_on FROM class_makeups m LEFT JOIN classes u ON u.id = m.used_class_id
        WHERE m.class_id = ? AND ${STANDS("m")}`
    )
    .all(classId)) as { person_key: string; expires_on: string; used_at: unknown; venue_id: number; used_on: string | null }[];
  const earned = new Map<string, MakeupMark["earned"]>();
  for (const r of earnedRows) earned.set(r.person_key, { until: r.expires_on, usedOn: r.used_at ? r.used_on : null, status: statusOf(r, localDateOf(now.toISOString(), await zoneOf(r.venue_id))) });
  return { places, earned };
}

/** An account erased: the make-ups keep their place on the booking and no longer name the account. */
export async function forgetMakeupsOfUser(userId: number): Promise<void> {
  await withTransaction(async () => {
    const db = getDb();
    await db.prepare("UPDATE class_makeups SET user_id = NULL WHERE user_id = ?").run(userId);
    await db.prepare("UPDATE class_makeups SET used_by_user_id = NULL WHERE used_by_user_id = ?").run(userId);
  });
}
