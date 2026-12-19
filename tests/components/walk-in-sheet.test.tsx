// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { BookingsTab } from "../../src/components/admin/BookingsTab";
import BookingBoard from "../../src/components/BookingBoard";
import { counterNavigation } from "../../src/components/CounterDesk";
import { LanguageProvider } from "../../src/components/Language";
import { Announcer, ANNOUNCER_ID } from "../../src/components/ui/Announcer";

/**
 * The staff booking sheet (audit OPS-9; docs/features/venue-operations.md#a-walk-in-from-the-day-list): a walk-in
 * booked from the day list without leaving the dashboard. It opens in view and focused, from *Today* or from *New
 * booking*; books through the very request the counter form sends (POST /api/bookings, attempt key and all); says a
 * refusal as the form's error and keeps what was typed; says what it booked; and the day list shows the booking,
 * picked out.
 */

const DAY = "2026-11-21";
const COURT = { id: 1, venueId: 1, name: "Court 1", sport: "badminton" as const, offPeakRate: 15, peakRate: 15, capacity: 1 };
const COURT2 = { ...COURT, id: 2, name: "Court 2" };
const POLICY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 120, lengths: null, defaultLength: 60, noticeMinutes: 0 };
const HOURS = [10, 11, 12];
const rowFor = (court: typeof COURT, hours = HOURS) => ({
  court,
  grid: 60,
  unit: 1,
  policy: POLICY,
  slots: HOURS.map((hour) => ({ minute: hour * 60, hour, available: hours.includes(hour), rate: 15, booked: 0, capacity: 1, blocked: false, className: null })),
  starts: hours.map((h) => ({ minute: h * 60, maxLength: 60 })),
});
const BOOKED = { code: "MS-WALKIN", date: DAY, startHour: 10, endHour: 11, startMin: 600, endMin: 660, totalPrice: 15, paymentStatus: "paid", courtId: 1, groupCode: null, participantName: null };

const listed = {
  seriesCode: null,
  groupCode: null,
  venueId: 1,
  venueName: "Arena MySenam",
  courtDeposit: 0,
  sport: "badminton",
  date: DAY,
  email: null,
  status: "confirmed",
  checkedOutAt: null,
  noShow: false,
  priorNoShows: 0,
  hire: null,
  classId: null,
  people: [],
  sharesPaid: 0,
  accountName: null,
  holdUntil: null,
};
const earlier = { ...listed, id: 1, code: "MS-EARLY1", courtId: 2, courtName: "Court 2", startHour: 9, endHour: 10, startMin: 540, endMin: 600, name: "Priya Devi", phone: "0163211606", totalPrice: 15, paymentStatus: "paid", paidVia: "cash", checkedInAt: null };
const walkInRow = { ...listed, id: 2, code: "MS-WALKIN", courtId: 1, courtName: "Court 1", startHour: 10, endHour: 11, startMin: 600, endMin: 660, name: "Walk In", phone: "0123456789", totalPrice: 15, paymentStatus: "paid", paidVia: "cash", checkedInAt: null };

let calls: { url: string; method: string; body?: Record<string, unknown>; phone?: string }[] = [];
let day: object[] = [];
let known: unknown[] = [];
let bookingAnswers: ({ ok: boolean; body: unknown } | "lost")[] = [];
let checkInAnswer: { ok: boolean; body: unknown } = { ok: true, body: {} };
let availability: object[] = [];

