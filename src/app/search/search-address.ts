// What a court search is, as its address carries it: written as the choices
// change (SearchClient), read back by the page (page.tsx), so Back from a
// venue, a refresh or a shared link opens the same search. Client-safe.
import { MAX_COURT_HOURS } from "@/lib/types";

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
}

/**
 * The query for a search: what it is for, when and how long always, and the
 * narrower choices only when made. The names are the ones page.tsx reads.
 */
export function searchQuery(c: SearchChoices): string {
  const q = new URLSearchParams({ sport: c.sport, date: c.date, from: String(c.fromHour), to: String(c.toHour), minutes: String(c.minutes) });
  if (c.near) {
    q.set("near", `${c.near.lat.toFixed(5)},${c.near.lng.toFixed(5)}`);
    q.set("km", String(c.near.km));
    if (c.near.where) q.set("where", c.near.where);
  } else if (c.area) q.set("area", c.area);
  if (c.has.length > 0) q.set("has", c.has.join(","));
  if (c.sort !== "soonest") q.set("sort", c.sort);
  return q.toString();
}

/**
 * The choices beyond sport, date, hours and place, read from an address:
 * anything not understood is left out, and the form starts as it would.
 * Facility filters are checked against the activity by the form itself.
 */
export function readSearchExtras(q: Record<string, string | undefined>): { minutes?: number; area?: string; has?: string[]; sort?: Sort } {
  const minutes = Number(q.minutes);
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
  };
}
