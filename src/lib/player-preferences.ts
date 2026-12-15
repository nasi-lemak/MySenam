export const PREFERENCE_ACTIVITIES = ["court", "social", "learning", "competitive"] as const;
export type PreferenceActivity = typeof PREFERENCE_ACTIVITIES[number];
export interface PlayerPreferences {
  enabled: boolean;
  sports: string[];
  weekdays: number[];
  startMin: number | null;
  minutes: number | null;
  maxCourtPrice: number | null;
  favouriteOnly: boolean;
  activities: PreferenceActivity[];
}
export function defaultPreferences(): PlayerPreferences {
  return { enabled: true, sports: [], weekdays: [], startMin: null, minutes: null, maxCourtPrice: null, favouriteOnly: false, activities: [] };
}
/** Full replacement, strict keys and bounded values; no free-text or personal details. */
export function parsePreferences(raw: unknown): PlayerPreferences | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const p = raw as Record<string, unknown>;
  if (Object.keys(p).length !== 8 || Object.keys(p).some(k => !Object.prototype.hasOwnProperty.call(defaultPreferences(), k))) return null;
  const integer = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
  if (typeof p.enabled !== "boolean" || typeof p.favouriteOnly !== "boolean" ||
      !Array.isArray(p.sports) || p.sports.length > 10 || !p.sports.every(s => typeof s === "string" && /^[a-z0-9_-]{1,40}$/.test(s)) ||
      !Array.isArray(p.weekdays) || p.weekdays.length > 7 || !p.weekdays.every(d => integer(d, 0, 6)) ||
      !(p.startMin === null || (integer(p.startMin, 0, 1439) && Number(p.startMin) % 15 === 0)) ||
      !(p.minutes === null || (integer(p.minutes, 15, 720) && Number(p.minutes) % 15 === 0)) ||
      !(p.maxCourtPrice === null || (typeof p.maxCourtPrice === "number" && Number.isFinite(p.maxCourtPrice) && p.maxCourtPrice >= 0 && p.maxCourtPrice <= 10000 && Math.abs(p.maxCourtPrice * 100 - Math.round(p.maxCourtPrice * 100)) < 1e-6)) ||
      !Array.isArray(p.activities) || p.activities.length > 4 || !p.activities.every(a => PREFERENCE_ACTIVITIES.includes(a))) return null;
  return { enabled: p.enabled, favouriteOnly: p.favouriteOnly, sports: [...new Set(p.sports)] as string[],
    weekdays: [...new Set(p.weekdays)] as number[], startMin: p.startMin as number | null, minutes: p.minutes as number | null,
    maxCourtPrice: p.maxCourtPrice as number | null, activities: [...new Set(p.activities)] as PreferenceActivity[] };
}
export function wantsActivity(p: PlayerPreferences, activity: PreferenceActivity): boolean {
  return p.enabled && (p.activities.length === 0 || p.activities.includes(activity));
}
export function preferredSport(p: PlayerPreferences, offered: readonly string[]): string | undefined {
  return p.enabled ? p.sports.find(s => offered.includes(s)) : undefined;
}
/** Explicit choices override inferred fields; an empty field keeps the established routine. */
export function applyRoutinePreferences<U extends { sport: string; venueId: number; weekdays: number[]; startMin: number; minutes: number }>(places: U[], p: PlayerPreferences, favourites: readonly number[]): U[] {
  if (!p.enabled) return [];
  return places.filter(u => (!p.sports.length || p.sports.includes(u.sport)) && (!p.favouriteOnly || favourites.includes(u.venueId)))
    .map(u => ({ ...u, weekdays: p.weekdays.length ? p.weekdays : u.weekdays, startMin: p.startMin ?? u.startMin, minutes: p.minutes ?? u.minutes }));
}
