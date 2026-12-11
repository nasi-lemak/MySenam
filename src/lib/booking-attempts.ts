import crypto from "crypto";
import { getDb } from "./db";
import { findBookingsByIds } from "./store";
import { bookingLinkPath } from "./booking-access";
import { phoneKey } from "./phone";
import { raiseAlert } from "./alerts";
import { englishOf, said, type StaffText } from "./staff-text";
import type { Booking } from "./types";

/**
 * A booking sent twice books once, and a request that stops part-way is said as it is (docs/features/booking.md#a-booking-sent-twice;
 * ADR 0102; migrations 0391, 0393, 0394; B124).
 *
 * On a weak signal the answer to *Book* can be lost after the server has booked: the customer sees an error, presses
 * *Book* again, and had a second court (audit DSC-01). The booking form makes one random key for each selection it
 * opens (`attemptKey`) and sends it again on every retry. `POST /api/bookings`:
 *
 * 1. `claimAttempt`: the first request with a key claims it, in one insert, so of two arriving together (one server or
 *    several, the database decides) only one books. The claim carries a random token and the request's fingerprint
 *    (`attemptFingerprint`, a digest of its material choices).
 * 2. The request writes what it means to book (`attemptPlanned`: one date per booking), then each booking it makes is
 *    linked to the key in the transaction that makes the booking, only while the token is still its own
 *    (lib/attempt-fence.ts). Once every step after booking is done (coach, extras, discounts, account, payment, hold) it
 *    says so (`attemptSettled`), then keeps its answer (`keepAnswer`). Refused with nothing standing: `releaseAttempt`
 *    gives the key back, so trying again tries again.
 * 3. The same key again, from the same caller, finds the attempt in one of five states (`attemptState`):
 *    - **completed**: answered, or settled with its answer lost: answered again (`replayed`) with its bookings as they
 *      stand now, rebuilt from the links where the answer was never kept; nothing is booked or paid again;
 *    - **processing**: the first is still at work (it showed so within `ATTEMPT_STALE_MS`, or `ATTEMPT_ABANDONED_MS`
 *      once it has booked): waited for, then answered `ATTEMPT_BUSY`;
 *    - **failed**: nothing stands under the key and its request has gone quiet: the retry takes the key over with a
 *      token of its own and books (the first, should it still be at work, can book nothing more);
 *    - **partial**: the request stopped (quiet past `ATTEMPT_ABANDONED_MS`, never settled) having made fewer bookings
 *      than it meant to: `ATTEMPT_PARTIAL`, naming the bookings that stand and the dates not booked; never "done", and
 *      nothing more is booked under the key;
 *    - **unresolved**: the request stopped having made all it meant to, before its steps after booking were known to
 *      be done (payment, a pass, extras, a coach): `ATTEMPT_UNRESOLVED`, naming the bookings that stand.
 *    Partial and unresolved attempts are flagged and told to the platform owners (`flagStoppedAttempts`, also run by
 *    the scheduler), so somebody checks the money and the bookings, whether or not the customer comes back.
 * 4. The same key with other material choices (another day, court, payment, extras, people) is refused
 *    (`ATTEMPT_KEY_REUSED`), never answered with the first's bookings nor booked again; a key whose request failed with
 *    nothing standing may be taken over with other choices, as a refused one may be used again.
 *
 * The caller is an account, a member of staff, or a guest's phone number, kept only as a digest. A key from another
 * caller books nothing and returns nothing of theirs. Answered attempts, and those with nothing standing, are kept two
 * days (`ATTEMPT_REPLAY_DAYS`), long past any retry; an attempt that stopped part-way is kept, flagged, until the day
 * after the last date it was for (lib/privacy.ts), so its key never books again while that booking could still be made.
 */

