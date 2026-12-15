// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { ScheduleTab } from "../../src/components/admin/ScheduleTab";
import BookingBoard from "../../src/components/BookingBoard";
import { handOverDetails, takeHandedDetails } from "../../src/components/CounterDesk";
import { LanguageProvider } from "../../src/components/Language";
import { Announcer, ANNOUNCER_ID } from "../../src/components/ui/Announcer";

/**
 * Booking from the court schedule (docs/features/venue-operations.md#a-walk-in-from-the-day-list): a free cell's *Book this* opens the staff
 * booking sheet on the schedule, at that venue, day, court (and so its activity) and time, with the lengths that start allows and the server's
 * price; booked, the schedule is read again on the same venue and day, with what was typed in its filters kept, the booking said (and to a
 * screen reader) and picked out in its cell, which has the focus. *Full booking form* carries the court, time and length in the address and
 * the customer's name, number and email only in this tab's session storage, which the counter form takes once.
 */

const DAY = "2026-11-21";
const POLICY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 30, minLength: 60, maxLength: 120, lengths: null, defaultLength: 60, noticeMinutes: 0 };
const COURT7 = { id: 7, venueId: 1, name: "Court 7", sport: "badminton" as const, offPeakRate: 15, peakRate: 15, capacity: 1 };
const COURT8 = { id: 8, venueId: 1, name: "Squash 8", sport: "squash" as const, offPeakRate: 20, peakRate: 20, capacity: 1 };
const HOURS = [17, 18, 19];

/** What the venue's page reads as free (GET /api/availability): a court's starts, each with the longest it may run. */
const rowFor = (court: typeof COURT7 | typeof COURT8, starts: [number, number][], policy: object = POLICY) => ({
  court,
  grid: 60,
  unit: 1,
  policy,
  slots: HOURS.map((hour) => ({ minute: hour * 60, hour, available: starts.some(([m]) => m === hour * 60), rate: 15, booked: 0, capacity: 1 })),
  starts: starts.map(([minute, maxLength]) => ({ minute, maxLength })),
});

/** The schedule (GET /api/admin/slots), before and after the booking. */
const cell = (hour: number, status: string, code?: string) => ({ minute: hour * 60, hour, status, booked: status === "booked" ? 1 : 0, ...(code ? { bookingCode: code } : {}) });
const scheduleOf = (squash18: ReturnType<typeof cell>) => ({
  courts: [
    { court: COURT7, grid: 60, slots: [cell(17, "free"), cell(18, "free"), cell(19, "booked", "MS-HELD01")], entries: [] },
    { court: COURT8, grid: 60, slots: [cell(17, "free"), squash18, cell(19, "free")], entries: [] },
  ],
});

let calls: { url: string; method: string; body?: Record<string, unknown> }[] = [];
let availability: object[] = [];
let schedule: object;

beforeEach(() => {
  calls = [];
  availability = [rowFor(COURT7, [[1020, 60], [1080, 60]]), rowFor(COURT8, [[1020, 60], [1080, 120], [1140, 60]])];
  schedule = scheduleOf(cell(18, "free"));
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  // The venue's morning (Kuala Lumpur): the evening's times are still to come.
  vi.setSystemTime(new Date("2026-11-21T01:00:00Z"));
  window.history.replaceState(null, "", `/admin?tab=schedule&venue=1&date=${DAY}`);
  window.sessionStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      const u = String(url);
      const method = init?.method ?? "GET";
      calls.push({ url: u, method, ...(init?.body ? { body: JSON.parse(init.body) } : {}) });
      const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body });
      if (u.startsWith("/api/admin/slots")) return ok(schedule);
      if (u.includes("/api/availability"))
        return ok({ availability, closure: null, memberRates: false, atCounter: true, mayOverride: false, timeZone: "Asia/Kuala_Lumpur" });
      if (u.includes("/api/quote")) return ok({ total: 20, court: 20, fees: 0, billedMinutes: 60, allowed: true, others: [] });
      if (u.includes("/api/auth/me")) return ok({ user: null });
      if (u.startsWith("/api/admin/customer-lookup")) return ok({ customers: [] });
      if (u === "/api/bookings" && method === "POST") {
        schedule = scheduleOf(cell(18, "booked", "MS-SCHED1"));
        const booking = { code: "MS-SCHED1", date: DAY, startMin: 1080, endMin: 1140, totalPrice: 20, paymentStatus: "paid", courtId: 8 };
        return ok({ booking, bookings: [booking], skipped: [], seriesCode: null, court: COURT8, venue: { name: "Arena", area: "KL", timeZone: "Asia/Kuala_Lumpur" } });
      }
      return ok({});
    })
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const sheet = () => screen.getByTestId("walk-in-sheet");
const priced = () => act(async () => void (await new Promise((r) => setTimeout(r, 260))));
const bookingPosts = () => calls.filter((c) => c.url === "/api/bookings" && c.method === "POST").map((c) => c.body!);
// By court and time wherever they fall in the name: a booked cell's name starts with the code it shows (B188).
const squashAt6 = () => within(screen.getByRole("table")).getByRole("button", { name: /(^| — )Squash 8, 6:00 PM/ });

