import { getDb, withTransaction } from "./db";
import type { Turnover } from "./booking-rules";
import { LATEST_MINUTE, freeWithin, instantOf, merge, minuteOfDay, overlaps, rangeLiteral, type Span } from "./interval";
import { READ_THROUGH_DAYS } from "./claims-archive";
import { sweepExpiredHolds } from "./ladder-hold-sweep";
import { expireRecruitmentGrants, releaseRecruitmentClaimSource } from "./recruitment-release-db";

/**
 * Claims: everything that occupies a court's time, as exact intervals
 * (db/migrations/0089; ADR 0010). This module writes and reads them; what is
 * allowed to be booked is lib/booking-policy.ts, and the business rules
 * around a booking are lib/store.ts.
 *
 * The database is what refuses a double booking: the exclusion constraint
 * on spaces, the separation constraint on spaces, the capacity trigger on
 * shared facilities and the constraints keeping a facility clear while it is
 * turned over, raise `23P01` however the claim was written. Everything
 * here that reads is for showing and choosing; nothing that reads is trusted
 * to have kept a conflict out.
 */

export type ClaimKind = "booking" | "offer" | "class" | "block" | "outage" | "move" | "approval" | "recruitment";

/** What a claim belongs to. */
export type ClaimSource =
  | { kind: "booking"; bookingId: number }
  | { kind: "offer"; waitlistId: number }
  | { kind: "class"; classId: number }
  | { kind: "block"; blockId: number }
  | { kind: "outage"; outageId: number }
  /** A proposed new time for an open game's booking, held while its players answer (lib/game-moves.ts). */
  | { kind: "move"; moveId: number }
  /** A slot asked for with an approval request, held while it is reviewed (lib/approvals.ts). */
  | { kind: "approval"; approvalId: number }
  /** Staged source: a finite, unbooked recruitment hold, not a booking. */
  | { kind: "recruitment"; recruitmentHoldId: number };

/**
 * What a claim keeps around its time (docs/architecture/booking-time-model.md#buffers-separation-and-operational-time).
 * `before`/`after`: operational time (setting up, cleaning), held as part of
 * the claim and adding up with a neighbour's. `sepBefore`/`sepAfter`: minimum
 * separation, which does not add up: two neighbours need the larger of the two
 * that face each other. On a shared facility, `turnover` says what both
 * apply to: each place a booking takes ("place": held as places, added
 * together; "unit": held as places, the longer of the two each side), or the
 * whole facility ("facility": kept clear of everybody, the larger separation
 * and the operational time added up, as on a court of one place).
 */
export interface Buffers {
  before: number;
  after: number;
  sepBefore?: number;
  sepAfter?: number;
  turnover?: Turnover;
}

/**
 * How far a claim with these buffers holds its places either side of its
 * time (its `occupied`): on a court of one place, its operational time; on a
 * shared facility, by its turnover (docs/architecture/booking-time-model.md#shared-facilities-how-they-are-turned-over).
 * Separation on a court of one place, and everything on a facility turned
 * over whole, is kept apart from `occupied`, by the database's gap constraints.
 */
export function placesHeld(capacity: number, b: Buffers): { before: number; after: number } {
  if (capacity === 1) return { before: b.before, after: b.after };
  const sepBefore = b.sepBefore ?? 0;
  const sepAfter = b.sepAfter ?? 0;
  switch (b.turnover ?? "place") {
    case "facility":
      return { before: 0, after: 0 };
    case "unit":
      // The least a count of places can hold and still keep every neighbour as far as both of them ask.
      return { before: Math.max(b.before, sepBefore), after: Math.max(b.after, sepAfter) };
    default:
      return { before: b.before + sepBefore, after: b.after + sepAfter };
  }
}

/** A court as claims need it. */
export interface ClaimCourt {
  id: number;
  venueId: number;
  capacity: number;
}

/** Did the database refuse this for overlapping something, or for want of room? */
export function isConflict(err: unknown): boolean {
  return (err as { code?: string } | null)?.code === "23P01";
}

/**
 * The spaces a court covers: its own, and those of courts it lies over.
 * Shared facilities have none. The database gives a court its own space
 * when it is made or its capacity changes (trigger `courts_own_space`);
 * links add other courts' spaces (lib/court-links.ts).
 */
