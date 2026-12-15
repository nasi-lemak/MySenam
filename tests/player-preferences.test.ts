import { describe, expect, it } from "vitest";
import { applyRoutinePreferences, defaultPreferences, parsePreferences, preferredSport, wantsActivity } from "@/lib/player-preferences";
describe("explicit sporting preferences", () => {
  it("accepts defaults and rejects invalid or unknown fields", () => {
    expect(parsePreferences(defaultPreferences())).toEqual(defaultPreferences());
    expect(parsePreferences({ ...defaultPreferences(), startMin: 1440 })).toBeNull();
    expect(parsePreferences({ ...defaultPreferences(), sports: ["badminton?"] })).toBeNull();
    expect(parsePreferences({ ...defaultPreferences(), extra: true })).toBeNull();
  });
  it("rejects non-finite prices, invalid duration and too many selections", () => {
    expect(parsePreferences({ ...defaultPreferences(), maxCourtPrice: Infinity })).toBeNull();
    expect(parsePreferences({ ...defaultPreferences(), maxCourtPrice: 10.001 })).toBeNull();
    expect(parsePreferences({ ...defaultPreferences(), minutes: 61 })).toBeNull();
    expect(parsePreferences({ ...defaultPreferences(), weekdays: [7] })).toBeNull();
    expect(parsePreferences({ ...defaultPreferences(), sports: Array.from({ length: 11 }, (_, i) => "sport" + i) })).toBeNull();
  });
  it("honours opt out without deleting saved choices", () => {
    const p = { ...defaultPreferences(), enabled: false, sports: ["badminton"] };
    expect(preferredSport(p, ["badminton"])).toBeUndefined();
    expect(wantsActivity(p, "court")).toBe(false);
    expect(applyRoutinePreferences([], p, [])).toEqual([]);
  });
  it("prefers explicit sport over history and skips unavailable sports", () => {
    expect(preferredSport({ ...defaultPreferences(), sports: ["tennis", "badminton"] }, ["badminton"])).toBe("badminton");
  });
  it("overrides routine fields and respects favourite venues", () => {
    const places = [{ venueId: 1, sport: "badminton", startMin: 1200, minutes: 60, weekdays: [4] }];
    const p = { ...defaultPreferences(), favouriteOnly: true, startMin: 1080, minutes: 90, weekdays: [2] };
    expect(applyRoutinePreferences(places, p, [])).toEqual([]);
    expect(applyRoutinePreferences(places, p, [1])).toEqual([{ ...places[0], startMin: 1080, minutes: 90, weekdays: [2] }]);
  });
});
