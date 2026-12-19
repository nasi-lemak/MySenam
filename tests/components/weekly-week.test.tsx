// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const { router } = vi.hoisted(() => ({ router: { push: vi.fn(), replace: () => {}, refresh: () => {} } }));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => "/" }));

import MyBookingClient from "../../src/app/my-booking/MyBookingClient";
import { ChangeTime } from "../../src/components/ChangeTime";
import { LanguageProvider } from "../../src/components/Language";
import { forgetSignedInUser } from "../../src/components/signed-in";
import type { Booking } from "../../src/lib/types";
import { addDays, todayISO } from "../../src/lib/time";
import { myBookingStartOf } from "../helpers/my-booking-start";

/**
 * A week of a weekly booking on My Booking (the journey walk of 19 December 2026, VP8; B310): the list of times to move it
 * to opens near the time booked, not at the venue's opening; the week says which of how many it is; and its own change
 * and cancel come before cancelling the whole series. And a cancelled booking never paid says nothing is owed (B311).
 */

const json = (body: unknown, ok = true, status = ok ? 200 : 400) => ({ ok, status, json: async () => body });
let fetchMock: ReturnType<typeof vi.fn>;
let route: (url: string) => unknown = () => undefined;
beforeEach(() => {
  route = () => undefined;
  fetchMock = vi.fn(async (url: string) => route(String(url)) ?? json({}));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
  forgetSignedInUser();
});
const tick = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

const DAY = addDays(todayISO("Asia/Kuala_Lumpur"), 3);
// Booked 6 PM to 7 PM; the venue opens at 8 AM.
const week = {
  id: 7,
  code: "MS-WEEK02",
  courtId: 3,
  classId: null,
  date: DAY,
  startHour: 18,
  endHour: 19,
  startMin: 1080,
  endMin: 1140,
  name: "Bala",
  phone: "0123000111",
  email: null,
  status: "confirmed",
  paymentStatus: "unpaid",
  totalPrice: 25,
  sharesPaid: 0,
  holdUntil: null,
  checkInToken: null,
  players: 1,
  seriesCode: "SR-WEEKLY",
};
const options = Array.from({ length: 14 }, (_, i) => ({ startMin: (8 + i) * 60, startHour: 8 + i, courtId: 3, courtName: "Court 1", price: 25, difference: 0 }));

describe("moving one week to another time", () => {
  it("opens the times near the one booked, the earlier ones a tap away", async () => {
    route = (u) => (u.startsWith("/options") ? json({ options }) : undefined);
    render(
      <LanguageProvider locale="en">
        <ChangeTime booking={week as unknown as Booking} optionsUrl={(d) => `/options?date=${d}`} submit={vi.fn() as never} onDone={() => {}} onClose={() => {}} />
      </LanguageProvider>
    );
    await tick();
    const times = () => screen.getAllByRole("button").map((b) => b.textContent ?? "").filter((x) => /\d/.test(x) && /–/.test(x));
    // The first time offered is 4 PM, two hours before the one booked; 8 AM to 3 PM are folded.
    expect(times()[0]).toMatch(/^4:00 PM/);
    expect(times().some((x) => x.startsWith("8:00 AM"))).toBe(false);
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Earlier times (8)" })));
    expect(times()[0]).toMatch(/^8:00 AM/);
    expect(times()).toHaveLength(14);
  });
});

describe("a week of a weekly booking on My Booking", () => {
  const found = {
    booking: week,
    court: { id: 3, name: "Court 1", unmanned: false },
    venue: { name: "SmashPoint", area: "PJ", address: "1 Jalan", cancelCutoffHours: 0, timeZone: "Asia/Kuala_Lumpur" },
    payOnline: false,
    depositPercent: null,
    seriesWeek: { week: 2, of: 8 },
  };
  const listed = { ...week, courtName: "Court 1", sport: "badminton", venueId: 2, venueName: "SmashPoint", venueArea: "PJ", venueAddress: "1 Jalan", venueTimeZone: "Asia/Kuala_Lumpur" };

  it("says which week of how many it is, and puts its own change and cancel before cancelling the series", async () => {
    await act(async () => void render(<LanguageProvider locale="en"><MyBookingClient start={myBookingStartOf({ mine: [listed], found, via: "account" })} /></LanguageProvider>));
    await tick();
    expect(screen.getByText(/Week 2 of 8/)).toBeTruthy();
    const series = await screen.findByTestId("booking-series-management");
    const change = screen.getByRole("button", { name: "Change date or time" });
    const cancel = screen.getByRole("button", { name: /^Cancel booking/ });
    expect(change.compareDocumentPosition(series) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(cancel.compareDocumentPosition(series) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(await within(series).findByRole("button")).toBeTruthy();
  });

  it("a cancelled booking never paid says nothing is owed, not to pay at the counter", async () => {
    const cancelled = { ...found, booking: { ...week, seriesCode: null, status: "cancelled" }, seriesWeek: null };
    await act(async () => void render(<LanguageProvider locale="en"><MyBookingClient start={myBookingStartOf({ found: cancelled })} /></LanguageProvider>));
    await tick();
    expect(screen.queryByText(/pay at counter/)).toBeNull();
    expect(screen.getByText("Nothing to pay: cancelled")).toBeTruthy();
  });
});
