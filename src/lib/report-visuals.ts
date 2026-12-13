/** Shared, dependency-free chart and opportunity calculations. */
export function chartDomain(values: readonly number[]): { min: number; max: number } {
  const finite = values.filter(Number.isFinite);
  const min = Math.min(0, ...finite);
  const max = Math.max(0, ...finite);
  return { min, max: min === max ? max + 1 : max };
}

export function monthIsPartial(month: string, range: { from: string; to: string }): boolean {
  const [year, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(year, m, 0)).toISOString().slice(0, 10);
  return range.from > month + "-01" || range.to < last;
}

export interface OpportunityCell {
  weekday: number;
  hour: number;
  bookedHours: number;
  openHours: number;
}

export interface VenueOpportunity {
  kind: "low" | "high";
  cell: OpportunityCell;
  fraction: number;
  unsoldHours: number;
  evidence?: OpportunityEvidence;
}

export interface OpportunityDate extends OpportunityCell { date: string }
export interface OpportunityEvidence {
  weekday: number;
  hour: number;
  openDates: number;
  lowDates: number;
  highDates: number;
}

/** Counts distinct eligible dates, not courts. A date must have at least one
 * available court-hour at that slot. Daily data is aggregated before transport. */
export function summariseOpportunityDates(dates: readonly OpportunityDate[]): OpportunityEvidence[] {
  const distinct = new Map<string, OpportunityDate>();
  for (const d of dates) {
    if (!Number.isFinite(d.openHours) || !Number.isFinite(d.bookedHours) || d.openHours <= 0 || d.bookedHours < 0 || d.bookedHours > d.openHours) continue;
    const key = `${d.date}:${d.hour}`;
    const old = distinct.get(key);
    distinct.set(key, old ? { ...old, openHours: old.openHours + d.openHours, bookedHours: old.bookedHours + d.bookedHours } : { ...d });
  }
  const groups = new Map<string, OpportunityEvidence>();
  for (const d of distinct.values()) {
    if (d.openHours < 1) continue;
    const key = `${d.weekday}:${d.hour}`;
    const row = groups.get(key) ?? { weekday: d.weekday, hour: d.hour, openDates: 0, lowDates: 0, highDates: 0 };
    row.openDates++;
    const fraction = d.bookedHours / d.openHours;
    if (fraction <= 0.25) row.lowDates++;
    if (fraction >= 0.9) row.highDates++;
    groups.set(key, row);
  }
  return [...groups.values()].sort((a, b) => a.weekday - b.weekday || a.hour - b.hour);
}

/** Only ordinary, same-day hours are prefilled into a promotion draft. */
export function opportunityPromoWindow(day: number, hour: number): { days: number[]; fromTime: string; untilTime: string } | null {
  if (!Number.isInteger(day) || day < 0 || day > 6 || !Number.isInteger(hour) || hour < 0 || hour > 22) return null;
  const clock = (h: number) => `${String(h).padStart(2, "0")}:00`;
  return { days: [(day + 1) % 7], fromTime: clock(hour), untilTime: clock(hour + 1) };
}

/** Aggregate observations only, not a claim of recurrence or a forecast.
 * Require four completed weeks and at least 20 available court-hours per slot.
 * A low slot must also have at least 15 unsold hours. Pick at most one of each
 * kind, with deterministic tie-breaking. No inference for future/partial dates.
 */
export function venueOpportunities(cells: readonly OpportunityCell[], range: { from: string; to: string }, today: string, evidence?: readonly OpportunityEvidence[]): VenueOpportunity[] {
  const from = Date.parse(range.from + "T00:00:00Z");
  const to = Date.parse(range.to + "T00:00:00Z");
  if (!Number.isFinite(from) || !Number.isFinite(to) || range.to >= today || (to - from) / 86400000 + 1 < 28) return [];
  const valid = cells.filter((c) => Number.isFinite(c.bookedHours) && Number.isFinite(c.openHours) && c.openHours >= 20 && c.bookedHours >= 0 && c.bookedHours <= c.openHours && Number.isInteger(c.weekday) && c.weekday >= 0 && c.weekday <= 6 && Number.isInteger(c.hour) && c.hour >= 0);
  const bySlot = new Map(evidence?.map((e) => [`${e.weekday}:${e.hour}`, e]));
  const candidates = valid.map((cell) => ({ cell, fraction: cell.bookedHours / cell.openHours, unsoldHours: cell.openHours - cell.bookedHours, evidence: bySlot.get(`${cell.weekday}:${cell.hour}`) }));
  const repeated = (candidate: typeof candidates[number], kind: "low" | "high") => {
    if (evidence === undefined) return true; // older reports: aggregate observation only
    const e = candidate.evidence;
    return !!e && e.openDates >= 4 && (kind === "low" ? e.lowDates : e.highDates) >= Math.ceil(e.openDates * 0.75);
  };
  const tie = (a: typeof candidates[number], b: typeof candidates[number]) => a.cell.weekday - b.cell.weekday || a.cell.hour - b.cell.hour;
  const low = candidates.filter((c) => c.fraction <= 0.25 && c.unsoldHours >= 15 && repeated(c, "low")).sort((a, b) => b.unsoldHours - a.unsoldHours || a.fraction - b.fraction || tie(a, b))[0];
  const high = candidates.filter((c) => c.fraction >= 0.9 && repeated(c, "high")).sort((a, b) => b.fraction - a.fraction || b.cell.openHours - a.cell.openHours || tie(a, b))[0];
  return [...(low ? [{ ...low, kind: "low" as const }] : []), ...(high ? [{ ...high, kind: "high" as const }] : [])];
}

/** Hypothetical additional booked value, bounded by observed unsold hours. */
export function opportunityScenario(unsold: number, extra: number, price: number): number {
  if (![unsold, extra, price].every(Number.isFinite) || unsold < 0 || extra < 0 || price < 0 || extra > unsold) return 0;
  const cents = extra * price * 100;
  return Number.isFinite(cents) ? Math.round(cents) / 100 : 0;
}


/** Avoid labelling small positive utilisation as empty or a nearly full slot
 * as completely full. Use a bounded display, not invented bar heights. */
export function occupancyPercent(fraction: number, locale: string): string {
  if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1) return "—";
  if (fraction > 0 && fraction < 0.005) return "<1%";
  if (fraction < 1 && fraction >= 0.995) return ">99%";
  return fraction.toLocaleString(locale, { style: "percent", maximumFractionDigits: 0 });
}