/** A key as the form makes them (`crypto.randomUUID()`), or anything else of letters, digits and dashes, 16 to 100 long. */
export function readAttemptKey(raw: unknown): { ok: true; key: string | null } | { ok: false } {
  if (raw === undefined || raw === null) return { ok: true, key: null };
  if (typeof raw !== "string" || !/^[A-Za-z0-9-]{16,100}$/.test(raw)) return { ok: false };
  return { ok: true, key: raw };
}

/** Who asked, as the attempt keeps it: a digest, never the account, staff member or number itself. */
export function callerDigest(who: { staffId?: number | null; userId?: number | null; phoneKey?: string | null }): string {
  const plain = who.staffId ? `staff:${who.staffId}` : who.userId ? `user:${who.userId}` : `phone:${who.phoneKey ?? ""}`;
  return crypto.createHash("sha256").update(plain).digest("hex");
}

/**
 * Fields of a booking request that change nothing about what is booked or paid: the key itself, the booker's name and
 * email (contact details, corrected freely), consent to news, the waiver ticked (refused at once if missing), the total
 * the customer was shown (the price check's, refused at once if it differs), where the visitor came from, and the text
 * of a manager's reason. Everything else is material.
 */
const NOT_MATERIAL = new Set(["attemptKey", "name", "email", "marketing", "agreeWaiver", "expectedTotal", "via", "tag", "overrideReason", "windowReason"]);

/** A value as compared: nothing said (null, false, empty) is left out, text trimmed, keys in order. */
function canonical(value: unknown): unknown {
  if (value === null || value === undefined || value === false || value === "") return undefined;
  if (typeof value === "string") return value.trim() === "" ? undefined : value.trim();
  if (Array.isArray(value)) {
    const items = value.map(canonical).filter((v) => v !== undefined);
    return items.length === 0 ? undefined : items;
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      const v = canonical((value as Record<string, unknown>)[k]);
      if (v !== undefined) out[k] = v;
    }
    return Object.keys(out).length === 0 ? undefined : out;
  }
  return value;
}

/**
 * A digest of what a booking request asks for (ADR 0102): the venue or court, activity, date, time, length or games,
 * weeks, the other courts, places and who takes part, the coach, extras, concessions, the code, how it is paid (credit,
 * passes, an account, at the counter), a renewal, a guest's host and a manager's overrides; the phone number as the
 * number, however it is written. Two requests with the same key and the same digest are the same booking.
 */
export function attemptFingerprint(body: unknown): string {
  const material: Record<string, unknown> = {};
  for (const [k, v] of Object.entries((body ?? {}) as Record<string, unknown>)) {
    if (NOT_MATERIAL.has(k)) continue;
    material[k] = k === "phone" && typeof v === "string" ? phoneKey(v) : k === "promoCode" && typeof v === "string" ? v.trim().toUpperCase() : v;
  }
  // One week is no weeks said.
  if (material.weeks === 1) delete material.weeks;
  return crypto.createHash("sha256").update(JSON.stringify(canonical(material) ?? {})).digest("hex");
}

/** How long a retry waits for the first request with its key, and how long a claim with nothing standing under it must have been quiet before a retry takes it over. */
export const ATTEMPT_STALE_MS = 20_000;
/** How long a request that has booked must have been quiet before a retry, or the scheduler, takes it to have stopped part-way. */
export const ATTEMPT_ABANDONED_MS = 120_000;
/** How long an answered attempt, or one with nothing standing under it, is kept to be answered again. */
export const ATTEMPT_REPLAY_DAYS = 2;

interface AttemptRow {
  caller: string;
  booking_ids: string | null;
  answer: string | null;
  claim: string | null;
  made: number;
  fingerprint: string | null;
  plan: string | null;
  settled: boolean;
  /** How many bookings stand linked to it. */
  linked: number;
  /** Quiet longer than `ATTEMPT_STALE_MS` (or the wait asked), by the database's clock. */
  stale: boolean;
  /** Quiet longer than `ATTEMPT_ABANDONED_MS` (or the time asked). */
  abandoned: boolean;
}

