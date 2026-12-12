/**
 * The front page's recent searches (docs/features/discovery.md#recent-searches): the last few searches made from its
 * panel, kept in this browser only (`localStorage`), never sent anywhere and never in the account. Each is what was
 * asked, not when for: the way in, the activity, the time of day, the length, the level and the place, so running one
 * again searches from today. A place typed keeps its name and the point it was found at; the phone's own position is
 * never kept, only that it was "near you", and is asked of the phone again when the search is run again. Bounded
 * (`RECENT_MAX`), the newest first, each search once; one taken off, or all of them, is forgotten at once. A browser
 * that will not keep anything (a private window, blocked site data) simply shows none. Client-safe.
 */
import { DAY_PARTS, type DayPart } from "@/lib/day-parts";
import { HOME_LENGTHS, HOME_LEVELS, HOME_MODES, type HomeChoice, type HomeLevel, type HomeMode } from "@/lib/home-modes";

export const RECENT_KEY = "mysenam.recent";
export const RECENT_MAX = 5;

const RADII = [5, 10, 25, 50];

export type RecentPlace = { where: string; lat: number; lng: number; km: number } | { here: true; km: number };

export interface RecentSearch {
  mode: HomeMode;
  /** "" for all activities. */
  sport: string;
  time: DayPart;
  minutes: number | null;
  level: HomeLevel | "";
  place: RecentPlace | null;
}

/** What a search from the panel is kept as: its choices without the day, and without the phone's position. */
export function recentFrom(c: HomeChoice): RecentSearch {
  return {
    mode: c.mode,
    sport: c.sport,
    time: c.time,
    minutes: c.minutes,
    level: c.level,
    place: c.near ? (c.near.where ? { where: c.near.where, lat: c.near.lat, lng: c.near.lng, km: c.near.km } : { here: true, km: c.near.km }) : null,
  };
}

/** One search's identity: two the same are kept once. */
export function recentKey(r: RecentSearch): string {
  const place = r.place ? ("here" in r.place ? `here:${r.place.km}` : `${r.place.where.toLowerCase()}:${r.place.km}`) : "";
  return [r.mode, r.sport, r.time, r.minutes ?? "", r.level, place].join("|");
}

function store(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** A kept search as it reads back, or null for anything not one (an older shape, a hand-edited value). */
function readOne(v: unknown): RecentSearch | null {
  if (!v || typeof v !== "object") return null;
  const r = v as Record<string, unknown>;
  if (!(HOME_MODES as readonly unknown[]).includes(r.mode)) return null;
  if (typeof r.sport !== "string" || (r.sport !== "" && !/^[a-z0-9_-]{1,40}$/.test(r.sport))) return null;
  if (typeof r.time !== "string" || !Object.keys(DAY_PARTS).includes(r.time)) return null;
  if (r.minutes !== null && !(HOME_LENGTHS as readonly unknown[]).includes(r.minutes)) return null;
  if (r.level !== "" && !(HOME_LEVELS as readonly unknown[]).includes(r.level)) return null;
  let place: RecentPlace | null = null;
  if (r.place !== null) {
    const p = r.place as Record<string, unknown> | undefined;
    if (!p || typeof p !== "object" || !RADII.includes(Number(p.km))) return null;
    if (p.here === true) place = { here: true, km: Number(p.km) };
    else if (typeof p.where === "string" && p.where.trim() && Number.isFinite(p.lat) && Number.isFinite(p.lng))
      place = { where: p.where.slice(0, 80), lat: Number(p.lat), lng: Number(p.lng), km: Number(p.km) };
    else return null;
  }
  return { mode: r.mode as HomeMode, sport: r.sport, time: r.time as DayPart, minutes: r.minutes as number | null, level: r.level as HomeLevel | "", place };
}

/** This browser's recent searches, the newest first. */
export function readRecent(): RecentSearch[] {
  try {
    const raw = store()?.getItem(RECENT_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    const seen = new Set<string>();
    const out: RecentSearch[] = [];
    for (const v of list) {
      const r = readOne(v);
      if (!r || seen.has(recentKey(r))) continue;
      seen.add(recentKey(r));
      out.push(r);
      if (out.length === RECENT_MAX) break;
    }
    return out;
  } catch {
    return [];
  }
}

function write(list: RecentSearch[]): RecentSearch[] {
  try {
    const s = store();
    if (list.length === 0) s?.removeItem(RECENT_KEY);
    else s?.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    // Storage refused or full: nothing is remembered, and the page carries on.
  }
  return list;
}

/** A search just made, kept first; the same search made before moves up rather than being kept twice. */
export function addRecent(c: HomeChoice): RecentSearch[] {
  const r = recentFrom(c);
  const key = recentKey(r);
  return write([r, ...readRecent().filter((x) => recentKey(x) !== key)].slice(0, RECENT_MAX));
}

/** One taken off. */
export function removeRecent(key: string): RecentSearch[] {
  return write(readRecent().filter((x) => recentKey(x) !== key));
}

/** All of them forgotten. */
export function clearRecent(): RecentSearch[] {
  return write([]);
}
