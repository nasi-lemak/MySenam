import { DURATIONS, MOST_PEOPLE, searchQuery } from "@/app/search/search-address";
import { addDays, isPastSlot, isValidDateString, todayISO } from "./time";
import { isAmount } from "./region";

export const INTENT_DAYS = 14;
export const INTENT_LENGTHS = DURATIONS.filter(n => n <= 180);

export interface PlayIntent {
  sport: string;
  area: string;
  date: string;
  fromHour: number;
  toHour: number;
  minutes: number;
  people: number;
  maxShare: number | null;
}

export interface SavedPlayIntent extends PlayIntent { id: string }

const integer = (value: unknown, low: number, high: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= low && value <= high;

/** Only the explicit coarse-area choices are retained, never a point, a contact or arbitrary free text. */
export function readPlayIntent(body: Record<string, unknown>, sports: readonly string[], areas: readonly string[]): PlayIntent | null {
  const { sport, area, date, fromHour, toHour, minutes, people, maxShare } = body;
  if (typeof sport !== "string" || !sports.includes(sport) || typeof area !== "string" || !areas.includes(area) ||
      typeof date !== "string" || !isValidDateString(date) || addDays(date, 0) !== date ||
      date < todayISO() || date > addDays(todayISO(), INTENT_DAYS) ||
      !integer(fromHour, 0, 23) || !integer(toHour, fromHour, 23) || isPastSlot(date, toHour) ||
      typeof minutes !== "number" || !INTENT_LENGTHS.includes(minutes) ||
      !integer(people, 1, MOST_PEOPLE) || (maxShare !== null && !isAmount(maxShare, 0, 10000))) return null;
  return { sport, area, date, fromHour, toHour, minutes, people, maxShare: maxShare as number | null };
}

export function intentQuery(intent: PlayIntent): string {
  const q = new URLSearchParams({ sport: intent.sport, area: intent.area, date: intent.date, from: String(intent.fromHour),
    to: String(intent.toHour), minutes: String(intent.minutes), people: String(intent.people) });
  if (intent.maxShare !== null) q.set("budget", String(intent.maxShare));
  return q.toString();
}

export function intentCourtSearch(intent: PlayIntent, host = false): string {
  return "/search?" + searchQuery({ ...intent, near: null, has: [], sort: "cheapest", way: "times", host });
}

export function intentFromQuery(q: Record<string, string | string[] | undefined>, sports: readonly string[], areas: readonly string[]): PlayIntent | null {
  const one = (key: string) => typeof q[key] === "string" ? q[key] as string : undefined;
  const num = (key: string) => one(key)?.trim() ? Number(one(key)) : NaN;
  return readPlayIntent({ sport: one("sport"), area: one("area"), date: one("date"), fromHour: num("from"),
    toHour: num("to"), minutes: num("minutes"), people: num("people"), maxShare: one("budget")?.trim() ? num("budget") : null }, sports, areas);
}

/** Budget is an explicit per-person ceiling; a court's total must fit the people already in this party. */
export function courtFitsBudget(total: number, intent: PlayIntent): boolean {
  return intent.maxShare === null || Math.round(total * 100) <= Math.round(intent.maxShare * 100) * intent.people;
}
