import { describe, expect, it } from "vitest";
import { arrivalPhase, remainingUpcoming, arrivalGameCandidate, arrivalGameAction, visibleArrivalGameAction, type PreArrival } from "@/lib/pre-arrival";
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

describe("hosting from the existing next-session card", () => {
  const item = { key: "booking-1", kind: "court", bookingId: 1, startsAt: 25 * hour, people: [{ key: "me" }] };
  const booking = { id: 1, code: "MS-OWN+1", status: "confirmed", classId: null, openGameId: null };
  it("only offers a server-confirmed hosting action on the exact booking", () => {
    const candidate = arrivalGameCandidate(item, booking, 0);
    expect(arrivalGameAction(candidate, false)).toBeUndefined();
    expect(arrivalGameAction(candidate, true)).toEqual({ kind: "host", href: "/games?booking=MS-OWN%2B1" });
  });
  it("uses the existing game rather than hosting another, only after the host check", () => {
    const candidate = arrivalGameCandidate(item, { ...booking, openGameId: 42 }, 0);
    expect(arrivalGameAction(candidate, false)).toBeUndefined();
    expect(arrivalGameAction(candidate, true)).toEqual({ kind: "manage", href: "/games?game=42" });
  });
  it("does not recruit for a class, lesson, competition, family session, cancelled, mismatched or started booking", () => {
    for (const kind of ["class", "lesson", "game", "challenge", "match", "fixture"])
      expect(arrivalGameCandidate({ ...item, kind }, booking, 0)).toBeNull();
    expect(arrivalGameCandidate({ ...item, people: [{ key: "p2" }] }, booking, 0)).toBeNull();
    expect(arrivalGameCandidate({ ...item, people: [{ key: "me" }, { key: "p2" }] }, booking, 0)).toBeNull();
    expect(arrivalGameCandidate(item, { ...booking, participantId: 2 }, 0)).toBeNull();
    expect(arrivalGameCandidate(item, { ...booking, status: "cancelled" }, 0)).toBeNull();
    expect(arrivalGameCandidate(item, { ...booking, coachId: 3 }, 0)).toBeNull();
    expect(arrivalGameCandidate(item, { ...booking, id: 2 }, 0)).toBeNull();
    expect(arrivalGameCandidate(item, booking, item.startsAt)).toBeNull();
  });
  it("keeps directions and entry as the session starts, hiding only the game action", () => {
    const session: PreArrival = { ...next, entryHref: "/my-booking?code=MS-OWN#booking-entry", gameAction: { kind: "host", href: "/games?booking=MS-OWN" } };
    expect(visibleArrivalGameAction(session, hour)).toEqual(session.gameAction);
    expect(visibleArrivalGameAction(session, session.startsAt)).toBeUndefined();
    expect(session.entryHref).toBeTruthy();
  });
});
