import { describe, expect, it } from "vitest";
import { fitsAgenda, fitsRoutine } from "@/lib/routine-fit";
import { slotStartsAt } from "@/lib/time";

const date = "2026-12-20";
const zone = "Asia/Kuala_Lumpur";
const at = (h: number) => slotStartsAt(date, h, zone).getTime();
const busy = [{ startsAt: at(19), endsAt: at(20) }];
describe("routine continuity", () => {
  it("rejects overlaps but permits touching endpoints", () => {
    expect(fitsAgenda(date, 18, 19, zone, busy, at(0))).toBe(true);
    expect(fitsAgenda(date, 18.5, 19.5, zone, busy, at(0))).toBe(false);
    expect(fitsAgenda(date, 20, 21, zone, busy, at(0))).toBe(true);
  });
  it("compares real instants across zones", () => {
    expect(fitsAgenda(date, 11, 12, "UTC", busy, at(0))).toBe(false);
  });
  it("handles overnight intervals and rejects past starts", () => {
    expect(fitsAgenda(date, 23, 25, zone, [{ startsAt: at(24), endsAt: at(25) }], at(0))).toBe(false);
    expect(fitsAgenda(date, 19, 20, zone, [], at(19))).toBe(false);
  });
  it("requires repeated history, a familiar day and a nearby time", () => {
    const u = { times: 2, weekdays: [3], startMin: 1200 };
    expect(fitsRoutine(3, 1140, u, 60)).toBe(true);
    expect(fitsRoutine(4, 1200, u, 60)).toBe(false);
    expect(fitsRoutine(3, 1139, u, 60)).toBe(false);
    expect(fitsRoutine(3, 1200, { ...u, times: 1 }, 60)).toBe(false);
  });
});
