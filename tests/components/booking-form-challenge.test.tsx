// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import BookingBoard from "../../src/components/BookingBoard";
import { LanguageProvider } from "../../src/components/Language";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * The booking form opened from a ladder challenge's *Book a court* (docs/features/tournaments.md#court-time-and-booking-for-a-challenge):
 * it says whom the booking is for, sends the challenge's id with the booking, and the confirmation says whether it was added to the
 * challenge, will be once paid, or was not and why (the booking stands either way).
 */

const COURT = { id: 3, venueId: 1, name: "Court 3", sport: "badminton" as const, offPeakRate: 20, peakRate: 20, capacity: 1, maxPlayers: 4 };
const HOURLY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 120, lengths: null, defaultLength: 60, noticeMinutes: 0 };
const HOURS = [18, 19, 20];
const slots = HOURS.map((hour) => ({ minute: hour * 60, hour, available: true, rate: 20, booked: 0, capacity: 1, blocked: false, className: null }));
const row = { court: COURT, grid: 60, unit: 1, policy: HOURLY, slots, starts: HOURS.map((h) => ({ minute: h * 60, maxLength: 120 })) };
const DAY = addDays(todayISO(), 2);

let posts: Record<string, unknown>[] = [];
let answer: Record<string, unknown> | null = null;

const booked = (ladderChallenge: unknown) => ({
  booking: { id: 9, code: "BK-LAD1", date: DAY, startMin: 19 * 60, endMin: 20 * 60, startHour: 19, endHour: 20, totalPrice: 20, paymentStatus: "unpaid", holdUntil: null, courtId: 3 },
  bookings: [{ id: 9, code: "BK-LAD1", date: DAY, startMin: 19 * 60, endMin: 20 * 60, startHour: 19, endHour: 20, totalPrice: 20, paymentStatus: "unpaid", holdUntil: null, courtId: 3 }],
  skipped: [],
  seriesCode: null,
  court: COURT,
  venue: { id: 1, name: "Dewan", area: "PJ" },
  ladderChallenge,
});

beforeEach(() => {
  posts = [];
  answer = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const u = String(url);
      if (u.includes("/api/availability")) return { ok: true, json: async () => ({ availability: [row], closure: null, memberRates: false, concessions: [] }) };
      if (u.includes("/api/quote")) return { ok: true, json: async () => ({ total: 20, court: 20, fees: 0, billedMinutes: 60, allowed: true, others: [] }) };
      if (u.includes("/api/auth/me")) return { ok: true, json: async () => ({ user: { id: 1, name: "Sam Tan", phone: "0123456789", email: "sam@x.test" } }) };
      if (u.includes("/api/my/people")) return { ok: true, json: async () => ({ people: [] }) };
      if (u.includes("/api/my/wallet")) return { ok: true, json: async () => ({ balance: 0 }) };
      if (u.includes("/api/my/accounts")) return { ok: true, json: async () => ({ accounts: [] }) };
      if (u.includes("/api/my/passes")) return { ok: true, json: async () => ({ passes: [] }) };
      if (u.includes("/api/bookings") && init?.method === "POST") {
        posts.push(JSON.parse(init.body!));
        return answer ? { ok: true, status: 201, json: async () => answer } : { ok: false, status: 409, json: async () => ({ error: "stop here" }) };
      }
      return { ok: true, json: async () => ({}) };
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

async function open(challenge: { id: number; opponent: string; sport: "badminton" | "squash" } | null) {
  await act(async () => void render(
    <LanguageProvider locale="en">
      <BookingBoard venueId={1} sports={["badminton"]} dates={[DAY]} initial={{ sport: "badminton", date: DAY, courtId: 3, start: 19 * 60, minutes: 60 }} challenge={challenge} />
    </LanguageProvider>
  ));
  await act(async () => void (await new Promise((r) => setTimeout(r, 260))));
}

const submit = async () => act(async () => void fireEvent.submit(screen.getByRole("button", { name: /^Book/ }).closest("form")!));

describe("a booking for a ladder challenge", () => {
  it("says whom it is against, and sends the challenge's id with the booking", async () => {
    await open({ id: 42, opponent: "Aina L.", sport: "badminton" });
    expect(screen.getByTestId("for-challenge").textContent).toContain("For your ladder challenge against Aina L.");
    expect(screen.getByTestId("for-challenge").textContent).toContain("Added to the challenge once the booking is confirmed.");
    await submit();
    expect(posts.at(-1)).toMatchObject({ ladderChallengeId: 42, courtId: 3 });
  });

  it("says nothing and sends nothing without a challenge", async () => {
    await open(null);
    expect(screen.queryByTestId("for-challenge")).toBeNull();
    await submit();
    expect(posts.at(-1)).not.toHaveProperty("ladderChallengeId");
  });

  it("on a court not of the ladder's sport, carries nothing", async () => {
    await open({ id: 42, opponent: "Aina L.", sport: "squash" });
    expect(screen.queryByTestId("for-challenge")).toBeNull();
    await submit();
    expect(posts.at(-1)).not.toHaveProperty("ladderChallengeId");
  });

  it("the confirmation says it was added", async () => {
    answer = booked({ state: "attached" });
    await open({ id: 42, opponent: "Aina L.", sport: "badminton" });
    await submit();
    expect(screen.getByTestId("challenge-outcome").textContent).toBe("Added to your ladder challenge.");
  });

  it("the confirmation says it is added once paid", async () => {
    answer = booked({ state: "pending" });
    await open({ id: 42, opponent: "Aina L.", sport: "badminton" });
    await submit();
    expect(screen.getByTestId("challenge-outcome").textContent).toBe("It is added to your ladder challenge once it is paid.");
  });

  it("the confirmation says it was not added, and why, and that the booking stands", async () => {
    answer = booked({ state: "refused", code: "LD_BK_NOT_OPEN", error: "A booking can be added once the challenge is accepted." });
    await open({ id: 42, opponent: "Aina L.", sport: "badminton" });
    await submit();
    const said = screen.getByTestId("challenge-outcome");
    expect(said.getAttribute("role")).toBe("alert");
    expect(said.textContent).toContain("The booking stands, but it was not added to your ladder challenge: A booking can be added once the challenge is accepted.");
    expect(said.textContent).toContain("by its code");
  });
});
