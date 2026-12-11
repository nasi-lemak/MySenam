import { AsyncLocalStorage } from "async_hooks";
import { getDb } from "./db";

/**
 * A booking attempt's fence (lib/booking-attempts.ts; migrations 0393 and 0394; B124): the bookings a request makes under
 * a key it holds are each linked to the key (`booking_attempt_bookings`) in the transaction that makes the booking, and
 * only while the key is still that request's. A retry may take over a key whose first request seems to have died with
 * nothing standing under it; should that request still be at work, its next booking finds the key no longer its own and
 * is undone, so one attempt never books twice. Kept apart from lib/booking-attempts.ts, which reads bookings from
 * lib/store.ts, so the store can call it without a cycle.
 */

const holding = new AsyncLocalStorage<{ key: string; claim: string }>();

/** The key was taken over by a retry while this request was booking: it books nothing more. */
export class AttemptSuperseded extends Error {
  constructor() {
    super("ATTEMPT_SUPERSEDED");
    this.name = "AttemptSuperseded";
  }
}

/** Run `work` as the request holding `key` with `claim`: each booking it makes is linked to the key, or not made. */
export function underAttempt<T>(key: string, claim: string, work: () => Promise<T>): Promise<T> {
  return holding.run({ key, claim }, work);
}

/**
 * Before anything is booked: what the request means to book, one date for each booking it will make (a weekly booking's
 * weeks, or one per court of several booked as one), so a retry can tell a request that made all of it from one that
 * made part. Kept until a day after the last of them where the request stops part-way (lib/privacy.ts). Throws
 * `AttemptSuperseded` where the key is no longer this request's. Nothing where no attempt is held.
 */
export async function attemptPlanned(dates: string[]): Promise<void> {
  const held = holding.getStore();
  if (!held || dates.length === 0) return;
  const last = dates.reduce((a, b) => (b > a ? b : a));
  const done = await getDb()
    .prepare(
      `UPDATE booking_attempts SET plan = ?, keep_until = (?::date + 1), touched_at = now()
        WHERE key = ? AND claim = ? AND booking_ids IS NULL AND settled_at IS NULL`
    )
    .run(JSON.stringify(dates), last, held.key, held.claim);
  if (done.changes !== 1) throw new AttemptSuperseded();
}

/**
 * Inside the transaction that makes a booking: link it, with the date it is for, to the attempt this request holds (and count it), or throw
 * `AttemptSuperseded` (undoing the booking) where the key is no longer this request's. The count is on the attempt's
 * own row, so a retry taking the key over in the meantime waits for this transaction and then finds it changed; the
 * link says which booking, and goes with the booking should it be undone or deleted. Nothing where no attempt is held.
 */
export async function attemptMade(bookingId: number, date: string): Promise<void> {
  const held = holding.getStore();
  if (!held) return;
  const db = getDb();
  const done = await db
    .prepare("UPDATE booking_attempts SET made = made + 1, touched_at = now() WHERE key = ? AND claim = ? AND booking_ids IS NULL AND settled_at IS NULL")
    .run(held.key, held.claim);
  if (done.changes !== 1) throw new AttemptSuperseded();
  await db
    .prepare("INSERT INTO booking_attempt_bookings (attempt_key, booking_id, made_for, claim) VALUES (?, ?, ?, ?)")
    .run(held.key, bookingId, date, held.claim);
}

/**
 * Every step after booking is done (the coach, extras, discounts, the account, payment, the hold): written before the
 * customer is messaged and the answer kept, so a retry finding the answer missing still knows the request finished and
 * answers with its bookings rather than calling it unresolved. Never throws: where it cannot be written, a retry finds
 * the attempt unfinished and says so, which is the truth as far as anybody can tell.
 */
export async function attemptSettled(): Promise<void> {
  const held = holding.getStore();
  if (!held) return;
  try {
    await getDb()
      .prepare("UPDATE booking_attempts SET settled_at = now(), touched_at = now() WHERE key = ? AND claim = ? AND booking_ids IS NULL")
      .run(held.key, held.claim);
  } catch (err) {
    console.error("[mysenam] could not mark a booking attempt finished:", err instanceof Error ? err.name : "unknown");
  }
}
