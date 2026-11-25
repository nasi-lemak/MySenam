/**
 * The venue page's address says what is chosen on its booking board, so a
 * refresh, Back, a sign-in or a link sent to a friend opens the same choice:
 * `sport`, `date`, and with a time picked `court` (an id, or `any`), `start`
 * (minutes of the day) and `minutes` (its length). The page reads them back
 * (app/venue/[id]/page.tsx `parseInitialSelection`); anything else in the
 * query (where a search came from, a heading) is kept as it is.
 */

import { readTag, readVia, TAG_PARAM, VIA_PARAM } from "./booking-source";

/** The query keys that say the choice, the older `hour=&duration=` among them. */
export const CHOICE_KEYS = ["sport", "date", "court", "start", "minutes", "hour", "duration"] as const;

/** The "Any court" row, in the address. */
export const ANY_COURT_PARAM = "any";

export interface AddressChoice {
  sport: string;
  date: string;
  /** A time picked: its court (-1 for any court), start and length in minutes. */
  pick?: { courtId: number; start: number; minutes: number } | null;
}

/** A query string (with its "?", or empty) with the choice written over what was there. */
export function choiceSearch(search: string, choice: AddressChoice): string {
  const q = new URLSearchParams(search);
  for (const key of CHOICE_KEYS) q.delete(key);
  q.set("sport", choice.sport);
  q.set("date", choice.date);
  if (choice.pick) {
    q.set("court", choice.pick.courtId === -1 ? ANY_COURT_PARAM : String(choice.pick.courtId));
    q.set("start", String(choice.pick.start));
    q.set("minutes", String(choice.pick.minutes));
  }
  const text = q.toString();
  return text ? `?${text}` : "";
}

/**
 * Just the choice from a page's query, for a link that comes back to it (a sign-in's `next`): with its "?", or empty.
 * Where the visitor came from (`via`, and the venue's tag `c`; lib/booking-source.ts) goes with it, as checked there.
 */
export function choiceOnly(query: Record<string, string | string[] | undefined>): string {
  const q = new URLSearchParams();
  for (const key of CHOICE_KEYS) {
    const value = Array.isArray(query[key]) ? query[key][0] : query[key];
    if (typeof value === "string" && value !== "" && value.length <= 40) q.set(key, value);
  }
  const via = readVia(query[VIA_PARAM]);
  const tag = readTag(query[TAG_PARAM]);
  if (via) q.set(VIA_PARAM, via);
  if (tag) q.set(TAG_PARAM, tag);
  const text = q.toString();
  return text ? `?${text}` : "";
}

/**
 * The venue's booking page for a ladder challenge (`bookingPage`, the page and its `?sport=`), opened on the day the two
 * agreed and, with a time agreed too, on that start for the match's length on any court, so the board shows that time
 * picked. Only a choice on the board: nothing is held or booked by following it, and the board checks the time as for
 * anybody. With the challenge's `id`, `challenge=` carries it (its id alone, nothing secret) so the booking made there is
 * attached to it once confirmed (lib/ladders.ts `settleChallengeBooking`;
 * docs/features/tournaments.md#court-time-and-booking-for-a-challenge).
 */
export function challengeBookingHref(bookingPage: string, c: { id?: number; agreedOn: string | null; agreedMin: number | null }, minutes: number): string {
  const at = bookingPage.indexOf("?");
  const path = at === -1 ? bookingPage : bookingPage.slice(0, at);
  const query = new URLSearchParams(at === -1 ? "" : bookingPage.slice(at + 1));
  if (c.id !== undefined) query.set(CHALLENGE_PARAM, String(c.id));
  if (!c.agreedOn) {
    const text = query.toString();
    return `${path}${text ? `?${text}` : ""}`;
  }
  const sport = query.get("sport") ?? "";
  const timed = c.agreedMin !== null && Number.isInteger(minutes) && minutes > 0;
  return `${path}${choiceSearch(`?${query.toString()}`, { sport, date: c.agreedOn, pick: timed ? { courtId: -1, start: c.agreedMin!, minutes } : null })}`;
}

/** The query key that carries a ladder challenge's id from *Book a court* to the booking form. */
export const CHALLENGE_PARAM = "challenge";
