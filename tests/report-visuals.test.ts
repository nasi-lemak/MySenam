import { describe, expect, it } from "vitest";
import { chartDomain, monthIsPartial, venueOpportunities, opportunityScenario, summariseOpportunityDates, opportunityPromoWindow, occupancyPercent } from "../src/lib/report-visuals";

describe("report visualisation accuracy", () => {
  it("retains a zero baseline and supports negative collections", () => {
    expect(chartDomain([100, 200])).toEqual({ min: 0, max: 200 });
    expect(chartDomain([100, -20])).toEqual({ min: -20, max: 100 });
    expect(chartDomain([-20])).toEqual({ min: -20, max: 0 });
    expect(chartDomain([0])).toEqual({ min: 0, max: 1 });
  });
  it("marks partial calendar months, including leap years", () => {
    expect(monthIsPartial("2028-02", { from: "2028-02-01", to: "2028-02-29" })).toBe(false);
    expect(monthIsPartial("2028-02", { from: "2028-02-01", to: "2028-02-28" })).toBe(true);
    expect(monthIsPartial("2028-02", { from: "2028-02-02", to: "2028-03-01" })).toBe(true);
  });
});

describe("venue opportunities", () => {
  const range = { from: "2026-10-01", to: "2026-10-31" };
  const today = "2026-11-01";
  const cells = [
    { weekday: 0, hour: 14, openHours: 80, bookedHours: 16 },
    { weekday: 1, hour: 14, openHours: 5, bookedHours: 0 },
    { weekday: 5, hour: 19, openHours: 40, bookedHours: 38 },
    { weekday: 6, hour: 19, openHours: 40, bookedHours: 45 },
  ];
  it("selects evidence-backed low and high utilisation slots only", () => {
    const result = venueOpportunities(cells, range, today);
    expect(result.map((r) => r.kind)).toEqual(["low", "high"]);
    expect(result[0].unsoldHours).toBe(64);
    expect(result[0].fraction).toBe(0.2);
    expect(result[1].fraction).toBe(0.95);
  });
  it("suppresses incomplete, future, short and sparse periods", () => {
    expect(venueOpportunities(cells, range, "2026-10-31")).toEqual([]);
    expect(venueOpportunities(cells, range, "2026-10-30")).toEqual([]);
    expect(venueOpportunities(cells, { ...range, from: "2026-10-15" }, today)).toEqual([]);
    expect(venueOpportunities([cells[1]], range, today)).toEqual([]);
  });
  it("bounds hypothetical revenue by unsold hours and rejects invalid inputs", () => {
    expect(opportunityScenario(64, 20, 15)).toBe(300);
    expect(opportunityScenario(64, 65, 15)).toBe(0);
    expect(opportunityScenario(64, -1, 15)).toBe(0);
    expect(opportunityScenario(64, 20, -1)).toBe(0);
    expect(opportunityScenario(64, 20, Infinity)).toBe(0);
  });
});


describe("recurring opportunities", () => {
  const range = { from: "2026-10-01", to: "2026-10-31" };
  const cells = [{ weekday: 0, hour: 14, openHours: 80, bookedHours: 16 }];
  it("counts distinct open dates, not court rows", () => {
    const dates = ["2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26"];
    const evidence = summariseOpportunityDates(dates.flatMap((date, i) => [
      { date, weekday: 0, hour: 14, openHours: 10, bookedHours: i === 3 ? 8 : 0 },
      { date, weekday: 0, hour: 14, openHours: 10, bookedHours: i === 3 ? 8 : 0 },
    ]));
    expect(evidence).toEqual([{ weekday: 0, hour: 14, openDates: 4, lowDates: 3, highDates: 0 }]);
    expect(venueOpportunities(cells, range, "2026-11-01", evidence)).toHaveLength(1);
    expect(venueOpportunities(cells, range, "2026-11-01", [{ ...evidence[0], lowDates: 2 }])).toEqual([]);
    expect(venueOpportunities(cells, range, "2026-11-01", [])).toEqual([]);
  });
  it("limits promotion suggestions to validated ordinary hours and maps Monday to 1", () => {
    expect(opportunityPromoWindow(0, 14)).toEqual({ days: [1], fromTime: "14:00", untilTime: "15:00" });
    expect(opportunityPromoWindow(6, 22)?.days).toEqual([0]);
    expect(opportunityPromoWindow(0, 24)).toBeNull();
    expect(opportunityPromoWindow(-1, 14)).toBeNull();
  });
  it("does not return infinite hypothetical revenue", () => {
    expect(opportunityScenario(100, 100, Number.MAX_VALUE)).toBe(0);
  });
});

describe("honest occupancy labels", () => {
  it("distinguishes small positive, nearly full and invalid ratios", () => {
    expect(occupancyPercent(0, "en")).toBe("0%");
    expect(occupancyPercent(0.001, "en")).toBe("<1%");
    expect(occupancyPercent(0.999, "en")).toBe(">99%");
    expect(occupancyPercent(1, "en")).toBe("100%");
    expect(occupancyPercent(1.1, "en")).toBe("—");
  });
});
