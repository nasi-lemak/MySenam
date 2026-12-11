import crypto from "crypto";
import { getDb } from "./db";
import { findBookingsByIds } from "./store";
import { bookingLinkPath } from "./booking-access";
import type { Booking } from "./types";

/**
 * A booking sent twice books once (docs/features/booking.md#a-booking-sent-twice; migration 0391).
 *
 * On a weak signal the answer to *Book* can be lost after the server has booked: the customer sees an error, presses
 * *Book* again, and had a second court (audit DSC-01). The booking form now makes one random key for each selection it
 * opens (`attemptKey`) and sends it again on every retry. `POST /api/bookings`:
 *
 * 1. `claimAttempt`: the first request with a key claims it, in one insert, so of two arriving together only one books.
 *    The claim carries a random token: every booking the request makes is counted on the key in its own transaction,
 *    only while the token is still the request's (lib/attempt-fence.ts, migration 0393).
 * 2. Booked: `keepAnswer` keeps the ids of the bookings made (a weekly series' or a group's every one) and the rest of
 *    the answer, with nothing personal in it; where that cannot be stored, the ids alone, and where not even they can,
 *    the key stays held (never given back once something was booked). Refused: `releaseAttempt` gives the key back, so
 *    trying again tries again.
 * 3. The same key again, from the same caller: `replayAttempt` answers with those bookings as they stand now, in the
 *    first answer's shape. While the first is still at work, the second waits for it (in `claimAttempt`), then answers
 *    the same; a refusal there lets it book itself. Still unanswered once the claim is older than the wait
 *    (`ATTEMPT_STALE_MS`) with nothing made, the first is taken to have died: the retry takes the key over with a token
 *    of its own and books (B124), and the first, should it still be at work, can book nothing more. With something made
 *    and unanswered: `ATTEMPT_BUSY`, booking nothing, until the key is deleted.
 *
 * The caller is an account, a member of staff, or a guest's phone number, kept only as a digest. A key from another
 * caller books nothing and returns nothing of theirs. Attempts are kept two days, long past any retry, and deleted by the
 * daily retention run (lib/privacy.ts).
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

/** How long a retry waits for the first request with its key, and how old an unanswered claim with nothing made must be before a retry takes it over. */
export const ATTEMPT_STALE_MS = 20_000;

interface AttemptRow {
  caller: string;
  booking_ids: string | null;
  answer: string | null;
  claim: string | null;
  made: number;
  /** Whether the claim is older than `ATTEMPT_STALE_MS`, by the database's clock. */
  stale: boolean;
}

async function attemptRow(key: string, staleMs: number): Promise<AttemptRow | null> {
  return (
    ((await getDb()
      .prepare(
        "SELECT caller, booking_ids, answer, claim, made, created_at <= now() - (?::int * interval '1 millisecond') AS stale FROM booking_attempts WHERE key = ?"
      )
      .get(staleMs, key)) as AttemptRow | undefined) ?? null
  );
}

const newClaim = () => crypto.randomBytes(16).toString("hex");

export type Claim =
  /** This request is the first (or took over from a first that died with nothing booked): it books under `claim`, then answers or releases the key. */
  | { state: "claimed"; claim: string }
  /** Booked already, by this caller: the answer to give again. */
  | { state: "answered"; body: Record<string, unknown> }
  /** Still being booked by the first request after waiting for it. */
  | { state: "busy" }
  /** The key is another caller's. */
  | { state: "foreign" };

/**
 * Claim the key for this request, or find what became of it. Waits up to `waitMs` for a first request still at work,
 * checking every `stepMs`. A first request's claim older than `staleMs` with nothing made and no answer is taken over
 * (B124): in one conditional update, so of two retries only one takes it, and never once a booking was made under it.
 */
export async function claimAttempt(key: string, caller: string, opts: { waitMs?: number; stepMs?: number; staleMs?: number } = {}): Promise<Claim> {
  const waitMs = opts.waitMs ?? ATTEMPT_STALE_MS;
  const stepMs = opts.stepMs ?? 150;
  const staleMs = opts.staleMs ?? ATTEMPT_STALE_MS;
  const started = Date.now();
  for (;;) {
    const claim = newClaim();
    const put = await getDb()
      .prepare("INSERT INTO booking_attempts (key, caller, claim) VALUES (?, ?, ?) ON CONFLICT (key) DO NOTHING")
      .run(key, caller, claim);
    if (put.changes === 1) return { state: "claimed", claim };
    const row = await attemptRow(key, staleMs);
    // Given back between the insert and the read (the first was refused): claim it again.
    if (!row) continue;
    if (row.caller !== caller) return { state: "foreign" };
    if (row.booking_ids !== null) return { state: "answered", body: await replayAttempt(row) };
    // The first seems to have died with nothing booked: take the key over, only as it was read (the same claim, still
    // nothing made, still unanswered). Its bookings, should it still be at work, are then refused by the fence.
    if (row.stale && Number(row.made) === 0) {
      const took = await getDb()
        .prepare(
          `UPDATE booking_attempts SET claim = ?, created_at = now()
            WHERE key = ? AND caller = ? AND booking_ids IS NULL AND made = 0 AND claim IS NOT DISTINCT FROM ?`
        )
        .run(claim, key, caller, row.claim);
      if (took.changes === 1) return { state: "claimed", claim };
      continue;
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
 * link, without the rest of the first answer's notes); should that fail too, the key is left held, unanswered, so a
 * retry waits and is answered *busy*, booking nothing, rather than booking again. Never throws: the booking stands
 * either way, and its answer goes back to the customer. True when the bookings can be given again.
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
    console.error("[mysenam] could not store a booking attempt's bookings; its key stays held:", err instanceof Error ? err.name : "unknown");
    return false;
  }
}

/**
 * Refused, or failed before booking: the key is free again. Never after a booking was made (`keepAnswer`), and only while
 * the key is still this request's (`claim`): one taken over by a retry is the retry's to answer or give back.
 */
export async function releaseAttempt(key: string, claim: string): Promise<void> {
  await getDb().prepare("DELETE FROM booking_attempts WHERE key = ? AND booking_ids IS NULL AND claim IS NOT DISTINCT FROM ?").run(key, claim);
}

/** The first answer again, with its bookings read as they stand now (paid, held, a coach on it), and `replayed` set. */
async function replayAttempt(row: AttemptRow): Promise<Record<string, unknown>> {
  const ids = JSON.parse(row.booking_ids ?? "[]") as number[];
  const bookings = await findBookingsByIds(ids);
  const rest = JSON.parse(row.answer ?? "{}") as Record<string, unknown>;
  const first = bookings[0] ?? null;
  return { ...rest, booking: first, bookings, link: first ? bookingLinkPath(first.code, first.date) : null, replayed: true };
}
