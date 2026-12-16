import { describe, expect, it } from "vitest";
import { recoveryChoices, suggestedLearningSports } from "@/lib/discovery-guidance";

describe("player discovery guidance", () => {
  it("recommends only sports present in current class facets, in history order", () => {
    expect(suggestedLearningSports(["tennis", "badminton", "tennis", "swimming", "yoga", "football"], [
      { sport: "badminton", count: 2 }, { sport: "tennis", count: 0 }, { sport: "swimming", count: 1 }, { sport: "yoga", count: 1 }, { sport: "football", count: 1 }
    ])).toEqual(["badminton", "swimming", "yoga"]);
  });
  it("does not invent preferences or available classes", () => {
    expect(suggestedLearningSports([], [{ sport: "badminton", count: 3 }])).toEqual([]);
    expect(suggestedLearningSports(["badminton"], [])).toEqual([]);
  });
  it("suggests time changes only for an ordinary empty search", () => {
    expect(recoveryChoices(null, true).time).toBe(true);
    expect(recoveryChoices("noVenue", true).time).toBe(false);
    expect(recoveryChoices("party", true).time).toBe(false);
  });
  it("does not imply that switching to a class or game solves a party-size refusal", () => {
    expect(recoveryChoices("party", false)).toEqual({ time: false, location: false, otherActivities: false });
    expect(recoveryChoices("party", true).location).toBe(true);
  });
});
