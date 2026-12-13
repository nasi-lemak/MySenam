import { describe, expect, it } from "vitest";
import { capacityFraction, hourlyFloorUse, resourceActivityUse } from "../src/lib/activity-report-math";

describe("activity-aware reporting", () => {
  it("counts linked floor spaces once and separates shared and exclusive units", () => {
    const use = resourceActivityUse([
      { id: 1, sport: "badminton", capacity: 1, soldHours: 1, inUseHours: 4, sellableHours: 10 },
      { id: 2, sport: "badminton", capacity: 1, soldHours: 2, inUseHours: 3, sellableHours: 10 },
      { id: 3, sport: "futsal", capacity: 1, soldHours: 3, inUseHours: 4, sellableHours: 10 },
      { id: 4, sport: "badminton", capacity: 10, soldHours: 20, inUseHours: 20, sellableHours: 100 },
    ], new Set([1, 2]));
    expect(use).toEqual([
      { sport: "badminton", model: "floor", resources: 2, usedHours: 7, availableHours: 20 },
      { sport: "badminton", model: "shared", resources: 1, usedHours: 20, availableHours: 100 },
    ]);
  });
  it("weights time-of-day utilisation by available hours and preserves overnight hours", () => {
    const rows = hourlyFloorUse([
      { hour: 8, bookedHours: 1, openHours: 2 },
      { hour: 8, bookedHours: 3, openHours: 10 },
      { hour: 25, bookedHours: 1, openHours: 1 },
    ]);
    expect(rows).toEqual([{ hour: 8, bookedHours: 4, openHours: 12 }, { hour: 25, bookedHours: 1, openHours: 1 }]);
    expect(capacityFraction(rows[0].bookedHours, rows[0].openHours)).toBe(1 / 3);
  });
  it("distinguishes real zero from missing or invalid ratios", () => {
    expect(capacityFraction(0, 10)).toBe(0);
    expect(capacityFraction(0, 0)).toBeNull();
    expect(capacityFraction(11, 10)).toBeNull();
    expect(capacityFraction(-1, 10)).toBeNull();
  });
});
