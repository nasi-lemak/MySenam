// What a court search is, as its address carries it: written as the choices
// change (SearchClient), read back by the page (page.tsx), so Back from a
// venue, a refresh or a shared link opens the same search. Client-safe.
import { CLOSE_HOUR, MAX_COURT_HOURS, OPEN_HOUR } from "@/lib/types";

/** Lengths to search for, in minutes; each court's own rules decide whether it takes one. */
export const DURATIONS = [30, 45, 60, 75, 90, 120, 150, 180, ...Array.from({ length: MAX_COURT_HOURS - 3 }, (_, i) => (i + 4) * 60)];

/** How far around a place a search can reach, as the place picker offers it (components/NearPicker.tsx). */
export const NEAR_STEPS = [5, 10, 25, 50];

/** The next distance out from `km`, or null at the furthest. */
export function widerKm(km: number): number | null {
  return NEAR_STEPS.find((k) => k > km) ?? null;
}

export const SORTS = ["soonest", "nearest", "cheapest"] as const;
type Sort = (typeof SORTS)[number];

/** The most people a search asks room for: as many as one booking may name (lib/participant-bookings.ts MAX_NAMED). */
export const MOST_PEOPLE = 12;

/**
 * How the results are wanted, where the activity lets people in with no set
 * time somewhere: the places to walk in on the day, or times to book.
 */
export const WAYS = ["walkIn", "times"] as const;
export type Way = (typeof WAYS)[number];

/** Every choice the search form holds, as its address writes it. */
export interface SearchChoices {
  sport: string;
  date: string;
  fromHour: number;
  toHour: number;
  minutes: number;
  area: string;
  near: { lat: number; lng: number; km: number; where: string | null } | null;
  has: string[];
  sort: Sort;
  /** How many people (1: not asked). */
  people: number;
  /** Walk in or book a time, where chosen; null: as the activity usually is. */
  way: Way | null;
  /** Booking to host a game (`host=1`, B127): carried on to the venue's page. */
  host?: boolean;
}

/**
 * The query for a search: what it is for, when and how long always, and the
 * narrower choices only when made. The names are the ones page.tsx reads. No activity chosen yet: no `sport`.
 */
export function searchQuery(c: SearchChoices): string {
  const q = new URLSearchParams({ sport: c.sport, date: c.date, from: String(c.fromHour), to: String(c.toHour), minutes: String(c.minutes) });
  if (!c.sport) q.delete("sport");
  if (c.near) {
    q.set("near", `${c.near.lat.toFixed(5)},${c.near.lng.toFixed(5)}`);
    q.set("km", String(c.near.km));
    if (c.near.where) q.set("where", c.near.where);
  } else if (c.area) q.set("area", c.area);
  if (c.has.length > 0) q.set("has", c.has.join(","));
  if (c.sort !== "soonest") q.set("sort", c.sort);
  if (c.people > 1) q.set("people", String(c.people));
  if (c.way) q.set("way", c.way);
  if (c.host) q.set("host", "1");
  return q.toString();
}

/**
 * The choices beyond sport, date, hours and place, read from an address:
 * anything not understood is left out, and the form starts as it would.
 * Facility filters are checked against the activity by the form itself.
 */
export function readSearchExtras(q: Record<string, string | undefined>): { minutes?: number; area?: string; has?: string[]; sort?: Sort; people?: number; way?: Way; host?: true } {
  const minutes = Number(q.minutes);
  const people = Number(q.people);
  const area = q.area?.trim().slice(0, 80);
  const has = (q.has ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter((x) => /^[a-z_]{1,30}$/.test(x))
    .slice(0, 20);
  return {
    ...(DURATIONS.includes(minutes) ? { minutes } : {}),
    ...(area ? { area } : {}),
    ...(has.length > 0 ? { has } : {}),
    ...((SORTS as readonly string[]).includes(q.sort ?? "") ? { sort: q.sort as Sort } : {}),
    ...(Number.isInteger(people) && people > 1 && people <= MOST_PEOPLE ? { people } : {}),
    ...((WAYS as readonly string[]).includes(q.way ?? "") ? { way: q.way as Way } : {}),
    ...(q.host === "1" ? { host: true as const } : {}),
  };
}

/** A link for friends to reopen the search under their own account and see current availability. */
export function groupSearchPath(choices: SearchChoices): string {
  const { sport, date, fromHour, toHour, minutes, area, has, sort, people, way } = choices;
  return `/search?${searchQuery({ sport, date, fromHour, toHour, minutes, area, near: null, has, sort: sort === "nearest" ? "soonest" : sort, people, way })}`;
}

/** Recheck court availability near the slot a guest lost. The cancelled booking is untouched. */
export function replacementSearchPath(booking: { sport: string; date: string; startHour: number; endHour: number; players?: number | null }, area: string): string {
  const duration = Math.round((booking.endHour - booking.startHour) * 60);
  const minutes = DURATIONS.reduce((best, next) => Math.abs(next - duration) < Math.abs(best - duration) ? next : best, 60);
  return groupSearchPath({
    sport: booking.sport, date: booking.date,
    fromHour: Math.max(OPEN_HOUR, Math.min(CLOSE_HOUR - 2, Math.floor(booking.startHour) - 1)),
    toHour: Math.min(CLOSE_HOUR - 1, Math.ceil(booking.endHour) + 1),
    minutes, area, near: null, has: [], sort: "soonest", people: Math.min(MOST_PEOPLE, booking.players ?? 1), way: "times",
  });
}