async function attemptRow(key: string, staleMs: number, abandonedMs: number): Promise<AttemptRow | null> {
  const row = (await getDb()
    .prepare(
      `SELECT a.caller, a.booking_ids, a.answer, a.claim, a.made, a.fingerprint, a.plan, a.settled_at IS NOT NULL AS settled,
              (SELECT COUNT(*)::int FROM booking_attempt_bookings l WHERE l.attempt_key = a.key) AS linked,
              COALESCE(a.touched_at, a.created_at) <= now() - (?::int * interval '1 millisecond') AS stale,
              COALESCE(a.touched_at, a.created_at) <= now() - (?::int * interval '1 millisecond') AS abandoned
         FROM booking_attempts a WHERE a.key = ?`
    )
    .get(staleMs, abandonedMs, key)) as AttemptRow | undefined;
  return row ? { ...row, made: Number(row.made), linked: Number(row.linked) } : null;
}

/** What became of an attempt (the module's comment says what each means). */
export type AttemptState = "completed" | "processing" | "failed" | "partial" | "unresolved";

/** The dates it meant to book, where it said (null for an attempt from before plans were kept). */
function planOf(row: Pick<AttemptRow, "plan">): string[] | null {
  try {
    const dates = row.plan ? (JSON.parse(row.plan) as unknown) : null;
    return Array.isArray(dates) && dates.every((d) => typeof d === "string") ? (dates as string[]) : null;
  } catch {
    return null;
  }
}

function stateOf(row: AttemptRow): AttemptState {
  if (row.booking_ids !== null) return "completed";
  if (row.settled) return row.stale ? "completed" : "processing";
  // Booked and from before links were kept: what it made is not known.
  const unknownMade = row.linked === 0 && row.made > 0 && row.plan === null;
  if (row.linked === 0 && !unknownMade) return row.stale ? "failed" : "processing";
  if (!row.abandoned) return "processing";
  if (unknownMade) return "unresolved";
  const plan = planOf(row);
  return plan && row.linked < plan.length ? "partial" : "unresolved";
}

/** The state of the attempt under `key`, or null where there is none: for the scheduler, the owners and tests. */
export async function attemptState(key: string, opts: { staleMs?: number; abandonedMs?: number } = {}): Promise<AttemptState | null> {
  const row = await attemptRow(key, opts.staleMs ?? ATTEMPT_STALE_MS, opts.abandonedMs ?? ATTEMPT_ABANDONED_MS);
  return row ? stateOf(row) : null;
}

const newClaim = () => crypto.randomBytes(16).toString("hex");

/** The bookings linked to an attempt, oldest first, as they stand now, and the dates they were made for. */
async function linked(key: string): Promise<{ bookings: Booking[]; madeFor: string[] }> {
  const rows = (await getDb()
    .prepare("SELECT booking_id, made_for::text AS made_for FROM booking_attempt_bookings WHERE attempt_key = ? ORDER BY booking_id")
    .all(key)) as { booking_id: number; made_for: string }[];
  return { bookings: await findBookingsByIds(rows.map((r) => Number(r.booking_id))), madeFor: rows.map((r) => r.made_for) };
}

/** The dates it meant to book that nothing was made for (each counted as often as it was meant): a booking moved since still counts where it was made. */
function notMade(plan: string[] | null, madeFor: string[]): string[] {
  if (!plan) return [];
  const left = [...plan];
  for (const d of madeFor) {
    const at = left.indexOf(d);
    if (at >= 0) left.splice(at, 1);
  }
  return left;
}

