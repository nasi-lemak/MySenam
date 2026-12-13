/** Reporting by configured primary activity and actual capacity model.
 * No assumptions about a sport's usual booking model (custom activities are
 * supported). Floor spaces count once; parent offers are not extra capacity.
 */
export interface ActivityUse {
  sport: string;
  model: "floor" | "shared";
  resources: number;
  usedHours: number;
  availableHours: number;
}
interface ResourceUse {
  id: number;
  sport: string;
  capacity: number;
  soldHours: number;
  inUseHours: number;
  sellableHours: number;
}
export function resourceActivityUse(resources: readonly ResourceUse[], floor: ReadonlySet<number>): ActivityUse[] {
  const groups = new Map<string, ActivityUse>();
  for (const r of resources) {
    if (r.capacity <= 1 && !floor.has(r.id)) continue;
    const model = r.capacity > 1 ? "shared" : "floor";
    const key = JSON.stringify([r.sport, model]);
    const row = groups.get(key) ?? { sport: r.sport, model, resources: 0, usedHours: 0, availableHours: 0 };
    row.resources++;
    row.usedHours += model === "shared" ? r.soldHours : r.inUseHours;
    row.availableHours += r.sellableHours;
    groups.set(key, row);
  }
  return [...groups.values()].sort((a, b) => a.model.localeCompare(b.model) || a.sport.localeCompare(b.sport));
}

export interface HourlyFloorUse {
  hour: number;
  bookedHours: number;
  openHours: number;
}
/** Weighted occupancy by time of day, not a mean of weekday percentages.
 * Hours after 24 retain the operating-day meaning of the existing heatmap.
 */
export function hourlyFloorUse(cells: readonly HourlyFloorUse[]): HourlyFloorUse[] {
  const groups = new Map<number, HourlyFloorUse>();
  for (const c of cells) {
    const row = groups.get(c.hour) ?? { hour: c.hour, bookedHours: 0, openHours: 0 };
    row.bookedHours += c.bookedHours;
    row.openHours += c.openHours;
    groups.set(c.hour, row);
  }
  return [...groups.values()].sort((a, b) => a.hour - b.hour);
}

export interface ProgrammeActivity {
  sport: string;
  scheduledClasses: number;
  cancelledClasses: number;
  offeredPlaces: number;
  enrolledPlaces: number;
  coachedBookings: number;
  coachedBookingHours: number;
}

/** Out-of-range or undefined ratios are not drawn as misleading meters. */
export function capacityFraction(used: number, offered: number): number | null {
  return Number.isFinite(used) && Number.isFinite(offered) && offered > 0 && used >= 0 && used <= offered ? used / offered : null;
}