beforeEach(() => {
  calls = [];
  day = [earlier];
  known = [];
  bookingAnswers = [];
  checkInAnswer = { ok: true, body: { booking: BOOKED } };
  availability = [rowFor(COURT), rowFor(COURT2, [11])];
  // The venue's morning: ten o'clock and after are still to come.
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-11-21T01:00:00Z"));
  window.history.replaceState(null, "", `/admin?tab=bookings&date=${DAY}`);
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string; headers?: Record<string, string> }) => {
      const u = String(url);
      const method = init?.method ?? "GET";
      const phone = init?.headers?.["X-Booking-Phone"];
      calls.push({ url: u, method, ...(init?.body ? { body: JSON.parse(init.body) } : {}), ...(phone ? { phone: decodeURIComponent(phone) } : {}) });
      if (u.includes("/api/availability"))
        return { ok: true, json: async () => ({ availability, closure: null, memberRates: false, atCounter: true, mayOverride: false, timeZone: "Asia/Kuala_Lumpur" }) };
      if (u.includes("/api/quote")) return { ok: true, json: async () => ({ total: 15, court: 15, fees: 0, billedMinutes: 60, allowed: true, others: [] }) };
      if (u.includes("/api/auth/me")) return { ok: true, json: async () => ({ user: null }) };
      if (u.startsWith("/api/admin/customer-lookup")) return { ok: true, json: async () => ({ customers: known }) };
      if (u === "/api/admin/check-in") return { ok: checkInAnswer.ok, json: async () => checkInAnswer.body };
      if (u === "/api/bookings" && method === "POST") {
        const next = bookingAnswers.shift();
        if (next === "lost") throw new TypeError("Failed to fetch");
        if (next) return { ok: next.ok, json: async () => next.body };
        day = [earlier, walkInRow];
        return {
          ok: true,
          json: async () => ({ booking: BOOKED, bookings: [BOOKED], skipped: [], seriesCode: null, court: COURT, venue: { name: "Arena", area: "KL", timeZone: "Asia/Kuala_Lumpur" } }),
        };
      }
      if (u.startsWith("/api/admin/bookings")) return { ok: true, json: async () => ({ bookings: day, revenue: 15, collected: 15, outstanding: 0 }) };
      return { ok: true, json: async () => ({}) };
    })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const bookingPosts = () => calls.filter((c) => c.url === "/api/bookings" && c.method === "POST").map((c) => c.body!);
const sheet = () => screen.getByTestId("walk-in-sheet");
/** Shown on the page, apart from the words said to a screen reader. */
const shown = (text: string) => screen.queryAllByText(text).some((el) => el.id !== ANNOUNCER_ID);
/** Long enough for the price, asked 200 ms after a choice settles. */
const priced = () => act(async () => void (await new Promise((r) => setTimeout(r, 260))));

async function showDay() {
  render(
    <>
      <Announcer />
      <BookingsTab venues={[{ id: 1, name: "Arena MySenam" }]} />
    </>
  );
  await act(async () => {});
}

async function openFromToday() {
  await showDay();
  const opener = screen.getByTestId("today-walk-in");
  opener.focus();
  await act(async () => opener.click());
  await act(async () => {});
  await priced();
  return opener;
}

async function fill(name = "Walk In", phone = "0123456789") {
  await act(async () => void fireEvent.change(within(sheet()).getByLabelText("Phone"), { target: { value: phone } }));
  await act(async () => void fireEvent.change(within(sheet()).getByLabelText("Name"), { target: { value: name } }));
}

