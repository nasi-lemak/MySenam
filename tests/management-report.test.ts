import { describe, expect, it } from "vitest";
import { businessManagementRows, MANAGEMENT_HEADER, managementRows, managementSummary } from "../src/lib/management-report";
import type { VenueReport } from "../src/lib/reports";
import type { BusinessReport } from "../src/lib/business-reports";
import type { CustomerReport } from "../src/lib/customer-report";

const report = {
  venueId: 1, venueName: "Court One", from: "2026-10-05", to: "2026-10-31",
  revenue: { expected: 100, collected: 120, outstanding: 10 },
  bookings: { confirmed: 4, cancelled: 1, noShows: 0 },
  utilisation: { courts: { soldHours: 3, sellableHours: 12, percent: 0.25 }, shared: { soldHours: 0, sellableHours: 0, percent: 0 }, revenuePerHour: 8.333333 },
  counterSales: { total: 4, sales: 1 }, testTakings: { collected: 7, bookings: 1 },
  byMonth: [{ month: "2026-10", expected: 100, collected: 120, hours: 3 }],
  bySource: [{ channel: "unrecorded", bookings: 4, expected: 100, collected: 120 }],
  byTag: [], byWeekdayHour: [],
} as unknown as VenueReport;
const context = { scope: "venue" as const, id: 1, name: report.venueName, from: report.from, to: report.to, currency: "MYR", generated: "2026-12-13T00:00:00.000Z" };

describe("management report exports", () => {
  it("uses independent booking revenue values and marks unavailable ratios", () => {
    const byKey = Object.fromEntries(managementSummary(report).map((m) => [m.key, m.value]));
    expect(byKey).toMatchObject({ booked: 100, collected: 120, outstanding: 10, floorRate: 0.25, sharedRate: null, testTakings: 7 });
  });
  it("keeps rows rectangular and never exports individual customer details", () => {
    const customer = {
      customers: 4, newCustomers: 2, returning: 2, repeatCustomers: 1,
      top: [{ name: "PRIVATE CUSTOMER", phone: "PRIVATE NUMBER" }],
      lapsed: [{ name: "LAPSED NAME", phone: "LAPSED NUMBER" }],
      retention: { previous: { from: "2026-09-01", to: "2026-09-27" }, current: { from: report.from, to: report.to }, previousCustomers: 4, currentCustomers: 4, retained: 2, cohorts: [] },
    } as unknown as CustomerReport;
    const rows = managementRows(report, context, customer);
    expect(rows.every((r) => r.length === MANAGEMENT_HEADER.length)).toBe(true);
    expect(rows.find((r) => r[7] === "month")?.[12]).toContain("Partial");
    expect(rows.find((r) => r[7] === "retention" && r[9] === "rate")?.[10]).toBeNull();
    expect(JSON.stringify(rows)).not.toMatch(/PRIVATE|LAPSED/);
  });
  it("identifies branch and total scopes separately", () => {
    const business = { business: { id: 11, name: "Group" }, from: report.from, to: report.to, currency: "MYR", branches: [{ report, previous: null }], total: { ...report, venueId: undefined } } as unknown as BusinessReport;
    // The actual BranchesTotal contains no venueId.
    delete (business.total as unknown as { venueId?: number }).venueId;
    const rows = businessManagementRows(business, context.generated);
    expect(rows.filter((r) => r[7] === "summary" && r[9] === "booked").map((r) => r.slice(0, 3))).toEqual([["venue", 1, "Court One"], ["business_total", 11, "Group"]]);
    expect(rows.some((r) => r[7] === "customer")).toBe(false);
  });
});
