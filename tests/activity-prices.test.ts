import { describe, expect, it } from "vitest";
import { activityPrices, priceText, priceUnit, resourceLine } from "../src/lib/activity-prices";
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
