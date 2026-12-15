import crypto from "crypto";
import { attemptKeyCanStart, isAttemptKeyFormat } from "./attempt-key";
export { ATTEMPT_REPLAY_DAYS } from "./attempt-key";
import { getDb } from "./db";
import { findBookingsByIds, getCourt, getVenue, payBookingFromWallet, payBookingWithPasses } from "./store";
import { customerCourtName } from "./lanes";
import { bookingLinkPath } from "./booking-access";
import { phoneKey } from "./phone";
import { raiseAlert } from "./alerts";
import { AttemptSuperseded, type AfterBooking } from "./attempt-fence";
import { isLocale, type Locale } from "./i18n";
import { tellVenueStaffEach } from "./owner-alerts";
import { englishOf, said, type StaffText } from "./staff-text";
import type { Booking } from "./types";
import { atBranch, roleAt, type Admin } from "./admin-auth";

/**
 * A booking sent twice books once, and a request that stops part-way is said as it is (docs/features/booking.md#a-booking-sent-twice;
 * ADR 0103; migrations 0391, 0393, 0394; B124).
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
 *    A partial or unresolved attempt is first finished by the app where that is safe (`recoverStoppedAttempt`, run by
 *    the scheduler each minute and by the retry that finds it; B150): it is then completed, and the retry is answered
 *    with its bookings. One it cannot safely finish is flagged and told to the platform owners and the venue's
 *    managers (`flagStoppedAttempt`), so somebody checks the money and the bookings, whether or not the customer comes
 *    back; only then is the retry told it is partial or unresolved.
 * 4. The same key with other material choices (another day, court, payment, extras, people) is refused
 *    (`ATTEMPT_KEY_REUSED`), never answered with the first's bookings nor booked again; a key whose request failed with
 *    nothing standing may be taken over with other choices, as a refused one may be used again.
 *
 * The caller is an account, a member of staff, or a guest's phone number, kept only as a digest. A key from another
 * caller books nothing and returns nothing of theirs. Answered and finished attempts are kept seven days
 * (`ATTEMPT_REPLAY_DAYS`), answered again all that time; those with nothing standing two (`ATTEMPT_EMPTY_DAYS`); an
 * attempt that stopped part-way is kept until it is reconciled (by the app finishing it, or by the owner marking its
 * alert dealt with), then seven days more and at least until the day after the last date it was for (lib/privacy.ts;
 * B124 as the owner decided 11 December 2026).
 */

