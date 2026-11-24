import { getDb } from "./db";
import { LATEST_MINUTE } from "./interval";
import type { CourtPeak, LightsFee } from "./types";

/**
 * A court's own peak hours and its lights fee (docs/features/pricing.md#a-courts-own-peak-hours and #lights; the
 * team's decisions of 23 November 2026, delegated by the owner; migration 0382). Set by a manager in *Courts & rates*.
 *
 * - **Own peak hours.** The weekday's window and the weekend's, each a from and an until in minutes of the business
 *   day (midnight to 4 AM the next morning), set together or left empty to keep the venue's (and any sport's own window
 *   over it: lib/time.ts `forCourt`). The weekend's days and the holidays stay the venue's. The same from and until is
 *   no peak at all, as at venue level.
 * - **Lights.** So much an hour for the part of a booking at or after a time of day (RM10 an hour from 19:00): priced
 *   by lib/pricing.ts `priceBooking` to the minute, for the booking whatever the number of players, as a line of its own.
 *   Not a member's price, a last-minute price, a concession or a code: those are the court rate's.
 *
 * Bookings already made keep the price they were sold at.
 */

type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

const isMinute = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= LATEST_MINUTE;

function readWindow(raw: unknown, what: string): { ok: true; value: { from: number; until: number } | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  const w = raw as { from?: unknown; until?: unknown };
  if (!isMinute(w.from) || !isMinute(w.until)) return { ok: false, error: `${what} peak hours are whole minutes of the day, from midnight to 4 AM the next morning.` };
  if (w.from > w.until) return { ok: false, error: `${what} peak hours end after they start.` };
  return { ok: true, value: { from: w.from, until: w.until } };
}

/** `{ weekday, weekend }`, each `{ from, until }` in minutes or null (the venue's); or null for both the venue's. */
export function readOwnPeak(raw: unknown): { ok: true; value: CourtPeak | null } | { ok: false; error: string } {
  if (raw === null) return { ok: true, value: null };
  if (typeof raw !== "object") return { ok: false, error: "Give the weekday and weekend peak hours, or leave them to the venue's." };
  const r = raw as { weekday?: unknown; weekend?: unknown };
  const weekday = readWindow(r.weekday, "Weekday");
  if (!weekday.ok) return weekday;
  const weekend = readWindow(r.weekend, "Weekend");
  if (!weekend.ok) return weekend;
  return { ok: true, value: weekday.value || weekend.value ? { weekday: weekday.value, weekend: weekend.value } : null };
}

/** `{ perHour, fromMin }`, or null for no lights fee. */
export function readLights(raw: unknown): { ok: true; value: LightsFee | null } | { ok: false; error: string } {
  if (raw === null) return { ok: true, value: null };
  const r = (raw ?? {}) as { perHour?: unknown; fromMin?: unknown };
  const perHour = typeof r.perHour === "number" ? r.perHour : NaN;
  if (!Number.isFinite(perHour) || perHour <= 0 || perHour > 1000 || Math.round(perHour * 100) !== perHour * 100)
    return { ok: false, error: "A lights fee is more than nothing and at most 1000 an hour." };
  if (!isMinute(r.fromMin)) return { ok: false, error: "Say from what time of day the lights fee applies." };
  return { ok: true, value: { perHour, fromMin: r.fromMin } };
}

/** Set (or clear) a court's own peak hours. */
export async function setCourtOwnPeak(courtId: number, raw: unknown): Promise<Result<{ ownPeak: CourtPeak | null }>> {
  const read = readOwnPeak(raw);
  if (!read.ok) return read;
  const p = read.value;
  await getDb()
    .prepare(
      `UPDATE courts SET peak_weekday_from_min = ?, peak_weekday_until_min = ?, peak_weekend_from_min = ?, peak_weekend_until_min = ? WHERE id = ?`
    )
    .run(p?.weekday?.from ?? null, p?.weekday?.until ?? null, p?.weekend?.from ?? null, p?.weekend?.until ?? null, courtId);
  return { ok: true, ownPeak: p };
}

/** Set (or clear) a court's lights fee. */
export async function setCourtLights(courtId: number, raw: unknown): Promise<Result<{ lights: LightsFee | null }>> {
  const read = readLights(raw);
  if (!read.ok) return read;
  await getDb().prepare("UPDATE courts SET lights_fee = ?, lights_from_min = ? WHERE id = ?").run(read.value?.perHour ?? null, read.value?.fromMin ?? null, courtId);
  return { ok: true, lights: read.value };
}