export type Claim =
  /** This request is the first (or took over from a first that failed with nothing standing): it books under `claim`, then answers or releases the key. */
  | { state: "claimed"; claim: string }
  /** Completed already, by this caller: the answer to give again. */
  | { state: "answered"; body: Record<string, unknown> }
  /** Still being made by the first request after waiting for it. */
  | { state: "busy" }
  /** The key is another caller's. */
  | { state: "foreign" }
  /** The key is this caller's, for a booking with other material choices. */
  | { state: "mismatch" }
  /** Stopped part-way: these bookings stand, of `of` meant; `missing` the dates not booked. */
  | { state: "partial"; bookings: Booking[]; of: number; missing: string[] }
  /** Stopped after making its bookings, its steps after booking not known to be done: these stand. */
  | { state: "unresolved"; bookings: Booking[] };

/**
 * Claim the key for this request, or find what became of it. Waits up to `waitMs` for a first request still at work,
 * checking every `stepMs`. An attempt with nothing standing under it, quiet longer than `staleMs`, is taken over in one
 * conditional update (the same claim, the same count of bookings ever made, still unanswered), so of two retries only
 * one takes it, and never one whose request booked meanwhile.
 */
export async function claimAttempt(
  key: string,
  caller: string,
  opts: { fingerprint?: string | null; waitMs?: number; stepMs?: number; staleMs?: number; abandonedMs?: number } = {}
): Promise<Claim> {
  const fingerprint = opts.fingerprint ?? null;
  const waitMs = opts.waitMs ?? ATTEMPT_STALE_MS;
  const stepMs = opts.stepMs ?? 150;
  const staleMs = opts.staleMs ?? ATTEMPT_STALE_MS;
  const abandonedMs = opts.abandonedMs ?? ATTEMPT_ABANDONED_MS;
  const started = Date.now();
  for (;;) {
    const claim = newClaim();
    const put = await getDb()
      .prepare("INSERT INTO booking_attempts (key, caller, claim, fingerprint) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO NOTHING")
      .run(key, caller, claim, fingerprint);
    if (put.changes === 1) return { state: "claimed", claim };
    const row = await attemptRow(key, staleMs, abandonedMs);
    // Given back between the insert and the read (the first was refused): claim it again.
    if (!row) continue;
    if (row.caller !== caller) return { state: "foreign" };
    const state = stateOf(row);
    // The first failed with nothing standing: take the key over, only as it was read. Should it still be at work, its
    // next booking finds the claim changed and is undone (lib/attempt-fence.ts).
    if (state === "failed") {
      const took = await getDb()
        .prepare(
          `UPDATE booking_attempts SET claim = ?, fingerprint = ?, plan = NULL, keep_until = NULL, created_at = now(), touched_at = now()
            WHERE key = ? AND caller = ? AND booking_ids IS NULL AND settled_at IS NULL AND made = ? AND claim IS NOT DISTINCT FROM ?
              AND NOT EXISTS (SELECT 1 FROM booking_attempt_bookings l WHERE l.attempt_key = booking_attempts.key)`
        )
        .run(claim, fingerprint, key, caller, row.made, row.claim);
      if (took.changes === 1) return { state: "claimed", claim };
      continue;
    }
    if (fingerprint !== null && row.fingerprint !== null && row.fingerprint !== fingerprint) return { state: "mismatch" };
    if (state === "completed") return { state: "answered", body: row.booking_ids !== null ? await replayAttempt(row) : await rebuildAttempt(key, row) };
    if (state === "partial" || state === "unresolved") {
      await flagStoppedAttempts({ key, abandonedMs });
      const { bookings, madeFor } = await linked(key);
      if (state === "unresolved") return { state, bookings };
      const plan = planOf(row) ?? [];
      return { state, bookings, of: plan.length, missing: notMade(plan, madeFor) };
    }
    if (Date.now() - started >= waitMs) return { state: "busy" };
    await new Promise((r) => setTimeout(r, stepMs));
  }
}

/**
 * Booked: keep the ids of what was made and the rest of the answer, without the bookings themselves (they hold names and
 * numbers) or the booking's signed link (a key to it, made again when the answer is given again).
 */
