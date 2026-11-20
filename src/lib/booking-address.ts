/**
 * The venue page's address says what is chosen on its booking board, so a
 * refresh, Back, a sign-in or a link sent to a friend opens the same choice:
 * `sport`, `date`, and with a time picked `court` (an id, or `any`), `start`
 * (minutes of the day) and `minutes` (its length). The page reads them back
 * (app/venue/[id]/page.tsx `parseInitialSelection`); anything else in the
 * query (where a search came from, a heading) is kept as it is.
 */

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

/** Just the choice from a page's query, for a link that comes back to it (a sign-in's `next`): with its "?", or empty. */
export function choiceOnly(query: Record<string, string | string[] | undefined>): string {
  const q = new URLSearchParams();
  for (const key of CHOICE_KEYS) {
    const value = Array.isArray(query[key]) ? query[key][0] : query[key];
    if (typeof value === "string" && value !== "" && value.length <= 40) q.set(key, value);
  }
  const text = q.toString();
  return text ? `?${text}` : "";
}