export async function spacesOf(courtId: number): Promise<number[]> {
  const rows = (await getDb().prepare("SELECT space_id FROM court_spaces WHERE court_id = ? ORDER BY space_id").all(courtId)) as {
    space_id: number;
  }[];
  return rows.map((r) => r.space_id);
}

/**
 * Claims on the same thing queue rather than deadlock (B14). Two transactions
 * inserting overlapping claims at once each see the other's uncommitted row
 * under the exclusion constraint and wait for each other; Postgres breaks that
 * after a second by killing one, and the retries meet again. So before writing,
 * a transaction takes a lock on each space (or shared court, or coach) it is
 * about to claim, always in ascending order within each kind, spaces before
 * courts before coaches: the second one waits for the first to finish, then
 * finds the time taken and is refused at once. Transaction-scoped advisory
 * locks: released at commit or rollback, nothing stored.
 */
const LOCK = { space: 1, court: 2, coach: 3 } as const;

async function lockAll(kind: keyof typeof LOCK, ids: number[]): Promise<void> {
  const db = getDb();
  for (const id of [...new Set(ids)].sort((a, b) => a - b)) await db.prepare("SELECT pg_advisory_xact_lock(?, ?)").get(LOCK[kind], id);
}

/** Lock what claims on these courts would take: their spaces, or the courts themselves where they sell places. */
export async function lockCourts(courts: ClaimCourt[]): Promise<void> {
  const exclusive = courts.filter((c) => c.capacity === 1).map((c) => c.id);
  if (exclusive.length > 0) {
    const rows = (await getDb()
      .prepare(`SELECT space_id FROM court_spaces WHERE court_id IN (${exclusive.map(() => "?").join(",")})`)
      .all(...exclusive)) as { space_id: number }[];
    await lockAll("space", rows.map((r) => r.space_id));
  }
  await lockAll("court", courts.filter((c) => c.capacity > 1).map((c) => c.id));
}

/** Lock a coach's time before claiming it (after any court, so the order holds). */
export async function lockCoach(coachId: number): Promise<void> {
  await lockAll("coach", [coachId]);
}

const SOURCE_COLUMN: Record<ClaimKind, string> = {
  booking: "booking_id",
  offer: "waitlist_id",
  class: "class_id",
  block: "block_id",
  outage: "outage_id",
  move: "move_id",
  approval: "approval_id",
  recruitment: "recruitment_hold_id",
};
const sourceId = (s: ClaimSource): number =>
  s.kind === "booking"
    ? s.bookingId
    : s.kind === "offer"
      ? s.waitlistId
      : s.kind === "class"
        ? s.classId
        : s.kind === "block"
          ? s.blockId
          : s.kind === "move"
            ? s.moveId
            : s.kind === "approval"
              ? s.approvalId
              : s.kind === "recruitment"
                ? s.recruitmentHoldId
                : s.outageId;

/**
 * Claim `span` of business day `date` on a court for `source`: each of its
 * spaces, or `places` of a shared facility. Throws the database's `23P01`
 * when anything is in the way (see `isConflict`); run it inside the
 * transaction that writes what it belongs to.
 */
