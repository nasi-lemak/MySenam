import { describe, expect, it } from "vitest";
import { activityPrices, lowestFree, priceText, priceUnit, resourceLine, slotPriceText, startingPriceText, type FreeSlot } from "../src/lib/activity-prices";
import { translator } from "../src/lib/i18n";
import type { Court } from "../src/lib/types";

/**
 * Prices per activity, in each one's own unit (decision D-3, ADR 0096; src/lib/activity-prices.ts): never one lowest
 * price across activities, and the unit and noun from the resources themselves.
 */

const base = { venueId: 1, activities: [], capacity: 1, setting: "indoor", floodlit: false, surface: null, aircon: false, noun: null, perPlayer: false, flatRate: false, classesOnly: false };
const court = (id: number, sport: string, offPeakRate: number, peakRate: number, more: Partial<Court> = {}) =>
  ({ ...base, id, name: `${sport} ${id}`, sport, offPeakRate, peakRate, ...more }) as unknown as Court;

const en = translator("en");

describe("what each activity costs", () => {
  it("prices each activity apart, in its own unit, never the lowest across them", () => {
    const courts = [
      court(1, "badminton", 12, 18),
      court(2, "badminton", 12, 18),
      court(3, "swimming", 4, 4, { capacity: 4 }),
      court(4, "gym", 8, 8, { capacity: 30, perPlayer: true }),
    ];
    const prices = activityPrices(courts);
    expect(prices.map((p) => [p.sport, p.from, p.unit, p.noun, p.count])).toEqual([
      ["badminton", 12, "whole", "court", 2],
      ["swimming", 4, "person", "lane", 1],
      ["gym", 8, "player", "floor", 1],
    ]);
    expect(prices.map((p) => priceText(en, p))).toEqual(["from RM12 a court-hour", "RM4 a person an hour", "RM8 a player an hour"]);
  });

  it("says from where some time costs more, and free where nothing does", () => {
    expect(activityPrices([court(1, "futsal", 80, 80)])[0].varies).toBe(false);
    expect(activityPrices([court(1, "futsal", 80, 80), court(2, "futsal", 90, 90)])[0]).toMatchObject({ from: 80, varies: true });
    expect(priceText(en, activityPrices([court(1, "futsal", 0, 0)])[0])).toBe("Free");
  });

  it("counts a hired boat whole, a shared place per person, a place at one rate for the booking whole", () => {
    expect(priceUnit(court(1, "kayak", 30, 30, { capacity: 10 }))).toBe("whole");
    expect(priceUnit(court(1, "swimming", 4, 4, { capacity: 4 }))).toBe("person");
    expect(priceUnit(court(1, "swimming", 40, 40, { capacity: 4, flatRate: true }))).toBe("whole");
  });

  it("leaves out a room run only as classes, and names a resource by its own noun", () => {
    const prices = activityPrices([court(1, "badminton", 12, 12), court(2, "yoga", 50, 50, { classesOnly: true }), court(3, "badminton", 12, 12, { noun: "hall" })]);
    expect(prices.map((p) => p.sport)).toEqual(["badminton"]);
    expect(resourceLine(en, [court(1, "badminton", 12, 12), court(2, "badminton", 12, 12), court(3, "swimming", 4, 4)])).toBe("2 courts · 1 lane");
  });

  it("says it in the reader's language", () => {
    const p = activityPrices([court(1, "badminton", 12, 18)])[0];
    expect(priceText(translator("ms"), p)).toContain("RM12");
    expect(priceText(translator("zh"), p)).toContain("RM12");
    expect(priceText(translator("ta"), p)).toContain("RM12");
  });
});

/**
 * Which price a card says, by what was asked (B141; docs/features/discovery.md#prices-on-a-card): a venue card's starting
 * price, the lowest configured rate; a search card's lowest price among the slots actually free, for the slot asked.
 */