/** A versioned key as the form makes them, or a legacy key of letters, digits and dashes, 16 to 100 long. */
export function readAttemptKey(raw: unknown): { ok: true; key: string | null } | { ok: false } {
  if (raw === undefined || raw === null) return { ok: true, key: null };
  if (typeof raw !== "string" || !isAttemptKeyFormat(raw)) return { ok: false };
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
 * A digest of what a booking request asks for (ADR 0103): the venue or court, activity, date, time, length or games,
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
/** How long an attempt with nothing standing under it is kept. */
export const ATTEMPT_EMPTY_DAYS = 2;
/** How many times the app takes a stopped attempt over to finish it before leaving it to a person. */
export const ATTEMPT_MAX_RECOVERIES = 3;

interface AttemptRow {
  caller: string;
  booking_ids: string | null;
  answer: string | null;
  claim: string | null;
  made: number;
  fingerprint: string | null;
  plan: string | null;
  settled: boolean;
  /** Left to a person (`flagStoppedAttempt`). */
  flagged: boolean;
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
              a.flagged_at IS NOT NULL AS flagged,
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
  /**
   * Still being made by the first request after waiting for it, or stopped after booking and being finished by the app,
   * which failed this time and tries again (nothing is left to a person yet); with the bookings that stand so far, if any.
   */
  | { state: "busy"; bookings?: Booking[] }
  /** The key is another caller's. */
  | { state: "foreign" }
  /** The key is this caller's, for a booking with other material choices. */
  | { state: "mismatch" }
  /** A replay record was pruned, or a versioned key is too old (or too far in the future) to start another booking. */
  | { state: "expired" }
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
  const digest = crypto.createHash("sha256").update(key).digest("hex");
  const db = getDb();
  for (;;) {
    const claim = newClaim();
    const canStart = attemptKeyCanStart(key);
    // Use the same serializable database discipline as retention: the absence of a marker and the insert
    // must agree, even if retention is removing the existing full row on another server.
    const put = await db.transaction(async () => {
      const retired = await db.prepare("SELECT 1 FROM booking_attempt_tombstones WHERE key_digest = ?").get(digest);
      if (retired) return "expired" as const;
      if (!canStart) return "not_inserted" as const;
      const result = await db
        .prepare("INSERT INTO booking_attempts (key, caller, claim, fingerprint) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO NOTHING")
        .run(key, caller, claim, fingerprint);
      return result.changes === 1 ? "claimed" as const : "not_inserted" as const;
    })();
    if (put === "expired") return { state: "expired" };
    if (put === "claimed") return { state: "claimed", claim };
    const row = await attemptRow(key, staleMs, abandonedMs);
    // A retained answer can still be replayed even if its creation key is old. But an old key
    // without a row must never start a new booking.
    if (!row) {
      if (!canStart) return { state: "expired" };
      continue;
    }
    if (row.caller !== caller) return { state: "foreign" };
    const state = stateOf(row);
    // The first failed with nothing standing: take the key over, only as it was read. Should it still be at work, its
    // next booking finds the claim changed and is undone (lib/attempt-fence.ts).
    if (state === "failed") {
      if (!attemptKeyCanStart(key)) return { state: "expired" };
      const took = await getDb()
        .prepare(
          `UPDATE booking_attempts SET claim = ?, fingerprint = ?, plan = NULL, keep_until = NULL, created_at = now(), touched_at = now(),
                  after_booking = NULL, priced_at = NULL, recoveries = 0, stop_reason = NULL, flagged_at = NULL, resolved_at = NULL, resolved_how = NULL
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
      // Finished by the app where that is safe (B150): answered then with its bookings, as a completed attempt is; or
      // another server finishing it is waited for. One left to a person is said as it stands.
      let outcome: Recovery;
      try {
        outcome = await recoverStoppedAttempt(key, { abandonedMs });
      } catch (err) {
        console.error("[mysenam] could not finish a booking request stopped part-way; the scheduler tries again:", err instanceof Error ? err.name : "unknown");
        outcome = "failed";
      }
      if (outcome === "recovered" || outcome === "busy" || outcome === "not_stopped") continue;
      const { bookings, madeFor } = await linked(key);
      // Not finished this time and not left to a person either: still the app's to finish, and nobody has been told yet,
      // so the customer is told it is being finished, with what stands, never that the venue has been told.
      if (outcome === "failed") return { state: "busy", bookings };
      if (state === "unresolved") return { state, bookings };
      const plan = planOf(row) ?? [];
      return { state, bookings, of: plan.length, missing: notMade(plan, madeFor) };
    }
    if (Date.now() - started >= waitMs) {
      // Still at work after the wait: what it has made so far is said, so the customer is not left with a bare "wait".
      const { bookings } = await linked(key);
      return bookings.length ? { state: "busy", bookings } : { state: "busy" };
    }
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

/** One booking of a request that stopped, as the customer is told it (docs/features/booking.md#a-request-that-stopped-after-booking). */
export interface StoppedLine {
  code: string;
  date: string;
  startMin: number;
  endMin: number;
  /** The court, in the customer's words (a lane given on arrival is not named). */
  court: string;
  status: "confirmed" | "cancelled";
  /** Held unpaid until then, at a venue that asks for payment online to hold it. */
  holdUntil: string | null;
  /** Free; paid (and how); on a company account; or not paid. */
  payment: "free" | "paid" | "account" | "unpaid";
  paidVia: string | null;
  /** An online payment was started for it and it is not paid: what the payment provider holds is not known here. */
  paymentStarted: boolean;
}

/**
 * What the customer is told of a request that stopped after booking (B150): each booking that stands, by its date, time
 * and court rather than its code alone, whether it stands and is paid (and how), a payment started online and not
 * confirmed, and how the request asked to pay (credit, a pass, an account), so an unpaid booking can say the credit or pass
 * was not used. Whether it has been left to a person (the venue told). Only this caller's own attempt's bookings are ever
 * passed here (`claimAttempt` refuses another caller's key first).
 */
export async function describeStopped(
  key: string,
  bookings: Booking[]
): Promise<{ bookings: StoppedLine[]; asked: "credit" | "pass" | "account" | null; escalated: boolean; timeZone: string | null }> {
  const db = getDb();
  const row = (await db.prepare("SELECT after_booking, flagged_at IS NOT NULL AS flagged FROM booking_attempts WHERE key = ?").get(key)) as
    | { after_booking: string | null; flagged: boolean }
    | undefined;
  const after = afterOf(row?.after_booking ?? null);
  const ids = bookings.map((b) => b.id);
  const started = ids.length
    ? ((await db.prepare(`SELECT DISTINCT booking_id FROM online_payment_bookings WHERE booking_id IN (${ids.map(() => "?").join(",")})`).all(...ids)) as {
        booking_id: number;
      }[]).map((r) => Number(r.booking_id))
    : [];
  const { currentLocale } = await import("./locale");
  const locale = await currentLocale().catch((): Locale => "en");
  const names = new Map<number, string>();
  let timeZone: string | null = null;
  const lines: StoppedLine[] = [];
  for (const b of bookings) {
    if (!names.has(b.courtId)) {
      const court = await getCourt(b.courtId);
      names.set(b.courtId, court?.name ?? "");
      if (court && timeZone === null) timeZone = (await getVenue(court.venueId))?.timeZone ?? null;
    }
    const unpaid = b.paymentStatus !== "paid";
    lines.push({
      code: b.code,
      date: b.date,
      startMin: b.startMin,
      endMin: b.endMin,
      court: customerCourtName(names.get(b.courtId)!, b, locale),
      status: b.status === "cancelled" ? "cancelled" : "confirmed",
      holdUntil: unpaid && b.status !== "cancelled" ? (b.holdUntil ?? null) : null,
      payment: b.totalPrice <= 0 ? "free" : b.accountId ? "account" : unpaid ? "unpaid" : "paid",
      paidVia: unpaid ? null : b.paidOnline ? "online" : (b.paidVia ?? null),
      paymentStarted: unpaid && started.includes(b.id),
    });
  }
  return { bookings: lines, asked: after?.pay ?? null, escalated: row?.flagged === true, timeZone };
}

/** The alert's key: one for every attempt stopped part-way and left to a person, its detail naming each (lib/alerts.ts). */
export const STOPPED_ATTEMPTS_ALERT = "booking-attempts-stopped";

/**
 * Why a stopped attempt was left to a person rather than finished by the app:
 * - `terms`: it stopped before its bookings' terms were settled (a coach, extras, a discount, the price the customer
 *   accepted, the account), each of which the request would have put on or refused by undoing the bookings;
 * - `by_hand`: something after booking the app does not do by itself (people named, a renewal, a guest at the counter,
 *   a manager's override, a ladder challenge, payment taken at the counter);
 * - `online_payment`: an online payment was started for a booking still unpaid: what the payment provider holds is not known;
 * - `hold`: the venue does not hold bookings for payment, but this number or a guest surge would have been asked to pay
 *   online to hold it, which cannot be told again now;
 * - `unknown`: from before the steps after booking were recorded;
 * - `failed`: finishing it failed `ATTEMPT_MAX_RECOVERIES` times.
 */
export type StopReason = "terms" | "by_hand" | "online_payment" | "hold" | "unknown" | "failed";

/** What `recoverStoppedAttempt` did: finished it; left it to a person; found another at it (or the request awake); found it not stopped; or failed (thrown). */
export type Recovery = "recovered" | "escalated" | "busy" | "not_stopped" | "failed";

interface StoppedBooking {
  id: number;
  status: string;
  payment_status: string;
  user_id: number | null;
  account_id: number | null;
  phone: string;
  name: string;
  venue_id: number;
  /** An online payment was started for it. */
  payment_started: boolean;
}

async function stoppedBookings(key: string): Promise<StoppedBooking[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT b.id, b.status, b.payment_status, b.user_id, b.account_id, b.phone, b.name, c.venue_id,
              EXISTS (SELECT 1 FROM online_payment_bookings pb WHERE pb.booking_id = b.id) AS payment_started
         FROM booking_attempt_bookings l JOIN bookings b ON b.id = l.booking_id JOIN courts c ON c.id = b.court_id
        WHERE l.attempt_key = ? ORDER BY b.id`
    )
    .all(key)) as StoppedBooking[];
  return rows.map((r) => ({ ...r, id: Number(r.id), venue_id: Number(r.venue_id) }));
}

function afterOf(raw: string | null): AfterBooking | null {
  try {
    const v = raw ? (JSON.parse(raw) as AfterBooking) : null;
    return v && typeof v === "object" && Array.isArray(v.byHand) && typeof v.online === "boolean" ? v : null;
  } catch {
    return null;
  }
}

/** Why the app should not finish this attempt itself, or null where it safely can (the rules: docs/features/booking.md#a-booking-sent-twice). */
async function leftToAPerson(
  key: string,
  taken: { recoveries: number; after_booking: string | null; priced: boolean; plan: string | null }
): Promise<StopReason | null> {
  if (taken.recoveries > ATTEMPT_MAX_RECOVERIES) return "failed";
  const after = afterOf(taken.after_booking);
  if (!after || taken.plan === null) return "unknown";
  if (!taken.priced) return "terms";
  if (after.byHand.length > 0) return "by_hand";
  const bookings = await stoppedBookings(key);
  const unpaid = bookings.filter((b) => b.status === "confirmed" && b.payment_status === "unpaid");
  if (unpaid.some((b) => b.payment_started)) return "online_payment";
  // The venue holds bookings for payment (or not) for everybody: decided now as it was. A number past its no-shows, or a
  // guest in a surge, asked to pay online where the venue does not hold, is not something to decide again later.
  const venueId = bookings[0]?.venue_id;
  if (venueId !== undefined && after.online && after.pay !== "account" && unpaid.length > 0) {
    const { holdPolicy } = await import("./holds");
    if (!(await holdPolicy(venueId)).active) {
      const { takesPaymentOnline } = await import("./payments");
      if (await takesPaymentOnline(venueId)) {
        const { struckOut } = await import("./cancel-policy");
        const { guestSurge } = await import("./limits");
        if ((await struckOut(venueId, bookings[0].phone)).out || (bookings[0].user_id === null && (await guestSurge(venueId)))) return "hold";
      }
    }
  }
  return null;
}

/**
 * Finish a booking request that stopped after booking (partial or unresolved; B150, as the owner decided 11 December
 * 2026), where that is safe, or leave it to a person. The attempt is first taken over from the request that stopped,
 * only as it was read (its claim, never answered, finished or flagged, quiet `abandonedMs`), so of two servers, or a
 * server and the customer's retry, one finishes it and the other waits for it; the request, should it wake, can book
 * nothing more under the key.
 *
 * It is finished only where its bookings' terms were settled before it stopped and nothing after booking is a person's
 * (`leftToAPerson`). Then, in one transaction, under the new claim: each booking still standing and unpaid is paid as
 * the request asked (from the account's credit, or with the passes named), each payment refused where the credit or
 * pass does not cover it, as the request itself would have left it; the booker's agreement to the waiver recorded; the
 * venue's hold put where the venue holds bookings for payment, from when the booking was made (lib/holds.ts
 * `holdAsMade`), so one whose time has passed is let go as an unpaid hold is; the language kept; and the attempt marked
 * finished and answered with its bookings (`recovered: true`), reconciled. Every step checks what is already done (a
 * booking paid is not paid again, a pass entry is written once per place, a hold is never moved), so a run that stops
 * part-way is undone whole and the next run, or a request that woke, does each step once. Anything else is flagged
 * with its reason (`flagStoppedAttempt`).
 */
export async function recoverStoppedAttempt(key: string, opts: { abandonedMs?: number } = {}): Promise<Recovery> {
  const abandonedMs = opts.abandonedMs ?? ATTEMPT_ABANDONED_MS;
  const row = await attemptRow(key, ATTEMPT_STALE_MS, abandonedMs);
  if (!row) return "not_stopped";
  const state = stateOf(row);
  if (state === "processing") return "busy";
  if (state !== "partial" && state !== "unresolved") return "not_stopped";
  if (row.flagged) return "escalated";
  const claim = newClaim();
  const db = getDb();
  const taken = (await db
    .prepare(
      `UPDATE booking_attempts SET claim = ?, touched_at = now(), recoveries = recoveries + 1
        WHERE key = ? AND claim IS NOT DISTINCT FROM ? AND booking_ids IS NULL AND settled_at IS NULL AND flagged_at IS NULL
          AND COALESCE(touched_at, created_at) <= now() - (?::int * interval '1 millisecond')
        RETURNING recoveries, after_booking, priced_at IS NOT NULL AS priced, plan`
    )
    .get(claim, key, row.claim, abandonedMs)) as { recoveries: number; after_booking: string | null; priced: boolean; plan: string | null } | undefined;
  if (!taken) return "busy";
  const why = await leftToAPerson(key, { ...taken, recoveries: Number(taken.recoveries) });
  if (why) {
    await flagStoppedAttempt(key, why);
    return "escalated";
  }
  await finishStopped(key, claim, afterOf(taken.after_booking)!, planOf(taken));
  // A hold whose time has already passed lets its booking go now, as any unpaid hold is (it would at the next tick).
  try {
    await (await import("./holds")).releaseExpiredHolds();
  } catch (err) {
    console.error("[mysenam] letting go of holds after finishing a booking request failed:", err instanceof Error ? err.name : "unknown");
  }
  return "recovered";
}

/** The steps after booking that the app finishes, all in one transaction under `claim` (`recoverStoppedAttempt`). */
async function finishStopped(key: string, claim: string, after: AfterBooking, plan: string[] | null): Promise<void> {
  const db = getDb();
  const { signWaiver } = await import("./waivers");
  const { holdAsMade, holdPolicy } = await import("./holds");
  const { rememberLocale } = await import("./notify");
  await db.transaction(async () => {
    // Still this run's: one taken over again meanwhile (this run thought dead) is the other's to finish.
    const mine = await db
      .prepare("UPDATE booking_attempts SET touched_at = now() WHERE key = ? AND claim = ? AND booking_ids IS NULL AND settled_at IS NULL AND flagged_at IS NULL")
      .run(key, claim);
    if (mine.changes !== 1) throw new AttemptSuperseded();
    const bookings = await stoppedBookings(key);
    const ids = bookings.map((b) => b.id);
    const payable = () => bookings.filter((b) => b.status === "confirmed" && b.payment_status === "unpaid");
    // Paid as asked. Each payment locks its booking and pays it only while it is unpaid: one paid already (by the request
    // before it stopped, by the request woken, by the customer since) is refused as paid and left as it is.
    if (after.pay === "credit") {
      for (const b of payable()) await payBookingFromWallet(b.id);
    } else if (after.pay === "pass" && after.passes && after.passes.length > 0) {
      const found = (await db
        .prepare(`SELECT id, code FROM passes WHERE id IN (${after.passes.map(() => "?").join(",")})`)
        .all(...after.passes)) as { id: number; code: string }[];
      const codes = after.passes.map((id) => found.find((p) => Number(p.id) === id)?.code).filter((c): c is string => typeof c === "string");
      // A pass gone since cannot be told apart from the rest: nothing is paid, as the request's payment would have been refused.
      if (codes.length === after.passes.length)
        for (const b of payable()) await payBookingWithPasses(b.id, codes, { skipAbsent: after.group === true });
    }
    // The booker's own agreement to the waiver, which they ticked to book (once per number and waiver: never twice).
    if (after.waiver && bookings[0]) await signWaiver(bookings[0].venue_id, { phone: bookings[0].phone, name: bookings[0].name, bookingId: bookings[0].id });
    // The venue's hold, from when each booking was made, on what is still unpaid (never on an account's).
    if (bookings[0] && after.pay !== "account") {
      const policy = await holdPolicy(bookings[0].venue_id);
      if (policy.active) await holdAsMade(ids, policy.minutes);
    }
    if (isLocale(after.locale)) await rememberLocale(ids, after.locale);
    // Finished, and answered with its bookings as they stand: a retry is answered with them from now on.
    const { bookings: made, madeFor } = await linked(key);
    const rest = {
      skipped: notMade(plan, madeFor).map((date) => ({ date, reason: "not booked" })),
      seriesCode: made[0]?.seriesCode ?? null,
      rebuilt: true,
      recovered: true,
    };
    const done = await db
      .prepare(
        `UPDATE booking_attempts SET settled_at = now(), booking_ids = ?, answer = ?, answered_at = now(), resolved_at = now(), resolved_how = 'recovered',
                touched_at = now()
          WHERE key = ? AND claim = ? AND booking_ids IS NULL AND settled_at IS NULL`
      )
      .run(JSON.stringify(made.map((b) => b.id)), JSON.stringify(rest), key, claim);
    if (done.changes !== 1) throw new AttemptSuperseded();
  })();
}

/**
 * The scheduler's look, each minute: every attempt whose request booked and then stopped (quiet longer than
 * `abandonedMs`, never finished, answered or flagged) is finished where that is safe, or left to a person
 * (`recoverStoppedAttempt`). One that fails is tried again once it has been quiet as long again, and left to a person
 * after `ATTEMPT_MAX_RECOVERIES`; the run goes on with the others and then throws, so the scheduler's own alert says it
 * failed. While any is left to a person and not yet reconciled, the owners' alert is raised again once a day.
 */
export async function recoverStoppedAttempts(opts: { abandonedMs?: number } = {}): Promise<{ recovered: number; escalated: number; failed: number }> {
  const abandonedMs = opts.abandonedMs ?? ATTEMPT_ABANDONED_MS;
  const keys = (await getDb()
    .prepare(
      `SELECT a.key FROM booking_attempts a
        WHERE a.booking_ids IS NULL AND a.settled_at IS NULL AND a.flagged_at IS NULL
          AND COALESCE(a.touched_at, a.created_at) <= now() - (?::int * interval '1 millisecond')
          AND (EXISTS (SELECT 1 FROM booking_attempt_bookings l WHERE l.attempt_key = a.key) OR (a.made > 0 AND a.plan IS NULL))
        ORDER BY a.created_at, a.key LIMIT 100`
    )
    .all(abandonedMs)) as { key: string }[];
  const counts = { recovered: 0, escalated: 0, failed: 0 };
  for (const { key } of keys) {
    try {
      const outcome = await recoverStoppedAttempt(key, { abandonedMs });
      if (outcome === "recovered") counts.recovered++;
      else if (outcome === "escalated") counts.escalated++;
    } catch (err) {
      counts.failed++;
      console.error("[mysenam] could not finish a booking request stopped part-way:", err instanceof Error ? err.name : "unknown");
    }
  }
  await remindStoppedAttempts();
  if (counts.failed > 0) throw new Error(`${counts.failed} booking request(s) stopped part-way could not be finished now; each is tried again, and left to a person after ${ATTEMPT_MAX_RECOVERIES} tries`);
  return counts;
}

/**
 * Leave a stopped attempt to a person: flagged with why, the platform owners told (the alert lists every one not yet
 * reconciled) and the managers of its venue told by email, in their staff language, of their own venue's bookings only.
 * Once per attempt. True where it was flagged now.
 */
export async function flagStoppedAttempt(key: string, reason: StopReason): Promise<boolean> {
  const flagged = await getDb()
    .prepare(
      `UPDATE booking_attempts SET flagged_at = now(), stop_reason = ?
        WHERE key = ? AND flagged_at IS NULL AND booking_ids IS NULL AND settled_at IS NULL RETURNING key`
    )
    .get(reason, key);
  if (!flagged) return false;
  await tellStoppedAttempts();
  await tellVenueManagers(key, reason);
  return true;
}

const unreconciled = "flagged_at IS NOT NULL AND resolved_at IS NULL AND booking_ids IS NULL AND settled_at IS NULL";

/**
 * The owner marked the alert dealt with (POST /api/admin/system): every attempt it named, flagged before it was last
 * raised, is reconciled, and kept from then on only as long as a finished one is (lib/privacy.ts). A retry of one still
 * says which bookings stand. How many.
 */
export async function reconcileStoppedAttempts(): Promise<number> {
  const done = await getDb()
    .prepare(
      `UPDATE booking_attempts SET resolved_at = now(), resolved_how = 'owner'
        WHERE ${unreconciled}
          AND date_trunc('second', flagged_at AT TIME ZONE 'UTC') <= (SELECT s.last_at::timestamp FROM system_alerts s WHERE s.key = ?)`
    )
    .run(STOPPED_ATTEMPTS_ALERT);
  return done.changes;
}

/** The owners' alert raised again where any attempt left to a person is unreconciled and it was not raised in the last day (or was dealt with). */
async function remindStoppedAttempts(): Promise<void> {
  const db = getDb();
  if (!(await db.prepare(`SELECT 1 FROM booking_attempts WHERE ${unreconciled} LIMIT 1`).get())) return;
  const recent = await db.prepare("SELECT 1 FROM system_alerts WHERE key = ? AND last_at >= datetime('now', '-24 hours')").get(STOPPED_ATTEMPTS_ALERT);
  if (!recent) await tellStoppedAttempts();
}

/** What is said of one stopped attempt: its bookings, how many paid, the dates not booked; null for one whose bookings are not known. */
async function stoppedLine(row: { key: string; plan: string | null }): Promise<{ venueId: number; venue: string; line: StaffText; codes: string; made: number; paid: number } | null> {
  const { bookings, madeFor } = await linked(row.key);
  if (bookings.length === 0) return null;
  const venue = (await getDb()
    .prepare("SELECT v.id, v.name FROM courts c JOIN venues v ON v.id = c.venue_id WHERE c.id = ?")
    .get(bookings[0].courtId)) as { id: number; name: string } | undefined;
  const plan = planOf(row);
  const vars = {
    venue: venue?.name ?? "",
    codes: bookings.map((b) => b.code).join(", "),
    made: bookings.length,
    paid: bookings.filter((b) => b.paymentStatus === "paid").length,
  };
  return {
    venueId: Number(venue?.id ?? 0),
    venue: vars.venue,
    codes: vars.codes,
    made: vars.made,
    paid: vars.paid,
    line:
      plan && bookings.length < plan.length
        ? said("srv.alert.attemptPartial", { ...vars, of: plan.length, missing: notMade(plan, madeFor).join(", ") })
        : said("srv.alert.attemptUnresolved", vars),
  };
}

const WHY: Record<StopReason, "srv.alert.attemptWhyTerms" | "srv.alert.attemptWhyByHand" | "srv.alert.attemptWhyOnline" | "srv.alert.attemptWhyHold" | "srv.alert.attemptWhyUnknown" | "srv.alert.attemptWhyFailed"> = {
  terms: "srv.alert.attemptWhyTerms",
  by_hand: "srv.alert.attemptWhyByHand",
  online_payment: "srv.alert.attemptWhyOnline",
  hold: "srv.alert.attemptWhyHold",
  unknown: "srv.alert.attemptWhyUnknown",
  failed: "srv.alert.attemptWhyFailed",
};
const whyOf = (raw: string | null): StopReason => (raw && raw in WHY ? (raw as StopReason) : "unknown");

/** The owners told of every attempt left to a person and not yet reconciled, newest first (twenty listed), two lines each. */
async function tellStoppedAttempts(): Promise<void> {
  const db = getDb();
  const n = Number(((await db.prepare(`SELECT COUNT(*)::int AS n FROM booking_attempts WHERE ${unreconciled}`).get()) as { n: number }).n);
  if (n === 0) return;
  const rows = (await db
    .prepare(`SELECT key, plan, stop_reason FROM booking_attempts WHERE ${unreconciled} ORDER BY flagged_at DESC, key LIMIT 20`)
    .all()) as { key: string; plan: string | null; stop_reason: string | null }[];
  const lines: StaffText[] = [];
  for (const row of rows) {
    const told = await stoppedLine(row);
    lines.push(told ? told.line : said("srv.alert.attemptUnknown"));
    lines.push(said(WHY[whyOf(row.stop_reason)]));
  }
  lines.push(said("srv.alert.attemptsStoppedHelp"));
  await raiseAlert(STOPPED_ATTEMPTS_ALERT, said("srv.alert.attemptsStopped", { n }), lines.map(englishOf).join("\n"), lines);
}

/**
 * The managers of the venue whose bookings the attempt made, told once by email (the outbox's dedupe), each in their
 * staff language, as other venue alerts are (lib/owner-alerts.ts `tellVenueStaffEach`): that venue's booking codes, how
 * many are paid, and why the app left it to them. Nothing of any other venue or customer. Never throws.
 */
async function tellVenueManagers(key: string, reason: StopReason): Promise<void> {
  try {
    const row = (await getDb().prepare("SELECT key, plan FROM booking_attempts WHERE key = ?").get(key)) as { key: string; plan: string | null } | undefined;
    const told = row ? await stoppedLine(row) : null;
    if (!told || told.venueId === 0) return;
    await tellVenueStaffEach(
      told.venueId,
      (t) => ({
        subject: t("srv.attempt.venueSubject", { venue: told.venue, codes: told.codes }),
        body: `${t.say(told.line)}\n${t(WHY[reason])}\n\n${t("srv.attempt.venueBody")}`,
      }),
      { managersOnly: true, dedupeKey: `booking-attempt-stopped:${key}` }
    );
  } catch (err) {
    console.error("[mysenam] could not tell a venue's managers of a booking request stopped part-way:", err instanceof Error ? err.name : "unknown");
  }
}

/** A staff worklist contains only booking references and current recorded state, never the retry key or customer contacts. */
export interface StoppedAttemptReview {
  bookingId: number;
  venueId: number;
  venue: string;
  reason: StaffText;
  missing: string[] | null;
  bookings: {
    id: number; code: string; date: string; startMin: number; endMin: number;
    status: Booking["status"]; paymentStatus: Booking["paymentStatus"];
    total: number; sharesPaid: number; paidVia: Booking["paidVia"];
    paymentStarted: boolean; onlinePaid: boolean; account: boolean; holdUntil: string | null;
  }[];
  revision: string;
}
export interface StoppedAttemptWorklist { items: StoppedAttemptReview[]; more: boolean }

interface ReviewCandidate { key: string; booking_id: number; venue_id: number; plan: string | null; stop_reason: string | null }

/** Entire attempt must belong to one manageable venue. No guessing for legacy unlinked or mixed-venue attempts. */
async function reviewCandidates(admin: Admin, bookingId?: number): Promise<ReviewCandidate[]> {
  // Only the venues where they are a manager, before the limit: a desk role at another branch must not fill the page.
  const managed = admin.venueIds === null ? null : admin.venueIds.filter((v) => roleAt(admin, v) === "manager");
  if (admin.role === "desk" || (managed === null && admin.role !== "manager") || managed?.length === 0) return [];
  const scope = managed === null ? "" : ` AND MIN(c.venue_id) IN (${managed.map(() => "?").join(",")})`;
  const specific = bookingId === undefined ? "" : " AND MIN(l.booking_id) = ?";
  const rows = (await getDb().prepare(
    `SELECT a.key, a.plan, a.stop_reason, MIN(l.booking_id) AS booking_id, MIN(c.venue_id) AS venue_id
       FROM booking_attempts a JOIN booking_attempt_bookings l ON l.attempt_key = a.key
       JOIN bookings b ON b.id = l.booking_id JOIN courts c ON c.id = b.court_id
      WHERE a.flagged_at IS NOT NULL AND a.resolved_at IS NULL AND a.booking_ids IS NULL AND a.settled_at IS NULL
      GROUP BY a.key, a.plan, a.stop_reason, a.flagged_at
     HAVING MIN(c.venue_id) = MAX(c.venue_id)${scope}${specific}
      ORDER BY a.flagged_at, a.key LIMIT 21`
  ).all(...(managed ?? []), ...(bookingId === undefined ? [] : [bookingId]))) as ReviewCandidate[];
  return rows.map(r => ({ ...r, booking_id: Number(r.booking_id), venue_id: Number(r.venue_id) }))
    .filter(r => roleAt(admin, r.venue_id) === "manager");
}

async function reviewView(row: ReviewCandidate): Promise<StoppedAttemptReview | null> {
  const { bookings, madeFor } = await linked(row.key);
  const states = await stoppedBookings(row.key);
  if (!bookings.length || bookings.length !== states.length || states.some(b => b.venue_id !== row.venue_id)
    || bookings[0].id !== row.booking_id) return null;
  const venue = await getVenue(row.venue_id);
  if (!venue) return null;
  const plan = planOf(row);
  const view = {
    bookingId: row.booking_id, venueId: row.venue_id, venue: venue.name,
    reason: said(WHY[whyOf(row.stop_reason)]),
    missing: plan ? notMade(plan, madeFor) : null,
    bookings: bookings.map(b => ({
      id: b.id, code: b.code, date: b.date, startMin: b.startMin, endMin: b.endMin,
      status: b.status, paymentStatus: b.paymentStatus, total: b.totalPrice, sharesPaid: b.sharesPaid,
      paidVia: b.paidVia ?? null,
      paymentStarted: states.some(s => s.id === b.id && s.payment_started), onlinePaid: b.paidOnline === true,
      account: b.accountId != null, holdUntil: b.holdUntil ?? null,
    })),
  };
  return { ...view, revision: crypto.createHash("sha256").update(JSON.stringify(view)).digest("hex") };
}

export async function stoppedAttemptWorklist(admin: Admin): Promise<StoppedAttemptWorklist> {
  return getDb().transaction(async () => {
    const rows = await reviewCandidates(admin);
    const items: StoppedAttemptReview[] = [];
    for (const row of rows.slice(0, 20)) {
      const view = await reviewView(row);
      if (view) items.push(view);
    }
    return { items, more: rows.length > 20 };
  })();
}

/** A manager confirms one reviewed attempt, not a financial action. Recheck the venue and the displayed evidence. */
export async function reconcileVenueAttempt(admin: Admin, bookingId: number, revision: string): Promise<"done" | "not_found" | "changed"> {
  const db = getDb();
  return db.transaction(async () => {
    const [row] = await reviewCandidates(admin, bookingId);
    if (!row) return "not_found" as const;
    const acting = atBranch(admin, row.venue_id);
    if (!acting || acting.role !== "manager") return "not_found" as const;
    const current = await reviewView(row);
    if (!current || current.revision !== revision) return "changed" as const;
    const done = await db.prepare(
      `UPDATE booking_attempts SET resolved_at = now(), resolved_how = 'manager'
        WHERE key = ? AND ${unreconciled}`
    ).run(row.key);
    if (done.changes !== 1) return "changed" as const;
    // Write the audit in the same transaction. A failed audit must not lose this review.
    await db.prepare(
      "INSERT INTO staff_actions (admin_id, admin_name, venue_id, booking_code, action, detail, acting_role) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run(acting.id, acting.name, row.venue_id, current.bookings[0].code, "booking.attempt_reconciled",
      `Reviewed interrupted request; ${current.bookings.length} linked booking(s). No booking or payment changed by reconciliation.`, "manager");
    return "done" as const;
  })();
}
