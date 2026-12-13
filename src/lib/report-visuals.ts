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
}

/** Aggregate observations only, not a claim of recurrence or a forecast.
 * Require four completed weeks and at least 20 available court-hours per slot.
 * A low slot must also have at least 15 unsold hours. Pick at most one of each
 * kind, with deterministic tie-breaking. No inference for future/partial dates.
 */
export function venueOpportunities(cells: readonly OpportunityCell[], range: { from: string; to: string }, today: string): VenueOpportunity[] {
  const from = Date.parse(range.from + "T00:00:00Z");
  const to = Date.parse(range.to + "T00:00:00Z");
  if (!Number.isFinite(from) || !Number.isFinite(to) || range.to >= today || (to - from) / 86400000 + 1 < 28) return [];
  const valid = cells.filter((c) => Number.isFinite(c.bookedHours) && Number.isFinite(c.openHours) && c.openHours >= 20 && c.bookedHours >= 0 && c.bookedHours <= c.openHours && Number.isInteger(c.weekday) && c.weekday >= 0 && c.weekday <= 6 && Number.isInteger(c.hour) && c.hour >= 0);
  const candidates = valid.map((cell) => ({ cell, fraction: cell.bookedHours / cell.openHours, unsoldHours: cell.openHours - cell.bookedHours }));
  const tie = (a: typeof candidates[number], b: typeof candidates[number]) => a.cell.weekday - b.cell.weekday || a.cell.hour - b.cell.hour;
  const low = candidates.filter((c) => c.fraction <= 0.25 && c.unsoldHours >= 15).sort((a, b) => b.unsoldHours - a.unsoldHours || a.fraction - b.fraction || tie(a, b))[0];
  const high = candidates.filter((c) => c.fraction >= 0.9).sort((a, b) => b.fraction - a.fraction || b.cell.openHours - a.cell.openHours || tie(a, b))[0];
  return [...(low ? [{ ...low, kind: "low" as const }] : []), ...(high ? [{ ...high, kind: "high" as const }] : [])];
}

/** Hypothetical additional booked value, bounded by observed unsold hours. */
export function opportunityScenario(unsold: number, extra: number, price: number): number {
  if (![unsold, extra, price].every(Number.isFinite) || unsold < 0 || extra < 0 || price < 0 || extra > unsold) return 0;
  return Math.round(extra * price * 100) / 100;
}