describe("a card's price by what was asked (B141)", () => {
  it("with no date or time, says the lowest configured rate as a starting price, in the activity's unit", () => {
    const prices = activityPrices([court(1, "futsal", 80, 80), court(2, "swimming", 4, 4, { capacity: 4 }), court(3, "gym", 8, 8, { capacity: 30, perPlayer: true })]);
    // One rate for every time: still a starting price, since the time and length chosen decide what a booking costs.
    expect(prices.map((p) => startingPriceText(en, p))).toEqual(["from RM80 a court-hour", "from RM4 a person an hour", "from RM8 a player an hour"]);
    expect(startingPriceText(en, activityPrices([court(1, "futsal", 0, 0)])[0])).toBe("Free");
    expect(startingPriceText(translator("ms"), prices[0])).toMatch(/^dari RM80/);
  });

  const slot = (totalPrice: number, more: Omit<Partial<FreeSlot>, "court"> & { court?: Partial<FreeSlot["court"]> } = {}): FreeSlot => ({
    startMin: 540,
    endMin: 600,
    pricesVary: false,
    ...more,
    totalPrice,
    court: { sport: "badminton", noun: null, capacity: 1, perPlayer: false, flatRate: false, ...more.court },
  });

  it("for a date and time, says the lowest of the free slots, from where another costs more", () => {
    expect(lowestFree([])).toBeNull();
    const one = lowestFree([slot(20, { startMin: 540, endMin: 600 }), slot(15, { startMin: 600, endMin: 660 }), slot(25, { startMin: 660, endMin: 720 })])!;
    expect(one.slot.totalPrice).toBe(15);
    expect(slotPriceText(en, one.slot, one.varies)).toBe("from RM15 a court for 1 h");
    const same = lowestFree([slot(15), slot(15, { startMin: 600, endMin: 660 })])!;
    expect(slotPriceText(en, same.slot, same.varies)).toBe("RM15 a court for 1 h");
    // Another resource free at the same start costs more.
    const dearer = lowestFree([slot(15, { pricesVary: true })])!;
    expect(slotPriceText(en, dearer.slot, dearer.varies)).toBe("from RM15 a court for 1 h");
    expect(slotPriceText(en, slot(0), false)).toBe("Free");
  });

  it("keeps each activity's unit and the length asked", () => {
    expect(slotPriceText(en, slot(30, { endMin: 630 }), false)).toBe("RM30 a court for 1 h 30 min");
    expect(slotPriceText(en, slot(8, { court: { sport: "gym", capacity: 30, perPlayer: true } }), false)).toBe("RM8 a player for 1 h");
    expect(slotPriceText(en, slot(4, { court: { sport: "swimming", capacity: 4 } }), false)).toBe("RM4 a person for 1 h");
    expect(slotPriceText(en, slot(12, { court: { sport: "swimming", capacity: 4 }, forPeople: 3 }), false)).toBe("RM12 for 3 people for 1 h");
    expect(slotPriceText(en, slot(30, { court: { sport: "kayak", capacity: 10 } }), false)).toBe("RM30 a boat for 1 h");
    expect(slotPriceText(en, slot(40, { court: { sport: "swimming", capacity: 4, flatRate: true, noun: "pool" } }), false)).toBe("RM40 a pool for 1 h");
    expect(slotPriceText(en, slot(6, { games: 1, court: { sport: "bowling" } }), false)).toBe("RM6 a game");
    expect(slotPriceText(en, slot(6, { games: 1, court: { sport: "bowling", perPlayer: true } }), false)).toBe("RM6 a game, per player");
    // Slots counted in different units are never said as one price: the lowest is "from".
    const mixed = lowestFree([slot(4, { court: { sport: "swimming", capacity: 4 } }), slot(4, { startMin: 600, endMin: 660 })])!;
    expect(mixed.varies).toBe(true);
  });

  it("says it in the reader's language", () => {
    for (const lang of ["ms", "zh", "ta"] as const) {
      const text = slotPriceText(translator(lang), slot(15), true);
      expect(text).toContain("RM15");
      expect(text).not.toContain("{");
    }
  });
});
