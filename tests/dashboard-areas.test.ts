import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DASHBOARD_AREAS, DASHBOARD_TABS, areaOf, areaTabs } from "../src/lib/guide/shell";
import { staffTranslator } from "../src/lib/staff-i18n";

/**
 * The staff dashboard in five areas (OPS-3; the product redesign audit of 10 December 2026, section 4;
 * docs/features/venue-operations.md#the-staff-dashboard-its-place-keeping-up-its-fields): every tab in exactly one
 * area, so every `?tab=` address still has a place in the navigation; Today first, holding the day list where both
 * roles land; the front desk shown the areas it works in: every one but Money & reports.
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

  it("show the front desk Today, Customers & sales, Programmes and Setup whole, and not Money & reports", () => {
    expect(DASHBOARD_AREAS.filter((a) => a.desk).map((a) => a.id)).toEqual(["today", "customers", "programmes", "setup"]);
    // Courts & rates and Venue details hold the desk's own work (door codes, inductions, the sign-offs it is delegated,
    // guardians and participants, residents' guests, messages), which has no other place: left out of its navigation,
    // the desk could not reach it.
    expect(areaTabs("setup", "desk")).toEqual(["courts", "venues", "guide"]);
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

describe("the dashboard's counts", () => {
  it("say one player, not one players, on leagues and ladders (OPS-19)", () => {
    const t = staffTranslator("en", "MySenam");
    expect(t.plural("lg.playerCount", 1)).toBe("1 player");
    expect(t.plural("lg.playerCount", 4)).toBe("4 players");
    expect(t.plural("lds.playersCount", 1)).toBe("1 player");
    expect(staffTranslator("ms", "MySenam").plural("lds.playersCount", 1)).toBe("1 pemain");
    for (const file of ["src/components/admin/LeaguesTab.tsx", "src/components/admin/LaddersPanel.tsx"]) {
      expect(fs.readFileSync(path.join(ROOT, file), "utf8")).not.toMatch(/t\("(lg\.playerCount|lds\.playersCount)"/);
    }
  });
});