async function showSchedule() {
  render(
    <>
      <Announcer />
      <ScheduleTab venues={[{ id: 1, name: "Arena MySenam", courts: [] } as never]} />
    </>
  );
  await act(async () => {});
}

/** A free cell on Squash 8 at six, then *Book this*. */
async function bookThis() {
  await act(async () => fireEvent.click(squashAt6()));
  await act(async () => within(screen.getByTestId("free-cell-choice")).getByRole("button", { name: "Book this" }).click());
  await act(async () => {});
  await priced();
}

async function fill() {
  await act(async () => void fireEvent.change(within(sheet()).getByLabelText("Phone"), { target: { value: "0123456789" } }));
  await act(async () => void fireEvent.change(within(sheet()).getByLabelText("Name"), { target: { value: "Walk In" } }));
  await act(async () => void fireEvent.change(within(sheet()).getByLabelText("Email (optional)"), { target: { value: "walkin@example.test" } }));
}

describe("Book this on a free cell of the court schedule", () => {
  it("opens the booking sheet on the schedule at that venue, day, court and time, with the lengths it allows and the server's price", async () => {
    await showSchedule();
    await bookThis();
    // In place, on the schedule, in view and focused: no page left.
    const panel = screen.getByTestId("walk-in-focus");
    expect(document.activeElement).toBe(panel);
    expect(panel.scrollIntoView).toHaveBeenCalled();
    expect(new URLSearchParams(window.location.search).get("tab")).toBe("schedule");
    // The venue and day the schedule shows: what is free read for them, the day written in the heading.
    expect(calls.some((c) => c.url === `/api/availability?venueId=1&date=${DAY}`)).toBe(true);
    expect(within(sheet()).getByRole("heading").textContent).toContain("21 Nov 2026");
    // The cell's court (not the first listed) and so its activity, and its time pressed.
    expect((within(sheet()).getByLabelText("Court") as HTMLSelectElement).value).toBe("8");
    const times = within(sheet()).getByRole("group", { name: "Free times on Squash 8" });
    expect(within(times).getByRole("button", { name: "6:00 PM" }).getAttribute("aria-pressed")).toBe("true");
    // The lengths that start allows (up to two hours there, in the court's half-hour steps), its usual one chosen.
    const lengths = within(sheet()).getByLabelText("How long") as HTMLSelectElement;
    expect([...lengths.options].map((o) => o.value)).toEqual(["60", "90", "120"]);
    expect(lengths.value).toBe("60");
    // The price is the server's quote for that choice.
    expect(calls.some((c) => c.url === `/api/quote?courtId=8&sport=squash&date=${DAY}&start=1080&end=1140`)).toBe(true);
    expect(screen.getByTestId("walk-in-choice").textContent).toBe("Squash 8, 6:00 PM to 7:00 PM: RM20");
    expect(screen.queryByTestId("walk-in-at-moved")).toBeNull();
    // Paid by a method pressed, or unpaid, as at the counter: nothing assumed paid.
    expect(within(within(sheet()).getByTestId("counter-pay")).getAllByRole("button").map((b) => b.textContent)).toEqual(["Cash", "QR / e-wallet", "Bank transfer", "Card terminal"]);
    expect(within(sheet()).getByRole("button", { name: "Book unpaid · RM20" })).toBeTruthy();
    expect(within(sheet()).getByLabelText("Check them in now")).toBeTruthy();
  });

  it("books by the counter's request and stays: same venue and day read again, filters kept, the booking said and picked out in its cell", async () => {
    await showSchedule();
    // A reason typed in the schedule's own fields before booking.
    await act(async () => void fireEvent.change(screen.getByLabelText("Block reason (optional)"), { target: { value: "Coaching" } }));
    await bookThis();
    await fill();
    await act(async () => within(within(sheet()).getByTestId("counter-pay")).getByRole("button", { name: "Cash" }).click());
    await act(async () => {});
    expect(bookingPosts()).toHaveLength(1);
    expect(bookingPosts()[0]).toMatchObject({ courtId: 8, sport: "squash", date: DAY, start: 1080, end: 1140, paidAtCounter: "cash", name: "Walk In", phone: "0123456789", weeks: 1 });
    expect(screen.queryByTestId("walk-in-sheet")).toBeNull();
    // Said on the schedule and to a screen reader.
    const said = "Booked MS-SCHED1: Squash 8 at 6:00 PM, paid (Cash).";
    expect(screen.getByTestId("schedule-notice").textContent).toBe(said);
    await waitFor(() => expect(document.getElementById(ANNOUNCER_ID)!.textContent).toBe(said));
    // The same venue and day, read again; the address and the filter as they were.
    const reads = calls.filter((c) => c.url.startsWith("/api/admin/slots"));
    expect(reads.length).toBeGreaterThanOrEqual(2);
    expect(reads.every((c) => c.url === `/api/admin/slots?venueId=1&date=${DAY}`)).toBe(true);
    const address = new URLSearchParams(window.location.search);
    expect([address.get("tab"), address.get("venue"), address.get("date")]).toEqual(["schedule", "1", DAY]);
    expect((screen.getByLabelText("Block reason (optional)") as HTMLInputElement).value).toBe("Coaching");
    // The new booking's cell picked out, brought into view and given the focus back.
    const booked = squashAt6();
    expect(booked.getAttribute("aria-label")).toBe("SCHED1 — Squash 8, 6:00 PM, Booked: MS-SCHED1");
    expect(booked.getAttribute("data-fresh")).toBe("true");
    const scrolled = vi.mocked(Element.prototype.scrollIntoView).mock;
    expect(scrolled.contexts.some((el, i) => el === booked && JSON.stringify(scrolled.calls[i][0]) === JSON.stringify({ block: "nearest", inline: "nearest" }))).toBe(true);
    expect(document.activeElement).toBe(booked);
    expect(within(screen.getByRole("table")).getByRole("button", { name: /(^| — )Court 7, 7:00 PM/ }).getAttribute("data-fresh")).toBeNull();
  });

  it("books unpaid, checked in where asked", async () => {
    await showSchedule();
    await bookThis();
    await fill();
    await act(async () => within(sheet()).getByLabelText("Check them in now").click());
    await act(async () => within(sheet()).getByRole("button", { name: "Book unpaid · RM20" }).click());
    await act(async () => {});
    expect(bookingPosts()[0].paidAtCounter).toBeUndefined();
    expect(calls.find((c) => c.url === "/api/admin/check-in")?.body).toEqual({ code: "MS-SCHED1" });
    expect(screen.getByTestId("schedule-notice").textContent).toBe("Booked MS-SCHED1: Squash 8 at 6:00 PM, unpaid. Checked in.");
  });

  it("closed without booking, gives the focus back to the cell and leaves the schedule as it was", async () => {
    await showSchedule();
    await bookThis();
    await act(async () => void fireEvent.keyDown(screen.getByTestId("walk-in-focus"), { key: "Escape" }));
    expect(screen.queryByTestId("walk-in-sheet")).toBeNull();
    expect(document.activeElement).toBe(squashAt6());
    expect(bookingPosts()).toHaveLength(0);
  });

  it("a time taken since the schedule was read: says so and chooses the next free one", async () => {
    availability = [rowFor(COURT7, [[1020, 60]]), rowFor(COURT8, [[1020, 60], [1140, 60]])];
    await showSchedule();
    await bookThis();
    expect(screen.getByTestId("walk-in-at-moved").textContent).toBe("6:00 PM on Squash 8 is no longer free: the next free time is chosen.");
    expect(within(within(sheet()).getByRole("group", { name: "Free times on Squash 8" })).getByRole("button", { name: "7:00 PM" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("a court the sheet does not book (lanes given on arrival): says so, with the full form at that court and time", async () => {
    availability = [rowFor(COURT7, [[1020, 60]]), rowFor(COURT8, [[1080, 60]], { ...POLICY, laneOnArrival: true })];
    await showSchedule();
    await bookThis();
    const note = screen.getByTestId("walk-in-at-not-here");
    expect(note.textContent).toContain("Squash 8 at 6:00 PM cannot be booked on this sheet.");
    expect(within(note).getByRole("link", { name: "Full booking form" }).getAttribute("href")).toBe(`/venue/1?court=8&date=${DAY}&start=1080&sport=squash&desk=1`);
  });
});

describe("going on to the full booking form", () => {
  it("carries the choice in the address and the customer's details only in this tab, which the counter form takes once", async () => {
    await showSchedule();
    await bookThis();
    await act(async () => void fireEvent.change(within(sheet()).getByLabelText("How long"), { target: { value: "90" } }));
    await fill();
    const link = within(sheet()).getByRole("link", { name: "Full booking form" });
    const href = link.getAttribute("href")!;
    expect(href).toBe(`/venue/1?court=8&date=${DAY}&start=1080&minutes=90&sport=squash&desk=1`);
    // Nothing about the person in the address.
    for (const personal of ["0123456789", "Walk", "walkin", "%40", "@"]) expect(href).not.toContain(personal);
    // The page is not left in this test; what the click hands over is.
    const stay = (e: Event) => e.preventDefault();
    document.addEventListener("click", stay);
    await act(async () => link.click());
    document.removeEventListener("click", stay);
    expect(JSON.parse(window.sessionStorage.getItem("mysenam.deskDetails")!)).toMatchObject({ venueId: 1, name: "Walk In", phone: "0123456789", email: "walkin@example.test" });
    cleanup();

    // The counter form opened from the dashboard (`desk=1`) at that court and time: the details filled in, and taken.
    window.history.replaceState(null, "", `/venue/1?court=8&date=${DAY}&start=1080&minutes=90&sport=squash&desk=1`);
    // Every hour free, so the board's first cell is a time to book (the page itself would preselect the one in its address).
    availability = [rowFor(COURT8, [[1020, 120], [1080, 120], [1140, 60]])];
    render(
      <LanguageProvider locale="en">
        <BookingBoard venueId={1} sports={["squash"]} dates={[DAY]} />
      </LanguageProvider>
    );
    await act(async () => {});
    await act(async () => within(screen.getByRole("table")).getAllByRole("button")[0].click());
    await priced();
    await waitFor(() => expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe("Walk In"));
    expect((screen.getByLabelText(/^Phone/) as HTMLInputElement).value).toBe("0123456789");
    expect((document.querySelector('input[type="email"]') as HTMLInputElement).value).toBe("walkin@example.test");
    expect(window.sessionStorage.getItem("mysenam.deskDetails")).toBeNull();
  });

  it("hands over nothing when nothing was typed, and never to another venue or after ten minutes", () => {
    handOverDetails(1, { name: "", phone: " ", email: "" });
    expect(window.sessionStorage.getItem("mysenam.deskDetails")).toBeNull();
    handOverDetails(1, { name: "Walk In", phone: "0123456789", email: "" });
    expect(takeHandedDetails(2)).toBeNull();
    // Taken by the read that refused it: not left for the next form.
    expect(takeHandedDetails(1)).toBeNull();
    handOverDetails(1, { name: "Walk In", phone: "0123456789", email: "" });
    vi.setSystemTime(new Date(Date.now() + 11 * 60_000));
    expect(takeHandedDetails(1)).toBeNull();
    handOverDetails(1, { name: "Walk In", phone: "0123456789", email: "" });
    expect(takeHandedDetails(1)).toEqual({ name: "Walk In", phone: "0123456789", email: "" });
    expect(takeHandedDetails(1)).toBeNull();
  });
});