export async function answerAttempt(key: string, body: { bookings?: unknown } & Record<string, unknown>): Promise<void> {
  const bookings = Array.isArray(body.bookings) ? (body.bookings as Booking[]) : [];
  // The bookings themselves are left out: read again by id when the answer is given again.
  const { booking, bookings: _all, link: _link, ...rest } = body;
  await getDb()
    .prepare("UPDATE booking_attempts SET booking_ids = ?, answer = ?, answered_at = now() WHERE key = ?")
    .run(JSON.stringify(bookings.map((b) => b.id)), JSON.stringify(rest), key);
}

/**
 * Booked: keep the answer, so the same key again answers with these bookings and books nothing (B124). Should storing the
 * whole answer fail, the ids of what was booked are stored alone (the retry then answers with the bookings and their
 * link, without the rest of the first answer's notes); should that fail too, the attempt is left unanswered, and a retry
 * reads its bookings from their links: answered with them where the request marked itself settled, said to have
 * stopped part-way otherwise. Never throws: the booking stands either way, and its answer goes back to the customer.
 * True when the answer or the ids were kept.
 */
export async function keepAnswer(key: string, body: { bookings?: unknown } & Record<string, unknown>): Promise<boolean> {
  try {
    await answerAttempt(key, body);
    return true;
  } catch (err) {
    console.error("[mysenam] could not store a booking attempt's answer; keeping its bookings alone:", err instanceof Error ? err.name : "unknown");
  }
  try {
    const bookings = Array.isArray(body.bookings) ? (body.bookings as Booking[]) : [];
    await getDb()
      .prepare("UPDATE booking_attempts SET booking_ids = ?, answer = '{}', answered_at = now() WHERE key = ?")
      .run(JSON.stringify(bookings.map((b) => b.id)), key);
    return true;
  } catch (err) {
    console.error("[mysenam] could not store a booking attempt's bookings; their links stand:", err instanceof Error ? err.name : "unknown");
    return false;
  }
}

/**
 * Refused, or failed before booking: the key is free again. Only while the key is still this request's (`claim`: one
 * taken over by a retry is the retry's to answer or give back), never once it is answered, and never while a booking
 * stands linked to it (one made and not undone keeps the key, whatever went wrong after).
 */
export async function releaseAttempt(key: string, claim: string): Promise<void> {
  await getDb()
    .prepare(
      `DELETE FROM booking_attempts WHERE key = ? AND booking_ids IS NULL AND claim IS NOT DISTINCT FROM ?
         AND NOT EXISTS (SELECT 1 FROM booking_attempt_bookings l WHERE l.attempt_key = booking_attempts.key)`
    )
    .run(key, claim);
}

/** The first answer again, with its bookings read as they stand now (paid, held, a coach on it), and `replayed` set. */
async function replayAttempt(row: AttemptRow): Promise<Record<string, unknown>> {
  const ids = JSON.parse(row.booking_ids ?? "[]") as number[];
  const bookings = await findBookingsByIds(ids);
  const rest = JSON.parse(row.answer ?? "{}") as Record<string, unknown>;
  const first = bookings[0] ?? null;
  return { ...rest, booking: first, bookings, link: first ? bookingLinkPath(first.code, first.date) : null, replayed: true };
}

/**
 * Settled, its answer never kept: the answer made again from the bookings linked to it, as they stand now, with any
 * date it meant to book and did not (a week skipped as taken) named as skipped, and kept from now on.
 */
async function rebuildAttempt(key: string, row: AttemptRow): Promise<Record<string, unknown>> {
  const { bookings, madeFor } = await linked(key);
  const rest = {
    skipped: notMade(planOf(row), madeFor).map((date) => ({ date, reason: "not booked" })),
    seriesCode: bookings[0]?.seriesCode ?? null,
    rebuilt: true,
  };
  try {
    await getDb()
      .prepare("UPDATE booking_attempts SET booking_ids = ?, answer = ?, answered_at = now() WHERE key = ? AND booking_ids IS NULL")
      .run(JSON.stringify(bookings.map((b) => b.id)), JSON.stringify(rest), key);
  } catch (err) {
    console.error("[mysenam] could not keep a booking attempt's rebuilt answer:", err instanceof Error ? err.name : "unknown");
  }
  const first = bookings[0] ?? null;
  return { ...rest, booking: first, bookings, link: first ? bookingLinkPath(first.code, first.date) : null, replayed: true };
}

