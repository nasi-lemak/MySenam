import { withTransaction } from "./db";
import { getCourt, updateCourt } from "./store";
import { setCourtRates } from "./dated-changes";
import { isAmount, money } from "./region";
import type { Court, CourtRateChange } from "./types";

/**
 * Changing several courts at once: the same rates for every court of a sport
 * (docs/features/pricing.md#several-courts-at-once). Nothing here prices or
 * checks a rate of its own: each court goes through `updateCourt`, as a
 * change to one court does, inside one transaction, so either every court
 * takes the change or none does.
 */

/** The highest rate an hour may cost. */
export const MAX_RATE = 1000;

/** The most courts one request changes together. */
export const MAX_COURTS_TOGETHER = 50;

export interface RateChanges {
  offPeakRate?: number;
  peakRate?: number;
  /** null clears it, so members pay the public rate on that court again. */
  memberOffPeakRate?: number | null;
  memberPeakRate?: number | null;
}

/** The four rates a request may change, checked as `PATCH /api/admin/courts/:id` checks them. */
export function readRateChanges(input: Record<string, unknown>): { ok: true; changes: RateChanges } | { ok: false; error: string } {
  const changes: RateChanges = {};
  for (const key of ["offPeakRate", "peakRate"] as const) {
    const rate = input[key];
    if (rate === undefined) continue;
    if (!isAmount(rate, 0, MAX_RATE)) return { ok: false, error: `${key} must be ${money(0)}–${MAX_RATE}. ${money(0)} makes it free.` };
    changes[key] = rate as number;
  }
  // null clears a member rate, putting members back on the public price.
  for (const key of ["memberOffPeakRate", "memberPeakRate"] as const) {
    const rate = input[key];
    if (rate === undefined) continue;
    if (rate === null) {
      changes[key] = null;
      continue;
    }
    if (!isAmount(rate, 0, MAX_RATE)) return { ok: false, error: `${key} must be ${money(0)}–${MAX_RATE}, or blank.` };
    changes[key] = rate as number;
  }
  return { ok: true, changes };
}

/** "Court 1: offPeakRate 20 → 25, peakRate 30 → 35", for the activity log: what changed, as it was and as it is. */
export function changeDetail(court: Court, changes: object): string {
  return `${court.name}: ${Object.entries(changes)
    .map(([k, v]) => `${k} ${String((court as unknown as Record<string, unknown>)[k] ?? "—")} → ${String(v ?? "—")}`)
    .join(", ")}`;
}

class Stopped extends Error {
  constructor(readonly court: Court, readonly reason: string) {
    super(reason);
  }
}

export type RatesTogetherResult =
  | { ok: true; changed: { was: Court; court: Court }[] }
  | { ok: false; error: string; courtId?: number; court?: string };

/**
 * The same rates on each of these courts of one venue, all or none: each
 * court refused as a change to it alone would be refuses the whole request,
 * naming the court (`court`), and nothing is saved.
 */
export async function setRatesTogether(venueId: number, courtIds: number[], changes: RateChanges): Promise<RatesTogetherResult> {
  const ids = [...new Set(courtIds)];
  if (ids.length === 0) return { ok: false, error: "Choose at least one court." };
  if (ids.length > MAX_COURTS_TOGETHER) return { ok: false, error: `Up to ${MAX_COURTS_TOGETHER} courts at once.` };
  if (Object.keys(changes).length === 0) return { ok: false, error: "Nothing to update." };
  const before: Court[] = [];
  for (const id of ids) {
    const court = await getCourt(id);
    if (!court || court.venueId !== venueId) return { ok: false, error: "Court not found.", courtId: id };
    before.push(court);
  }
  try {
    const changed = await withTransaction(async () => {
      const out: { was: Court; court: Court }[] = [];
      for (const was of before) {
        const done = await updateCourt(was.id, changes);
        if (!done.ok) throw new Stopped(was, done.error);
        out.push({ was, court: done.court });
      }
      return out;
    });
    return { ok: true, changed };
  } catch (err) {
    // The court's own refusal, as changing it alone says it, and which court: nothing was saved.
    if (err instanceof Stopped) return { ok: false, error: err.reason, courtId: err.court.id, court: err.court.name };
    throw err;
  }
}

export type DatedRatesTogetherResult =
  | { ok: true; changed: { court: Court; change: CourtRateChange; was: string; now: string }[] }
  | { ok: false; error: string; courtId?: number; court?: string };

/**
 * Rates from a later date for several courts at once, all or none: each set
 * through `setCourtRates` (lib/dated-changes.ts), as one court's is. Rates
 * given for other activities go to each court that offers them; a court that
 * does not keeps none for them.
 */
export async function setDatedRatesTogether(
  courts: Court[],
  input: { from: unknown; offPeakRate: unknown; peakRate: unknown; memberOffPeakRate?: unknown; memberPeakRate?: unknown; activities?: unknown }
): Promise<DatedRatesTogetherResult> {
  if (courts.length === 0) return { ok: false, error: "Choose at least one court." };
  if (courts.length > MAX_COURTS_TOGETHER) return { ok: false, error: `Up to ${MAX_COURTS_TOGETHER} courts at once.` };
  const several = courts.length > 1;
  try {
    const changed = await withTransaction(async () => {
      const out: { court: Court; change: CourtRateChange; was: string; now: string }[] = [];
      for (const court of courts) {
        const offered = new Set(court.activities.map((a) => a.sport));
        const activities =
          several && Array.isArray(input.activities)
            ? (input.activities as { sport?: unknown }[]).filter((a) => typeof a?.sport === "string" && offered.has(a.sport) && a.sport !== court.sport)
            : input.activities;
        const done = await setCourtRates(court, { ...input, activities });
        if (!done.ok) throw new Stopped(court, done.error);
        out.push({ court, change: done.change, was: done.was, now: done.now });
      }
      return out;
    });
    return { ok: true, changed };
  } catch (err) {
    if (err instanceof Stopped) return { ok: false, error: err.reason, courtId: err.court.id, ...(several ? { court: err.court.name } : {}) };
    throw err;
  }
}
