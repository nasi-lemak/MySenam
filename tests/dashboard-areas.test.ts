import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DASHBOARD_AREAS, DASHBOARD_TABS, areaOf, areaTabs } from "../src/lib/guide/shell";

/**
 * The staff dashboard in five areas (OPS-3; the product redesign audit of 10 December 2026, section 4;
 * docs/features/venue-operations.md#the-staff-dashboard-its-place-keeping-up-its-fields): every tab in exactly one
 * area, so every `?tab=` address still has a place in the navigation; Today first, holding the day list where both
 * roles land; the front desk shown the areas it works in, and the guide.
 */

const ROOT = path.join(__dirname, "..");

describe("the dashboard's areas", () => {
  it("hold every tab exactly once, in the five areas the audit chose, Today first", () => {
    const held = DASHBOARD_AREAS.flatMap((a) => [...a.tabs]);
    expect([...held].sort()).toEqual([...DASHBOARD_TABS].sort());
    expect(new Set(held).size).toBe(held.length);
    expect(DASHBOARD_AREAS.map((a) => a.id)).toEqual(["today", "customers", "programmes", "money", "setup"]);
    expect(areaOf("bookings")).toBe("today");
    expect(DASHBOARD_AREAS[0].tabs[0]).toBe("bookings");
  });

  it("show the front desk Today, Customers & sales and Programmes whole, of Setup the guide alone, and not Money & reports", () => {
    expect(DASHBOARD_AREAS.filter((a) => a.desk).map((a) => a.id)).toEqual(["today", "customers", "programmes"]);
    expect(areaTabs("setup", "desk")).toEqual(["guide"]);
    expect(areaTabs("setup", "manager")).toEqual(["courts", "venues", "guide"]);
    expect(areaTabs("money", "desk")).toEqual(["reports"]);
    expect(DASHBOARD_AREAS.find((a) => a.id === "money")?.desk).toBe(false);
  });

  it("keep the dashboard's own list of addresses as it was, the day list the landing tab", () => {
    const page = fs.readFileSync(path.join(ROOT, "src/app/admin/page.tsx"), "utf8");
    expect(page).toMatch(/useTabInAddress<Tab>\(TABS, "bookings"\)/);
    expect(page).toContain("DASHBOARD_AREAS");
  });
});
