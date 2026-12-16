import { addDays, dayOfWeek } from "./time";
import type { PlayerPreferences } from "./player-preferences";

export type StarterKind = "court" | "game" | "class";
export interface StarterOpportunity {
  kind: StarterKind;
  sport: string;
  venue: string;
  area: string;
  date: string;
  startMin: number;
  endMin: number;
  price: number;
  favourite: boolean;
  href: string;
  title?: string;
}
export interface StarterResult {
  status: "matches" | "none" | "setup" | "unavailable";
  rows: StarterOpportunity[];
  sports: string[];
}
export const STARTER_DAYS = 14;
export const STARTER_DAY_PROBES = 3;
export const STARTER_SPORTS = 2;
export const STARTER_VENUES = 6;

/** No history is required. An unselected day is flexible, not a guessed routine. */
export function starterDates(today: string, weekdays: readonly number[]): string[] {
  return Array.from({ length: STARTER_DAYS }, (_, i) => addDays(today, i))
    .filter(d => !weekdays.length || weekdays.includes(dayOfWeek(d))).slice(0, STARTER_DAY_PROBES);
}
export function matchesStarterTime(p: PlayerPreferences, date: string, start: number, end: number): boolean {
  return end > start && (!p.weekdays.length || p.weekdays.includes(dayOfWeek(date))) &&
    (p.startMin === null || Math.abs(start - p.startMin) <= 60) &&
    (p.minutes === null || end - start === p.minutes);
}
export function matchesStarterQuote(p: PlayerPreferences, price: number): boolean {
  return Number.isFinite(price) && price >= 0 && (p.maxCourtPrice === null || price <= p.maxCourtPrice);
}
/** Explicit sports always win. Saved venues may supply a sport only when none was chosen. */
export function starterSports(p: PlayerPreferences, favouriteSports: readonly string[]): string[] {
  if (!p.enabled) return [];
  return [...new Set(p.sports.length ? p.sports : favouriteSports)].slice(0, STARTER_SPORTS);
}
export function selectStarterRows(rows: StarterOpportunity[]): StarterOpportunity[] {
  const sorted = [...rows].sort((a,b) => Number(b.favourite) - Number(a.favourite) || a.date.localeCompare(b.date) || a.startMin - b.startMin || a.price - b.price || a.href.localeCompare(b.href));
  // One per kind, never a wall of almost identical recommendations.
  return (["court","game","class"] as const).flatMap(kind => {
    const row = sorted.find(r => r.kind === kind);
    return row ? [row] : [];
  });
}
