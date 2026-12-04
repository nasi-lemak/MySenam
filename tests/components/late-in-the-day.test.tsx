// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import BookingBoard from "../../src/components/BookingBoard";
import { LanguageProvider } from "../../src/components/Language";
import { MyBookingsList } from "../../src/components/MyBookingsList";
import SearchClient from "../../src/app/search/SearchClient";
import { stillToCome } from "../../src/lib/booking-order";
import { playCount } from "../../src/lib/play-cards";
import { translator } from "../../src/lib/i18n";
import { region } from "../../src/lib/region";
import { addDays, slotStartsAt, todayISO } from "../../src/lib/time";
import type { UserBookingRow } from "../../src/lib/store";

/**
 * Late in the day (docs/features/discovery.md#the-front-page, docs/features/booking.md#on-the-venue-page): once today's hours
 * are over, nothing treats today as still open. A venue's page opened with no day asked for shows tomorrow and says why; a
 * search over the whole of today says nothing is left today rather than "try a wider time"; a booking that ended earlier today
 * is past, not upcoming beside a Change and a Cancel. And search's activities sit with their kind's label beside them, folding
 * to the chosen one's kind when there are many.
 */

const en = translator("en");
const zone = region().timeZone;
const today = todayISO(zone);
const tomorrow = addDays(today, 1);

/** The clock at 22:30 today, where the install is. */
function lateEvening() {
  vi.useFakeTimers({ toFake: ["Date"], now: slotStartsAt(today, 22.5, zone) });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const COURT = { id: 1, venueId: 1, name: "Court 1", sport: "badminton" as const, offPeakRate: 15, peakRate: 25, capacity: 1 };
const POLICY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 240, lengths: null, defaultLength: 60, noticeMinutes: 0 };
const hours = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21];
const row = {
  court: COURT,
  grid: 60,
  unit: 1,
  policy: POLICY,
  slots: hours.map((hour) => ({ minute: hour * 60, hour, available: false, rate: 15, booked: 0, capacity: 1, blocked: false, className: null })),
  starts: [],
};

describe("a venue's page after its hours today", () => {
  let asked: string[];
  beforeEach(() => {
    asked = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const u = String(url);
        if (u.includes("/api/availability")) {
          asked.push(new URL(u, "http://localhost").searchParams.get("date")!);
          return { ok: true, json: async () => ({ availability: [row], closure: null, memberRates: false, timeZone: zone }) };
        }
        return { ok: true, json: async () => ({}) };
      })
    );
  });

  const board = (initial?: Record<string, unknown>) =>
    render(
      <LanguageProvider locale="en">
        <BookingBoard venueId={1} sports={["badminton"]} dates={[today, tomorrow]} initial={initial} />
      </LanguageProvider>
    );

  it("opens on tomorrow, saying today's hours are over, when no day was asked for", async () => {
    lateEvening();
    await act(async () => void board());
    await act(async () => {});
    expect(asked).toEqual([today, tomorrow]);
    expect(screen.getByTestId("board-day-over").textContent).toBe(en("board.dayOver"));
    // Today is still one tap away, and the note goes with it.
    await act(async () => fireEvent.click(screen.getAllByRole("button").find((b) => b.getAttribute("aria-pressed") === "false" && /Today/i.test(b.textContent ?? ""))!));
    expect(screen.queryByTestId("board-day-over")).toBeNull();
  });

  it("stays on today when today was asked for (a link, a search)", async () => {
    lateEvening();
    await act(async () => void board({ date: today }));
    await act(async () => {});
    expect(asked).toEqual([today]);
    expect(screen.queryByTestId("board-day-over")).toBeNull();
  });
});

describe("search over the whole of today, with nothing left", () => {
  it("says nothing is left today, and offers the next day first", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ results: [], areas: [], covers: {} }) })));
    await act(async () => void render(<SearchClient sports={["badminton"]} start={{ sport: "badminton", date: today }} />));
    await act(async () => {});
    expect(screen.getByText(en("search.noneToday", { sport: "badminton" }))).toBeTruthy();
    expect(screen.getByRole("button", { name: en("cfx.nextDay") })).toBeTruthy();
  });

  it("still suggests a wider time on another day, or for part of today", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ results: [], areas: [], covers: {} }) })));
    await act(async () => void render(<SearchClient sports={["badminton"]} start={{ sport: "badminton", date: tomorrow }} />));
    await act(async () => {});
    expect(screen.getByText(en("search.none", { sport: "badminton" }))).toBeTruthy();
  });
});

describe("search's activities", () => {
  const many = ["badminton", "tennis", "pickleball", "squash", "futsal", "football", "swimming", "gym", "yoga", "kayak"];

  it("show only the chosen one's kind when there are many, and all of them when asked", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ results: [], areas: [], covers: {} }) })));
    await act(async () => void render(<SearchClient sports={many} start={{ sport: "badminton" }} />));
    expect(screen.getByRole("group", { name: "Racket sports" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Team sports" })).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: en("search.allActivities", { n: many.length }) })));
    expect(screen.getByRole("group", { name: "Team sports" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: en("search.allActivities", { n: many.length }) })).toBeNull();
  });
});

describe("a booking that ended earlier today", () => {
  const booking = (startHour: number, endHour: number, date = today) =>
    ({
      id: startHour,
      code: `MS-${startHour}`,
      status: "confirmed",
      date,
      startHour,
      endHour,
      startMin: startHour * 60,
      endMin: endHour * 60,
      sport: "badminton",
      courtName: "Court 1",
      venueName: "Arena",
      venueTimeZone: zone,
      totalPrice: 20,
      paymentStatus: "unpaid",
    }) as unknown as UserBookingRow;

  it("is past, not still to come; one under way or later today is still to come", () => {
    lateEvening();
    expect(stillToCome(booking(19, 20))).toBe(false);
    expect(stillToCome(booking(22, 23))).toBe(true);
    expect(stillToCome(booking(9, 10, tomorrow))).toBe(true);
    expect(stillToCome({ ...booking(22, 23), status: "cancelled" })).toBe(false);
  });

  it("is listed with the earlier ones on My Booking", async () => {
    lateEvening();
    render(<MyBookingsList t={en} bookings={[booking(19, 20), booking(9, 10, tomorrow)]} onOpen={() => {}} />);
    const upcoming = screen.getByRole("heading", { name: en("acct.upcoming") }).closest("section")!;
    expect(upcoming.textContent).toContain("MS-9");
    expect(upcoming.textContent).not.toContain("MS-19");
  });
});

describe("the Play page's cards", () => {
  it("count what there is, and with none say so in words, never \"0 open now\"", () => {
    expect(playCount(en, "games", 3)).toBe("3 open now");
    expect(playCount(en, "games", 0)).toBe(en("play.gamesNone"));
    expect(playCount(en, "tournaments", 0)).toBe(en("play.tournamentsNone"));
    expect(playCount(en, "leagues", 0)).toBe(en("play.leaguesNone"));
    expect(playCount(translator("ms"), "leagues", 0)).not.toMatch(/^0/);
  });
});
