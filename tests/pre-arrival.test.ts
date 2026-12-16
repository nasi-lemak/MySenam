import { describe, expect, it } from "vitest";
import { arrivalPhase, remainingUpcoming, type PreArrival } from "@/lib/pre-arrival";
import type { UpcomingPreviewRow } from "@/lib/upcoming-preview";

const hour = 3600000;
const row: UpcomingPreviewRow = { key: "booking-1", title: "Court", when: "Tomorrow", venue: "Venue", who: "You", sport: "badminton", link: "/account#booking-1", clash: false };
const next: PreArrival = { row, startsAt: 25 * hour, endsAt: 26 * hour };
describe("proactive arrival", () => {
  it("promotes the next session within 24 hours", () => {
    expect(arrivalPhase(next, 0)).toBe("later");
    expect(arrivalPhase(next, hour)).toBe("soon");
  });
  it("marks a session underway and removes it exactly at the end", () => {
    expect(arrivalPhase(next, 25 * hour)).toBe("underway");
    expect(arrivalPhase(next, 26 * hour)).toBeNull();
  });
  it("rejects invalid timing", () => {
    expect(arrivalPhase({ startsAt: NaN, endsAt: hour }, 0)).toBeNull();
    expect(arrivalPhase({ startsAt: hour, endsAt: hour }, 0)).toBeNull();
  });
  it("does not duplicate the promoted activity, and keeps the other rows", () => {
    const second = { ...row, key: "game-2", clash: true };
    expect(remainingUpcoming([row, second], next)).toEqual([second]);
    expect(remainingUpcoming([row, second], null)).toEqual([row, second]);
  });
});
