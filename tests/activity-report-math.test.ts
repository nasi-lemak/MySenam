import { describe, expect, it } from "vitest";
import { capacityFraction, resourceActivityUse } from "../src/lib/activity-report-math";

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
  it("distinguishes real zero from missing or invalid ratios", () => {
    expect(capacityFraction(0, 10)).toBe(0);
    expect(capacityFraction(0, 0)).toBeNull();
    expect(capacityFraction(11, 10)).toBeNull();
    expect(capacityFraction(-1, 10)).toBeNull();
  });
});
