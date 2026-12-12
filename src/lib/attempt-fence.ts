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

/** Whether this request holds a booking attempt (it was sent with a key). */
export function attemptHeld(): boolean {
  return holding.getStore() !== undefined;
}

/** Run `work` as the request holding `key` with `claim`: each booking it makes is linked to the key, or not made. */
export function underAttempt<T>(key: string, claim: string, work: () => Promise<T>): Promise<T> {
  return holding.run({ key, claim }, work);
}

/**
 * What a request will do once its bookings are made (migration 0397; B150): what the app may finish by itself should the
 * request stop before it does (lib/booking-attempts.ts `recoverStoppedAttempt`), and the steps it leaves to a person.
 * Ids and choices only: no name, number, email or pass code.
 */
export interface AfterBooking {
  /** How it is paid: from the account's credit, with passes (by id), on a company account, or nothing now. */
  pay: "credit" | "pass" | "account" | null;
  /** The passes named, by id, in the order given; where one named does not exist, the request's payment would fail and the list is empty. */
  passes?: number[];
  /** Several courts booked as one: each person's pass pays where they are (`skipAbsent`). */
  group?: boolean;
  /** The booker agreed to the venue's waiver for themself. */
  waiver?: boolean;
  /** Booked online by the customer, not by the venue's staff. */
  online: boolean;
  /** The language the request was made in. */
  locale: string;
  /**
   * The steps after booking the app does not finish by itself, named: people named on it (`people`), a renewal of a
   * weekly booking (`renewal`), a member's guest at the counter (`guest`), a manager's override (`override`), a ladder
   * challenge (`ladder`), payment taken at the counter (`counter`).
   */
  byHand: string[];
}

/**
 * Before anything is booked: what the request means to book, one date for each booking it will make (a weekly booking's
 * weeks, or one per court of several booked as one), so a retry can tell a request that made all of it from one that
 * made part, and what it will do after booking (`after`). Kept until a day after the last of them at least where the
 * request stops part-way (lib/privacy.ts). Throws `AttemptSuperseded` where the key is no longer this request's.
 * Nothing where no attempt is held.
 */
export async function attemptPlanned(dates: string[], after: AfterBooking | null = null): Promise<void> {
  const held = holding.getStore();
  if (!held || dates.length === 0) return;
  const last = dates.reduce((a, b) => (b > a ? b : a));
  const done = await getDb()
    .prepare(
      `UPDATE booking_attempts SET plan = ?, after_booking = ?, keep_until = (?::date + 1), touched_at = clock_timestamp()
        WHERE key = ? AND claim = ? AND booking_ids IS NULL AND settled_at IS NULL`
    )
    .run(JSON.stringify(dates), after ? JSON.stringify(after) : null, last, held.key, held.claim);
  if (done.changes !== 1) throw new AttemptSuperseded();
}

/**
 * The bookings' terms are settled: a coach, extras and discounts put on, the price the customer accepted checked, the
 * account charged. What is left is paying, holding and recording, which the app can finish by itself should the request
 * stop now (B150). Where it cannot be written, a request that stops is left to a person, as before, and the request goes
 * on; where the key is no longer this request's (the app took it over), throws `AttemptSuperseded`: it does nothing more.
 */
export async function attemptPriced(): Promise<void> {
  const held = holding.getStore();
  if (!held) return;
  let done: { changes: number };
  try {
    done = await getDb()
      .prepare(
        "UPDATE booking_attempts SET priced_at = now(), touched_at = clock_timestamp() WHERE key = ? AND claim = ? AND booking_ids IS NULL AND settled_at IS NULL"
      )
      .run(held.key, held.claim);
  } catch (err) {
    console.error("[mysenam] could not mark a booking attempt's terms settled:", err instanceof Error ? err.name : "unknown");
    return;
  }
  if (done.changes !== 1) throw new AttemptSuperseded();
}

/** Still this request's: shown at work now (by the clock, not the transaction's start), or `AttemptSuperseded`. */
async function stillMine(held: { key: string; claim: string }): Promise<void> {
  const done = await getDb()
    .prepare("UPDATE booking_attempts SET touched_at = clock_timestamp() WHERE key = ? AND claim = ? AND booking_ids IS NULL AND settled_at IS NULL")
    .run(held.key, held.claim);
  if (done.changes !== 1) throw new AttemptSuperseded();
}

/**
 * One step after booking (a coach, extras, a discount, the account, a payment, the hold, the waiver, the language; B150),
 * done only while the key is still this request's, and shown as work: in one transaction that first marks the attempt
 * touched under this request's claim, which holds the attempt's row until the step commits, then does the step, then marks
 * it touched again. So the app cannot take the attempt over while a step is under way (its takeover waits for the row and
 * then finds it touched just now), and once the app has taken it over (the request quiet `ATTEMPT_ABANDONED_MS` between
 * two steps), the request's next step throws `AttemptSuperseded` with nothing of it done: the original request never
 * completes a step after a recovery took over, and a slow request that is still at work is never taken for one that
 * stopped. Nothing different where no attempt is held (a request with no key).
 */
export async function attemptStep<T>(work: () => Promise<T>): Promise<T> {
  const held = holding.getStore();
  if (!held) return work();
  const db = getDb();
  return db.transaction(async () => {
    await stillMine(held);
    // Under a savepoint of its own: a failure the step's caller catches leaves nothing of it, and is not taken for the fence's.
    const out = await db.transaction(work)();
    await stillMine(held);
    return out;
  })();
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
  // By the clock, not the transaction's start: a weekly booking made in one long transaction shows when it last made one.
  const done = await db
    .prepare("UPDATE booking_attempts SET made = made + 1, touched_at = clock_timestamp() WHERE key = ? AND claim = ? AND booking_ids IS NULL AND settled_at IS NULL")
    .run(held.key, held.claim);
  if (done.changes !== 1) throw new AttemptSuperseded();
  await db
    .prepare("INSERT INTO booking_attempt_bookings (attempt_key, booking_id, made_for, claim) VALUES (?, ?, ?, ?)")
    .run(held.key, bookingId, date, held.claim);
}

/**
 * Every step after booking is done (the coach, extras, discounts, the account, payment, the hold): written before the
 * customer is messaged and the answer kept, so a retry finding the answer missing still knows the request finished and
 * answers with its bookings rather than calling it unresolved. Where it cannot be written, a retry finds the attempt
 * unfinished and says so, which is the truth as far as anybody can tell, and the request goes on to answer. Where the key
 * is no longer this request's (the app took it over and finishes or flags it), throws `AttemptSuperseded`: this request
 * neither messages the customer nor keeps an answer over the app's.
 */
export async function attemptSettled(): Promise<void> {
  const held = holding.getStore();
  if (!held) return;
  let done: { changes: number };
  try {
    done = await getDb()
      .prepare("UPDATE booking_attempts SET settled_at = now(), touched_at = clock_timestamp() WHERE key = ? AND claim = ? AND booking_ids IS NULL AND settled_at IS NULL")
      .run(held.key, held.claim);
  } catch (err) {
    console.error("[mysenam] could not mark a booking attempt finished:", err instanceof Error ? err.name : "unknown");
    return;
  }
  if (done.changes !== 1) throw new AttemptSuperseded();
}