describe("the staff booking sheet", () => {
  it("opens from Today in view and focused, on the first free time, and Escape gives the focus back", async () => {
    const opener = await openFromToday();
    const panel = screen.getByTestId("walk-in-focus");
    expect(panel.getAttribute("role")).toBe("region");
    expect(panel.getAttribute("aria-label")).toBe("New booking");
    expect(document.activeElement).toBe(panel);
    expect(panel.scrollIntoView).toHaveBeenCalled();
    // Opened under Today, above the rest of the day.
    expect(screen.getByTestId("today-overview").compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The day in words, the court, its free times as cells to press, the soonest chosen, and the price.
    expect(within(sheet()).getByRole("heading").textContent).toContain("21 Nov 2026");
    const times = within(sheet()).getByRole("group", { name: "Free times on Court 1" });
    expect(within(times).getAllByRole("button").map((b) => b.textContent)).toEqual(["10:00 AM", "11:00 AM", "12:00 PM"]);
    expect(within(times).getByRole("button", { name: "10:00 AM" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("walk-in-choice").textContent).toBe("Court 1, 10:00 AM to 11:00 AM: RM15");
    // Another court shows its own free times.
    await act(async () => void fireEvent.change(within(sheet()).getByLabelText("Court"), { target: { value: "2" } }));
    expect(within(within(sheet()).getByRole("group", { name: "Free times on Court 2" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["11:00 AM"]);
    await act(async () => void fireEvent.keyDown(panel, { key: "Escape" }));
    expect(screen.queryByTestId("walk-in-sheet")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("opens from New booking under the day's toolbar, and on n", async () => {
    await showDay();
    await act(async () => void fireEvent.keyDown(document.body, { key: "n" }));
    const panel = screen.getByTestId("walk-in-focus");
    expect(document.activeElement).toBe(panel);
    expect(screen.getByRole("button", { name: "New booking" }).compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("books through the same request the counter form sends for the same walk-in, paid by the method pressed", async () => {
    // The counter form on the venue's page (components/BookingBoard.tsx), for Court 1 at ten, paid in cash.
    vi.spyOn(counterNavigation, "to").mockImplementation(() => undefined);
    window.history.replaceState(null, "", `/venue/1?date=${DAY}&desk=1`);
    // One court, so the board's first cell is Court 1 at ten rather than any court.
    availability = [rowFor(COURT)];
    const counter = render(
      <LanguageProvider locale="en">
        <BookingBoard venueId={1} sports={["badminton"]} dates={[DAY]} />
      </LanguageProvider>
    );
    await act(async () => {});
    await act(async () => within(screen.getByRole("table")).getAllByRole("button")[0].click());
    await priced();
    await act(async () => void fireEvent.change(screen.getByLabelText(/^Phone/), { target: { value: "0123456789" } }));
    await act(async () => void fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Walk In" } }));
    await act(async () => within(screen.getByTestId("counter-pay")).getByRole("button", { name: "Cash" }).click());
    const fromCounter = bookingPosts()[0];
    counter.unmount();

    window.history.replaceState(null, "", `/admin?tab=bookings&date=${DAY}`);
    availability = [rowFor(COURT), rowFor(COURT2, [11])];
    await openFromToday();
    await fill();
    await act(async () => within(within(sheet()).getByTestId("counter-pay")).getByRole("button", { name: "Cash" }).click());
    const fromSheet = bookingPosts()[1];
    const { attemptKey: counterKey, ...counterRest } = fromCounter;
    const { attemptKey: sheetKey, ...sheetRest } = fromSheet;
    expect(sheetRest).toEqual(counterRest);
    expect(sheetRest).toMatchObject({ courtId: 1, sport: "badminton", date: DAY, start: 600, end: 660, paidAtCounter: "cash", expectedTotal: 1500, weeks: 1 });
    expect(typeof sheetKey).toBe("string");
    expect(sheetKey).not.toBe(counterKey);
  });

  it("books unpaid with its own button, sending no method", async () => {
    await openFromToday();
    await fill();
    await act(async () => within(sheet()).getByRole("button", { name: "Book unpaid · RM15" }).click());
    expect(bookingPosts()).toHaveLength(1);
    expect(bookingPosts()[0].paidAtCounter).toBeUndefined();
  });

  it("books nothing on Enter (or a phone's Go) in a field: booking unpaid is its own button, pressed on purpose", async () => {
    await openFromToday();
    await fill();
    const name = within(sheet()).getByLabelText("Name");
    await act(async () => {
      fireEvent.keyDown(name, { key: "Enter", code: "Enter" });
      // What the browser does on Enter in a field of a form: submits it.
      fireEvent.submit(sheet());
    });
    expect(bookingPosts()).toHaveLength(0);
    expect(within(sheet()).getByRole("button", { name: "Book unpaid · RM15" }).getAttribute("type")).toBe("button");
    // The form has no submit button left for Enter to press.
    expect(sheet().querySelector('button[type="submit"]')).toBeNull();
    await act(async () => within(sheet()).getByRole("button", { name: "Book unpaid · RM15" }).click());
    expect(bookingPosts()).toHaveLength(1);
  });

  it("says a refusal as the form's error, keeps what was typed, and books at the time pressed next", async () => {
    bookingAnswers = [{ ok: false, body: { error: "Court 1 is kept for a tournament at that time." } }];
    await openFromToday();
    await fill();
    await act(async () => within(within(sheet()).getByTestId("counter-pay")).getByRole("button", { name: "QR / e-wallet" }).click());
    const alert = within(sheet()).getByRole("alert");
    expect(alert.textContent).toBe("Court 1 is kept for a tournament at that time.");
    expect(alert.id).toMatch(/-error$/);
    // Read once, as the alert: not said again through the announcer (tests/announce-staff.test.ts lists why).
    await act(async () => {});
    expect(document.getElementById(ANNOUNCER_ID)!.textContent).not.toContain("kept for a tournament");
    expect(screen.getByTestId("walk-in-sheet")).toBeTruthy();
    expect((within(sheet()).getByLabelText("Name") as HTMLInputElement).value).toBe("Walk In");
    expect((within(sheet()).getByLabelText("Phone") as HTMLInputElement).value).toBe("0123456789");
    const first = bookingPosts()[0];
    // Another free time is a new attempt, with a key of its own.
    await act(async () => within(sheet()).getByRole("button", { name: "11:00 AM" }).click());
    await priced();
    await act(async () => within(within(sheet()).getByTestId("counter-pay")).getByRole("button", { name: "QR / e-wallet" }).click());
    const second = bookingPosts()[1];
    expect(second).toMatchObject({ start: 660, end: 720, paidAtCounter: "qr", name: "Walk In" });
    expect(second.attemptKey).not.toBe(first.attemptKey);
  });

  it("sends the same attempt again when no answer came back, so it never books twice", async () => {
    bookingAnswers = ["lost"];
    await openFromToday();
    await fill();
    await act(async () => within(within(sheet()).getByTestId("counter-pay")).getByRole("button", { name: "Cash" }).click());
    expect(screen.getByTestId("walk-in-not-reached").getAttribute("role")).toBe("alert");
    await act(async () => within(screen.getByTestId("walk-in-not-reached")).getByRole("button", { name: "Try again" }).click());
    const [lost, again] = bookingPosts();
    expect(again.attemptKey).toBe(lost.attemptKey);
    expect(again.paidAtCounter).toBe("cash");
  });

  it("says what it booked, checks them in where asked, and the day list shows the booking picked out", async () => {
    await openFromToday();
    await fill();
    await act(async () => within(sheet()).getByLabelText("Check them in now").click());
    await act(async () => within(within(sheet()).getByTestId("counter-pay")).getByRole("button", { name: "Cash" }).click());
    await act(async () => {});
    expect(calls.find((c) => c.url === "/api/admin/check-in")?.body).toEqual({ code: "MS-WALKIN" });
    expect(screen.queryByTestId("walk-in-sheet")).toBeNull();
    const said = "Booked MS-WALKIN: Court 1 at 10:00 AM, paid (Cash). Checked in.";
    expect(shown(said)).toBe(true);
    await waitFor(() => expect(document.getElementById(ANNOUNCER_ID)!.textContent).toBe(said));
    // The day read again, the new booking in it and picked out.
    expect(calls.filter((c) => c.url.startsWith("/api/admin/bookings?date=")).length).toBeGreaterThanOrEqual(2);
    const row = [...screen.getByRole("table").querySelectorAll("tbody tr")].find((r) => r.textContent?.includes("MS-WALKIN")) as HTMLElement;
    expect(row.textContent).toContain("Walk In");
    expect(row.getAttribute("data-found")).toBe("true");
    expect(new URLSearchParams(window.location.search).get("found")).toBe("MS-WALKIN");
  });

  it("says why a check-in asked for did not go, the booking made", async () => {
    checkInAnswer = { ok: false, body: { error: "Check-in opens 30 minutes before the start." } };
    await openFromToday();
    await fill();
    await act(async () => within(sheet()).getByLabelText("Check them in now").click());
    await act(async () => within(within(sheet()).getByTestId("counter-pay")).getByRole("button", { name: "Cash" }).click());
    expect(shown("Booked MS-WALKIN: Court 1 at 10:00 AM, paid (Cash). Not checked in: Check-in opens 30 minutes before the start.")).toBe(true);
  });

  it("offers the venue's own customer on the number typed, filled in only when tapped", async () => {
    known = [{ name: "Siti Regular", phone: "0123456789", email: "siti@example.test", lastDate: "2026-11-14", broughtAcross: false, note: null, strikes: null, waiverSigned: true }];
    await openFromToday();
    await act(async () => void fireEvent.change(within(sheet()).getByLabelText("Phone"), { target: { value: "0123456789" } }));
    await act(async () => void (await new Promise((r) => setTimeout(r, 400))));
    expect(calls.some((c) => c.url === "/api/admin/customer-lookup?venueId=1" && c.phone === "0123456789")).toBe(true);
    expect((within(sheet()).getByLabelText("Name") as HTMLInputElement).value).toBe("");
    await act(async () => within(screen.getByTestId("counter-lookup")).getByRole("button", { name: "Use" }).click());
    expect((within(sheet()).getByLabelText("Name") as HTMLInputElement).value).toBe("Siti Regular");
    expect((within(sheet()).getByLabelText("Email (optional)") as HTMLInputElement).value).toBe("siti@example.test");
  });

  it("opens the venue's full booking form at the court, time and length picked, for what only it does, with nobody's details in its address", async () => {
    await openFromToday();
    await fill();
    expect(within(sheet()).getByText("Full booking form").closest("a")!.getAttribute("href")).toBe(`/venue/1?court=1&date=${DAY}&start=600&minutes=60&sport=badminton&desk=1`);
  });
});
