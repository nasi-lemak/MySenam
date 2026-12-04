/**
 * Where a list page (classes, games) starts, from its address: `?sport=&date=&level=&near=lat,lng&km=&where=`, the
 * way the front page (ADR 0096), court search and shared links hand a choice over. Anything not understood is left
 * out. Client-safe.
 */
import type { NearChoice } from "@/components/NearPicker";
import type { Level } from "@/lib/rating-math";
import { addDays, isValidDateString, todayISO } from "@/lib/time";

const LEVELS: readonly Level[] = ["beginner", "intermediate", "advanced", "competitive"];
const RADII = [5, 10, 25, 50];

export interface ListStart {
  sport?: string;
  date?: string;
  level?: Level;
  near?: NearChoice;
}

/** `days`: how many days ahead the page lists, today included. */
export function readListStart(q: URLSearchParams, days: number): ListStart {
  const out: ListStart = {};
  const sport = q.get("sport");
  if (sport && /^[a-z0-9_-]{1,40}$/.test(sport)) out.sport = sport;
  const first = todayISO();
  const date = q.get("date");
  if (date && isValidDateString(date) && date >= first && date <= addDays(first, days - 1)) out.date = date;
  const level = q.get("level");
  if (level && (LEVELS as readonly string[]).includes(level)) out.level = level as Level;
  const near = /^(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/.exec(q.get("near") ?? "");
  if (near) {
    const lat = Number(near[1]);
    const lng = Number(near[2]);
    const km = Number(q.get("km"));
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180)
      out.near = { lat, lng, km: RADII.includes(km) ? km : 10, where: q.get("where")?.trim().slice(0, 80) || null };
  }
  return out;
}