/** The alert's key: one for every attempt stopped part-way, its detail naming each (lib/alerts.ts). */
export const STOPPED_ATTEMPTS_ALERT = "booking-attempts-stopped";

/**
 * Attempts whose request booked and then stopped part-way (quiet longer than `abandonedMs`, never settled nor answered):
 * flagged, and the platform owners told once for each new one, with the bookings that stand under each and how many
 * are paid (lib/alerts.ts; the owners' dashboard lists it until cleared, and email and the webhook say it). Only
 * `key` where given (a retry that found it); every one otherwise (the scheduler, each minute). How many were flagged now.
 */
export async function flagStoppedAttempts(opts: { key?: string; abandonedMs?: number } = {}): Promise<number> {
  const abandonedMs = opts.abandonedMs ?? ATTEMPT_ABANDONED_MS;
  const flagged = (await getDb()
    .prepare(
      `UPDATE booking_attempts a SET flagged_at = now()
        WHERE a.booking_ids IS NULL AND a.settled_at IS NULL AND a.flagged_at IS NULL
          AND COALESCE(a.touched_at, a.created_at) <= now() - (?::int * interval '1 millisecond')
          AND (EXISTS (SELECT 1 FROM booking_attempt_bookings l WHERE l.attempt_key = a.key) OR (a.made > 0 AND a.plan IS NULL))
          ${opts.key ? "AND a.key = ?" : ""}
        RETURNING a.key`
    )
    .all(...(opts.key ? [abandonedMs, opts.key] : [abandonedMs]))) as { key: string }[];
  if (flagged.length === 0) return 0;
  await tellStoppedAttempts();
  return flagged.length;
}

/** The owners told of the attempts stopped part-way in the last week, newest first (twenty at most), one line each. */
async function tellStoppedAttempts(): Promise<void> {
  const rows = (await getDb()
    .prepare(
      `SELECT key, plan, made FROM booking_attempts
        WHERE flagged_at >= now() - interval '7 days' AND booking_ids IS NULL AND settled_at IS NULL
        ORDER BY flagged_at DESC, key LIMIT 20`
    )
    .all()) as { key: string; plan: string | null; made: number }[];
  const lines: StaffText[] = [];
  for (const row of rows) {
    const { bookings, madeFor } = await linked(row.key);
    if (bookings.length === 0) {
      lines.push(said("srv.alert.attemptUnknown"));
      continue;
    }
    const venue = (await getDb()
      .prepare("SELECT v.name FROM courts c JOIN venues v ON v.id = c.venue_id WHERE c.id = ?")
      .get(bookings[0].courtId)) as { name: string } | undefined;
    const plan = planOf(row);
    const vars = {
      venue: venue?.name ?? "",
      codes: bookings.map((b) => b.code).join(", "),
      made: bookings.length,
      paid: bookings.filter((b) => b.paymentStatus === "paid").length,
    };
    lines.push(
      plan && bookings.length < plan.length
        ? said("srv.alert.attemptPartial", { ...vars, of: plan.length, missing: notMade(plan, madeFor).join(", ") })
        : said("srv.alert.attemptUnresolved", vars)
    );
  }
  lines.push(said("srv.alert.attemptsStoppedHelp"));
  await raiseAlert(STOPPED_ATTEMPTS_ALERT, said("srv.alert.attemptsStopped", { n: rows.length }), lines.map(englishOf).join("\n"), lines);
}
