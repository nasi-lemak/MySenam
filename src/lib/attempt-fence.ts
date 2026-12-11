import { AsyncLocalStorage } from "async_hooks";
import { getDb } from "./db";

/**
 * A booking attempt's fence (lib/booking-attempts.ts; migration 0393; B124): the bookings a request makes under a key it
 * holds are counted on the key in the transaction that makes each one, and only while the key is still that request's.
 * A retry may take over a key whose first request seems to have died with nothing made; should that request still be
 * at work, its next booking finds the key no longer its own and is undone, so one attempt never books twice. Kept apart
 * from lib/booking-attempts.ts, which reads bookings from lib/store.ts, so the store can call it without a cycle.
 */

const holding = new AsyncLocalStorage<{ key: string; claim: string }>();

/** The key was taken over by a retry while this request was booking: it books nothing more. */
export class AttemptSuperseded extends Error {
  constructor() {
    super("ATTEMPT_SUPERSEDED");
    this.name = "AttemptSuperseded";
  }
}

/** Run `work` as the request holding `key` with `claim`: each booking it makes is counted on the key, or not made. */
export function underAttempt<T>(key: string, claim: string, work: () => Promise<T>): Promise<T> {
  return holding.run({ key, claim }, work);
}

/**
 * Inside the transaction that makes a booking: count it on the attempt this request holds, or throw `AttemptSuperseded`
 * (undoing the booking) where the key is no longer this request's. Nothing where no attempt is held.
 */
export async function attemptMade(): Promise<void> {
  const held = holding.getStore();
  if (!held) return;
  const done = await getDb()
    .prepare("UPDATE booking_attempts SET made = made + 1 WHERE key = ? AND claim = ? AND booking_ids IS NULL")
    .run(held.key, held.claim);
  if (done.changes !== 1) throw new AttemptSuperseded();
}
