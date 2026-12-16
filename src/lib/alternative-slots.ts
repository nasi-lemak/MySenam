import { addDays, isValidDateString } from "./time";
import { MAX_VENUE_AHEAD_DAYS } from "./types";
import type { SearchInput, SearchResult } from "./store";

/** An explicit recovery request may do at most four bounded availability reads.
 * Never change sport, duration, location, facilities or group/eligibility context. */
export const ALTERNATIVE_COURT_LIMIT = 100;
export const ALTERNATIVE_RESULT_LIMIT = 3;
const LAST_START = 23 * 60;
export type AlternativeKind = "earlier" | "later" | "nextDay";
export interface AlternativeWindow {
  kind: AlternativeKind;
  date: string;
  fromMin: number;
  toMin: number;
}
export interface AlternativeSlot { window: AlternativeWindow; result: SearchResult }

export function alternativeWindows(date: string, fromMin: number, toMin: number, today: string): AlternativeWindow[] {
  const last = addDays(today, MAX_VENUE_AHEAD_DAYS);
  if (!isValidDateString(date) || date < today || date > last || !Number.isInteger(fromMin) || !Number.isInteger(toMin) || fromMin < 0 || toMin < fromMin || toMin > 1440) return [];
  const windows: AlternativeWindow[] = [];
  // Same place and day before a different day. These windows cannot overlap the original one.
  if (fromMin > 0) windows.push({ kind: "earlier", date, fromMin: 0, toMin: Math.min(fromMin - 1, LAST_START) });
  if (toMin < LAST_START) windows.push({ kind: "later", date, fromMin: toMin + 1, toMin: LAST_START });
  for (let i = 1; i <= 2; i++) {
    const day = addDays(date, i);
    if (day <= last) windows.push({ kind: "nextDay", date: day, fromMin, toMin });
  }
  return windows;
}

/** Keep one real result per distinct window, up to three, using the existing engine.
 * The injected finder also makes the exact preservation of constraints testable. */
export async function findAlternativeSlots(input: SearchInput & { fromMin: number; toMin: number }, today: string,
  find: (input: SearchInput) => Promise<SearchResult[]>): Promise<AlternativeSlot[]> {
  const slots: AlternativeSlot[] = [];
  for (const window of alternativeWindows(input.date, input.fromMin, input.toMin, today)) {
    const results = await find({ ...input, date: window.date, fromMin: window.fromMin, toMin: window.toMin, sort: "soonest", limit: 20 });
    // Prefer the returned start nearest the requested window for an earlier option.
    // The engine limits results, so this is not a claim to find the global nearest slot.
    const matches = results.filter((r) => r.startMin >= window.fromMin && r.startMin <= window.toMin);
    const result = window.kind === "earlier" ? matches.reduce<SearchResult | undefined>((best, r) => !best || r.startMin > best.startMin ? r : best, undefined) : matches[0];
    if (result) slots.push({ window, result });
    if (slots.length >= ALTERNATIVE_RESULT_LIMIT) break;
  }
  return slots;
}
