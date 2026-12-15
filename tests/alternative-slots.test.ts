import { describe, expect, it, vi } from "vitest";
import { alternativeWindows, findAlternativeSlots } from "@/lib/alternative-slots";
import type { SearchInput, SearchResult } from "@/lib/store";
import { addDays } from "@/lib/time";
import { MAX_VENUE_AHEAD_DAYS } from "@/lib/types";

const today = "2026-12-15";
describe("alternative court search", () => {
  it("changes only one dimension, never includes the original window", () => {
    expect(alternativeWindows(today, 1020, 1140, today)).toEqual([
      { kind: "earlier", date: today, fromMin: 0, toMin: 1019 },
      { kind: "later", date: today, fromMin: 1141, toMin: 1380 },
      { kind: "nextDay", date: "2026-12-16", fromMin: 1020, toMin: 1140 },
      { kind: "nextDay", date: "2026-12-17", fromMin: 1020, toMin: 1140 },
    ]);
  });
  it("does not retry the whole day or go beyond the booking horizon", () => {
    expect(alternativeWindows(today, 0, 1380, today)).toHaveLength(2);
    expect(alternativeWindows(addDays(today, MAX_VENUE_AHEAD_DAYS), 0, 1380, today)).toEqual([]);
    expect(alternativeWindows("2026-12-14", 0, 1380, today)).toEqual([]);
  });
  it("preserves booking constraints and returns only real matches with bounded work", async () => {
    const input: SearchInput & { fromMin: number; toMin: number } = {
      sport: "badminton", date: today, fromMin: 1020, toMin: 1140, minutes: 90,
      near: { lat: 3.14, lng: 101.69, km: 10 }, places: 3, amenities: ["parking"], courtFilters: ["indoor"],
      venueIds: [7], taking: { userId: 42, self: true, participants: [] },
    };
    const find = vi.fn(async (ask: SearchInput) => [{ startMin: ask.fromMin, endMin: (ask.fromMin ?? 0) + 90 } as SearchResult]);
    const rows = await findAlternativeSlots(input, today, find);
    expect(rows).toHaveLength(3);
    expect(find).toHaveBeenCalledTimes(3);
    for (const [ask] of find.mock.calls) expect(ask).toMatchObject({ sport: input.sport, minutes: 90, near: input.near, places: 3, amenities: input.amenities, courtFilters: input.courtFilters, venueIds: [7], taking: input.taking, limit: 20 });
  });
  it("never fabricates a result if all probes are empty", async () => {
    const find = vi.fn(async () => []);
    expect(await findAlternativeSlots({ sport: "badminton", date: today, fromMin: 600, toMin: 660, minutes: 60 }, today, find)).toEqual([]);
    expect(find).toHaveBeenCalledTimes(4);
  });
});
