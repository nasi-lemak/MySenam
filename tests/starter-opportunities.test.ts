import { describe, expect, it } from "vitest";
import { defaultPreferences } from "@/lib/player-preferences";
import { matchesStarterQuote, matchesStarterTime, selectStarterRows, starterDates, starterSports, type StarterOpportunity } from "@/lib/starter-opportunities";

describe("starter opportunities", () => {
  it("uses explicit sport without history and never infers a sport from elsewhere", () => {
    expect(starterSports({ ...defaultPreferences(), sports: ["tennis", "badminton", "squash"] }, ["futsal"])).toEqual(["tennis", "badminton"]);
    expect(starterSports(defaultPreferences(), ["futsal"])).toEqual(["futsal"]);
    expect(starterSports(defaultPreferences(), [])).toEqual([]);
    expect(starterSports({ ...defaultPreferences(), enabled: false, sports: ["tennis"] }, [])).toEqual([]);
  });
  it("bounds the date probes and respects chosen weekdays", () => {
    expect(starterDates("2026-12-15", [])).toEqual(["2026-12-15", "2026-12-16", "2026-12-17"]);
    expect(starterDates("2026-12-15", [6])).toEqual(["2026-12-19", "2026-12-26"]);
  });
  it("respects the preferred time and duration, without inferring a start", () => {
    const p = { ...defaultPreferences(), weekdays: [6], startMin: 1200, minutes: 90 };
    expect(matchesStarterTime(p, "2026-12-19", 1140, 1230)).toBe(true);
    expect(matchesStarterTime(p, "2026-12-19", 1140, 1200)).toBe(false);
    expect(matchesStarterTime(p, "2026-12-18", 1200, 1290)).toBe(false);
    expect(matchesStarterTime(defaultPreferences(), "2026-12-19", 400, 460)).toBe(true);
  });
  it("honours a zero budget and inclusive court cap", () => {
    expect(matchesStarterQuote({ ...defaultPreferences(), maxCourtPrice: 0 }, 0)).toBe(true);
    expect(matchesStarterQuote({ ...defaultPreferences(), maxCourtPrice: 0 }, 0.01)).toBe(false);
    expect(matchesStarterQuote({ ...defaultPreferences(), maxCourtPrice: 50 }, 50)).toBe(true);
    expect(matchesStarterQuote(defaultPreferences(), NaN)).toBe(false);
  });
  it("prefers saved venues, and returns at most one of each kind", () => {
    const row: StarterOpportunity = { kind: "court", sport: "tennis", venue: "A", area: "Ipoh", date: "2026-12-19", startMin: 1200, endMin: 1260, price: 20, favourite: false, href: "/venue/1" };
    const fav = { ...row, venue: "B", favourite: true, href: "/venue/2", price: 25 };
    const game = { ...row, kind: "game" as const, href: "/games?game=1" };
    expect(selectStarterRows([row, fav, game])).toEqual([fav, game]);
  });
});