export async function claim(input: {
  court: ClaimCourt;
  source: ClaimSource;
  date: string;
  span: Span;
  zone: string;
  /** Operational time before and after: held with the claim, adding up with its neighbours'. */
  bufferBefore?: number;
  bufferAfter?: number;
  /** Minimum separation before and after: the larger of two facing ones applies (on a shared facility, by its turnover). */
  separationBefore?: number;
  separationAfter?: number;
  /** On a shared facility, what the buffers apply to (`placesHeld`); "place" unless said. */
  turnover?: Turnover;
  /** For a shared facility: how many places (a booking takes one; a class or a whole block, all). */
  places?: number;
  expiresAt?: Date | null;
  /** An open-ended claim (an outage with no last day). */
  openEnded?: boolean;
  /** Only these of the court's spaces (a proposed move beside a booking that already holds the rest). */
  onlySpaces?: number[];
}): Promise<void> {
  if (input.source.kind === "recruitment" &&
      (input.court.capacity !== 1 || !input.expiresAt || input.openEnded || input.onlySpaces !== undefined))
    throw new Error("Recruitment holds require a finite whole-court claim with an expiry");
  const db = getDb();
  const sepBefore = input.separationBefore ?? 0;
  const sepAfter = input.separationAfter ?? 0;
  const operational = { before: input.bufferBefore ?? 0, after: input.bufferAfter ?? 0 };
  // A facility turned over whole holds places for its time only, and keeps the facility clear around it (facility_gaps).
  const wide = input.court.capacity > 1 && input.turnover === "facility";
  const { before, after } = placesHeld(input.court.capacity, { ...operational, sepBefore, sepAfter, turnover: input.turnover });
  const during = input.openEnded
    ? `[${instantOf(input.date, input.span.start, input.zone).toISOString()},)`
    : rangeLiteral(input.date, input.span.start, input.span.end, input.zone);
  const occupied = input.openEnded
    ? `[${instantOf(input.date, input.span.start - before, input.zone).toISOString()},)`
    : rangeLiteral(input.date, input.span.start - before, input.span.end + after, input.zone);
  const column = SOURCE_COLUMN[input.source.kind];
  const expires = input.expiresAt ? input.expiresAt.toISOString() : null;
  const spaces = input.court.capacity === 1 ? (await spacesOf(input.court.id)).filter((s) => !input.onlySpaces || input.onlySpaces.includes(s)) : [];
  if (input.court.capacity === 1) await lockAll("space", spaces);
  else await lockAll("court", [input.court.id]);
  if (input.court.capacity === 1) {
    if (spaces.length === 0) throw new Error(`Court ${input.court.id} has no space`);
    const insert = async () => {
      for (const space of spaces)
        await db
          .prepare(
            `INSERT INTO claims (venue_id, court_id, space_id, kind, ${column}, during, occupied, buffer_before, buffer_after,
                                 separation_before, separation_after, expires_at)
             VALUES (?, ?, ?, ?, ?, ?::tstzrange, ?::tstzrange, ?, ?, ?, ?, ?)`
          )
          .run(input.court.venueId, input.court.id, space, input.source.kind, sourceId(input.source), during, occupied, before, after, sepBefore, sepAfter, expires);
    };
    await tryTwice(insert, input.court.id);
  } else {
    // The capacity check already ignores offers past their time; the facility's gaps cannot (tryTwice). On a
    // facility turned over whole, buffer_before/after are the setup and cleaning the whole of it needs.
    const insert = () =>
      db
        .prepare(
          `INSERT INTO claims (venue_id, court_id, places, kind, ${column}, during, occupied, buffer_before, buffer_after,
                               separation_before, separation_after, facility_wide, expires_at)
           VALUES (?, ?, ?, ?, ?, ?::tstzrange, ?::tstzrange, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          input.court.venueId,
          input.court.id,
          Math.min(input.places ?? 1, input.court.capacity),
          input.source.kind,
          sourceId(input.source),
          during,
          occupied,
          wide ? operational.before : before,
          wide ? operational.after : after,
          sepBefore,
          sepAfter,
          wide,
          expires
        );
    await tryTwice(insert, input.court.id);
  }
}

/**
 * Write a claim; refused, let go of holds past their time on the court and
 * try once more. The constraints cannot see the clock, so an offer (or a
 * proposed move, or an approval request's hold) past its time can still be
 * in the way: only then are such holds let go. Reading for them on every
 * claim made bookings conflict (B13).
 */
async function tryTwice(insert: () => Promise<unknown>, courtId: number): Promise<void> {
  try {
    await withTransaction(insert);
  } catch (err) {
    if (!isConflict(err) || (await releaseExpiredOffers(courtId)) === 0) throw err;
    await insert();
  }
}

/**
 * Let a source's time go: a cancelled booking, a lapsed offer, a removed block.
 * One whose claims have all been archived (claims_archive: long over) has them
 * let go there, so the archive says what the live table would; the number is
 * of live claims. Only when nothing live was found is the archive touched, so
 * a booking being cancelled for a day to come never reads it.
 */
export async function release(source: ClaimSource): Promise<number> {
  if (source.kind === "recruitment") return releaseRecruitmentClaimSource(source.recruitmentHoldId);
  const db = getDb();
  const done = await db.prepare(`UPDATE claims SET active = false WHERE ${SOURCE_COLUMN[source.kind]} = ? AND active`).run(sourceId(source));
  if (done.changes === 0)
    await db.prepare(`UPDATE claims_archive SET active = false WHERE ${SOURCE_COLUMN[source.kind]} = ? AND active`).run(sourceId(source));
  return done.changes;
}

/** A booking's hold on its court, and on its coach, let go: cancelled, released unpaid, or erased. */
export async function releaseBooking(bookingId: number): Promise<void> {
  await release({ kind: "booking", bookingId });
  await getDb().prepare("UPDATE coach_claims SET active = false WHERE booking_id = ? AND active").run(bookingId);
}

/** Remove a source's claims altogether, to claim again (a moved booking, a narrowed block). */
export async function unclaim(source: ClaimSource): Promise<void> {
  if (source.kind === "recruitment") throw new Error("Recruitment grants must be released, not unclaimed");
  const db = getDb();
  const done = await db.prepare(`DELETE FROM claims WHERE ${SOURCE_COLUMN[source.kind]} = ?`).run(sourceId(source));
  // As for `release`: only a source with nothing live can have archived claims.
  if (done.changes === 0) await db.prepare(`DELETE FROM claims_archive WHERE ${SOURCE_COLUMN[source.kind]} = ?`).run(sourceId(source));
}

/**
 * Waiting-list offers, proposed moves, approval requests and recruitment holds past their time stop holding anything, and so does a ladder's hold of court
 * time that its players did not confirm in time (ADR 0048: its block claims carry the confirm-by moment as their `expires_at`; the hold and its
 * blocks are let go here, so the court is free for whoever it refused).
 */
export async function releaseExpiredOffers(courtId?: number): Promise<number> {
  const holds = (await sweepExpiredHolds()).length;
  const recruitment = await expireRecruitmentGrants(courtId);
  const done = await getDb()
    .prepare(
      `UPDATE claims SET active = false
        WHERE active AND kind IN ('offer', 'move', 'approval') AND expires_at <= now()
          ${courtId === undefined ? "" : "AND (court_id = ? OR space_id IN (SELECT space_id FROM court_spaces WHERE court_id = ?))"}`
    )
    .run(...(courtId === undefined ? [] : [courtId, courtId]));
  return done.changes + holds + recruitment;
}

/** Something holding a court's time on a day, in that day's minutes. */
export interface Occupant {
  kind: ClaimKind;
  bookingId: number | null;
  classId: number | null;
  blockId: number | null;
  outageId: number | null;
  waitlistId: number | null;
  moveId: number | null;
  approvalId: number | null;
  /** The court the claim was made on: this court, or one it shares space with. */
  viaCourt: number;
  /** Places it holds of a shared facility; 1 for space. */
  places: number;
  /**
   * On a shared facility turned over whole: it keeps the whole facility clear
   * for its separation and operational time (`sepBefore`/`sepAfter`,
   * `bufferBefore`/`bufferAfter`), and holds places for its time alone.
   */
  wide: boolean;
  /** The time sold or held. */
  span: Span;
  /** That time with what it holds around it (operational time; on a shared facility, separation too, by its turnover): no other claim's `occupied` may overlap it. */
  occupied: Span;
  /** How far `occupied` reaches either side of `span` (when `wide`, the operational time the whole facility needs instead). */
  bufferBefore: number;
  bufferAfter: number;
  /** Minimum separation it keeps (on a court of one place, or `wide`; 0 otherwise on a shared facility, where it is in `occupied`). */
  sepBefore: number;
  sepAfter: number;
  /**
   * The time no other claim's time may be in: `span` widened by the larger of
   * its operational time and its separation, each side (on a shared facility
   * turned over per place, `occupied`). What screens show as held.
   */
  kept: Span;
}

/**
 * What holds each court's time on business day `date` (and anything running
 * into it from the day before), as minutes of that day. A court over others
 * sees what holds their spaces; a court under another sees the big court's
 * bookings. One occupant per thing, however many spaces it took.
 */
export async function occupantsOn(
  courts: ClaimCourt[],
  date: string,
  zone: string | ((venueId: number) => string)
): Promise<Map<number, Occupant[]>> {
  const out = new Map<number, Occupant[]>(courts.map((c) => [c.id, []]));
  if (courts.length === 0) return out;
  const zoneOf = (venueId: number) => (typeof zone === "string" ? zone : zone(venueId));
  const exclusive = courts.filter((c) => c.capacity === 1).map((c) => c.id);
  const shared = courts.filter((c) => c.capacity > 1).map((c) => c.id);
  // The business day and the small hours after it; claims are compared by the moment, not the date.
  const venues = [...new Set(courts.map((c) => c.venueId))];
  const windows = new Map(
    venues.map((v) => [
      v,
      `[${instantOf(date, -24 * 60, zoneOf(v)).toISOString()},${instantOf(date, LATEST_MINUTE + 24 * 60, zoneOf(v)).toISOString()})`,
    ])
  );
  // A day long gone may hold claims that have been archived (lib/claims-archive.ts): read the live and the
  // archived together. Anything nearer reads the live table alone, which is every claim that could be in it.
  const longAgo = Math.min(...venues.map((v) => instantOf(date, -24 * 60, zoneOf(v)).getTime())) < Date.now() - READ_THROUGH_DAYS * 86_400_000;
  const table = longAgo ? "claims_all" : "claims";
  const db = getDb();
  type Row = {
    for_court: number;
    kind: ClaimKind;
    court_id: number;
    booking_id: number | null;
    class_id: number | null;
    block_id: number | null;
    outage_id: number | null;
    waitlist_id: number | null;
    move_id: number | null;
    approval_id: number | null;
    recruitment_hold_id: number | null;
    places: number | null;
    lo: number;
    hi: number | null;
    olo: number;
    ohi: number | null;
    buffer_before: number;
    buffer_after: number;
    separation_before: number;
    separation_after: number;
    facility_wide: boolean;
  };
  // Moments as epoch milliseconds: numbers are much quicker to read than timestamps.
  const ms = (e: string) => `(extract(epoch FROM ${e}) * 1000)::float8`;
  const cols = `c.kind, c.court_id, c.booking_id, c.class_id, c.block_id, c.outage_id, c.waitlist_id, c.move_id, c.approval_id, c.recruitment_hold_id, c.places,
    ${ms("lower(c.during)")} AS lo, ${ms("upper(c.during)")} AS hi, ${ms("lower(c.occupied)")} AS olo, ${ms("upper(c.occupied)")} AS ohi,
    c.buffer_before, c.buffer_after, c.separation_before, c.separation_after, c.facility_wide`;
  const live = "c.active AND (c.expires_at IS NULL OR c.expires_at > now())";
  const rows: Row[] = [];
  // Two queries whatever the number of courts or venues: each court asked
  // about with its venue's window, and its claims read by space or court
  // first, then time (idx_claims_space_ends, idx_claims_court_ends). Reading
  // by time alone read every claim in the marketplace for that day (B12).
  const byId = new Map(courts.map((c) => [c.id, c]));
  const windowOf = (courtId: number) => windows.get(byId.get(courtId)!.venueId)!;
  if (exclusive.length)
    rows.push(
      ...((await db
        .prepare(
          `SELECT DISTINCT x.court AS for_court, ${cols}
             FROM unnest(?::int[], ?::tstzrange[]) AS x(court, win)
             JOIN court_spaces cs ON cs.court_id = x.court
             CROSS JOIN LATERAL (
               SELECT * FROM ${table} c
                WHERE c.space_id = cs.space_id AND COALESCE(upper(c.occupied), 'infinity'::timestamptz) > lower(x.win)
                  AND c.active AND c.space_id IS NOT NULL AND c.occupied && x.win
             ) c
            WHERE ${live}`
        )
        .all(exclusive, exclusive.map(windowOf))) as Row[])
    );
  if (shared.length)
    rows.push(
      ...((await db
        .prepare(
          `SELECT x.court AS for_court, ${cols}
             FROM unnest(?::int[], ?::tstzrange[]) AS x(court, win)
             CROSS JOIN LATERAL (
               SELECT * FROM ${table} c
                WHERE c.court_id = x.court AND COALESCE(upper(c.occupied), 'infinity'::timestamptz) > lower(x.win)
                  AND c.active AND c.space_id IS NULL AND c.occupied && x.win
             ) c
            WHERE ${live}`
        )
        .all(shared, shared.map(windowOf))) as Row[])
    );
  const seen = new Set<string>();
  for (const r of rows) {
    const court = byId.get(r.for_court)!;
    const key = `${r.for_court}|${r.kind}|${r.booking_id ?? r.class_id ?? r.block_id ?? r.outage_id ?? r.waitlist_id ?? r.move_id ?? r.approval_id ?? r.recruitment_hold_id}|${r.lo}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const z = zoneOf(court.venueId);
    const m = (at: number | null, open: number) => (at === null ? open : minuteOfDay(new Date(at), date, z));
    const span = { start: m(r.lo, -Infinity), end: m(r.hi, Infinity) };
    const occupied = { start: m(r.olo, -Infinity), end: m(r.ohi, Infinity) };
    // Separation is held as places on a shared facility turned over per place (already in `occupied`); on a space,
    // and on a facility turned over whole, it is kept apart and checked between neighbours.
    const wide = court.capacity > 1 && r.facility_wide === true;
    const sepBefore = court.capacity === 1 || wide ? Number(r.separation_before) : 0;
    const sepAfter = court.capacity === 1 || wide ? Number(r.separation_after) : 0;
    const bufferBefore = Number(r.buffer_before);
    const bufferAfter = Number(r.buffer_after);
    out.get(r.for_court)!.push({
      kind: r.kind,
      bookingId: r.booking_id,
      classId: r.class_id,
      blockId: r.block_id,
      outageId: r.outage_id,
      waitlistId: r.waitlist_id,
      moveId: r.move_id,
      approvalId: r.approval_id,
      viaCourt: r.court_id,
      places: court.capacity === 1 ? 1 : (r.places ?? 1),
      wide,
      span,
      occupied,
      bufferBefore,
      bufferAfter,
      sepBefore,
      sepAfter,
      kept: {
        start: Math.min(occupied.start, span.start - sepBefore, span.start - (wide ? bufferBefore : 0)),
        end: Math.max(occupied.end, span.end + sepAfter, span.end + (wide ? bufferAfter : 0)),
      },
    });
  }
  for (const list of out.values()) list.sort((a, b) => a.occupied.start - b.occupied.start);
  return out;
}

/** The most places held at any moment within `span` (for a court of one place: 1 if anything is there). */
export function peakPlaces(occupants: Occupant[], span: Span, ignore?: (o: Occupant) => boolean): number {
  const edges: [number, number][] = [];
  for (const o of occupants) {
    if (ignore?.(o) || !overlaps(o.occupied, span)) continue;
    edges.push([Math.max(o.occupied.start, span.start), o.places], [Math.min(o.occupied.end, span.end), -o.places]);
  }
  edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let load = 0;
  let peak = 0;
  for (const [, d] of edges) {
    load += d;
    peak = Math.max(peak, load);
  }
  return peak;
}

/**
 * Is occupant `o` far enough from a new claim of `span` with these
 * separations? On a space, the gap between the two times must be at least
 * the larger of the two separations that face each other (the database's
 * claim_gaps_apart, migration 0119). Time that overlaps never is.
 */
export function separated(o: Occupant, span: Span, sepBefore: number, sepAfter: number): boolean {
  if (o.span.end <= span.start) return span.start - o.span.end >= Math.max(o.sepAfter, sepBefore);
  if (o.span.start >= span.end) return o.span.start - span.end >= Math.max(o.sepBefore, sepAfter);
  return false;
}

/** What a new claim of `span` would hold: its operational time, and on a shared facility what its turnover holds as places (as `claim` stores it). */
export function occupiedFor(capacity: number, span: Span, buffers: Buffers): Span {
  const held = placesHeld(capacity, buffers);
  return { start: span.start - held.before, end: span.end + held.after };
}

/** The time an occupant keeps a facility turned over whole clear of everybody: its setup or separation before, its cleaning or separation after. */
export function clearZones(o: Occupant): Span[] {
  if (!o.wide) return [];
  return [
    { start: o.kept.start, end: o.span.start },
    { start: o.span.end, end: o.kept.end },
  ].filter((z) => z.end > z.start);
}

/**
 * On a shared facility, would occupant `o` and a new claim of `span` break
 * the rules of a facility turned over whole (the database's facility_gaps,
 * migration 0131)? Where either is turned over whole: neither's time may be
 * where the other keeps the whole facility clear, and setup and cleaning add
 * up between one and the next (what a per-place claim holds around its time
 * counting as its setup and cleaning). Places held side by side are a count,
 * not a clash, and two claims turned over per place are only a count.
 */
function facilityClash(o: Occupant, capacity: number, span: Span, b: Buffers): boolean {
  const wide = b.turnover === "facility";
  if (!wide && !o.wide) return false;
  if (clearZones(o).some((z) => overlaps(z, span))) return true;
  if (wide) {
    const mine = [
      { start: span.start - Math.max(b.before, b.sepBefore ?? 0), end: span.start },
      { start: span.end, end: span.end + Math.max(b.after, b.sepAfter ?? 0) },
    ];
    if (mine.some((z) => overlaps(z, o.span))) return true;
  }
  const held = occupiedFor(capacity, span, b);
  const setup = wide ? { start: span.start - b.before, end: span.start } : { start: held.start, end: span.start };
  const cleaning = wide ? { start: span.end, end: span.end + b.after } : { start: span.end, end: held.end };
  const theirSetup = o.wide ? { start: o.span.start - o.bufferBefore, end: o.span.start } : { start: o.occupied.start, end: o.span.start };
  const theirCleaning = o.wide ? { start: o.span.end, end: o.span.end + o.bufferAfter } : { start: o.span.end, end: o.occupied.end };
  return overlaps(setup, theirCleaning) || overlaps(cleaning, theirSetup);
}

/**
 * The occupants a new claim of `span` with these buffers would meet: on a
 * court of one place, each whose `occupied` overlaps its own or that is not
 * `separated` from it; on a shared facility, each whose `occupied` overlaps
 * its own (whether they leave room is a count of places), and each it would
 * meet while one of the two keeps the whole facility clear.
 */
export function inTheWayOf(occupants: Occupant[], capacity: number, span: Span, buffers: Buffers, ignore?: (o: Occupant) => boolean): Occupant[] {
  const occupied = occupiedFor(capacity, span, buffers);
  if (capacity > 1) return occupants.filter((o) => !ignore?.(o) && (overlaps(o.occupied, occupied) || facilityClash(o, capacity, span, buffers)));
  const sepBefore = buffers.sepBefore ?? 0;
  const sepAfter = buffers.sepAfter ?? 0;
  return occupants.filter((o) => !ignore?.(o) && (overlaps(o.occupied, occupied) || !separated(o, span, sepBefore, sepAfter)));
}

/**
 * Would a booking from `span.start` to `span.end`, with its buffers, fit
 * among these occupants on a court of `capacity`? The same question the
 * database answers when it is written; asked here to show and to choose.
 * On a court of one place: nothing's `occupied` overlaps the new one's
 * (operational time adds up), and every neighbour is `separated` from it
 * (the larger separation applies). On a shared facility: the places held
 * over the new claim's `occupied` leave room, and nothing holds places where
 * the new claim or an occupant keeps the whole facility clear.
 */
export function fits(
  occupants: Occupant[],
  capacity: number,
  span: Span,
  buffers: Buffers,
  ignore?: (o: Occupant) => boolean,
  /** Places the new claim takes on a shared facility: several kayaks, several people on a floor. A court held whole takes itself, however many play. */
  places = 1
): boolean {
  if (capacity > 1)
    return (
      peakPlaces(occupants, occupiedFor(capacity, span, buffers), ignore) + places <= capacity &&
      !occupants.some((o) => !ignore?.(o) && facilityClash(o, capacity, span, buffers))
    );
  return inTheWayOf(occupants, capacity, span, buffers, ignore).length === 0;
}

/** The stretches of `within` nothing keeps at all (for a court of one place): where time with no buffers of its own could go. */
export function freeStretches(occupants: Occupant[], within: Span): Span[] {
  return freeWithin(within, merge(occupants.map((o) => o.kept)));
}

/** Occupants as screens show them and as time without buffers of its own fits among them: held for what they keep, separation included. */
export function asShown(occupants: Occupant[]): Occupant[] {
  return occupants.map((o) => ({ ...o, occupied: o.kept }));
}
