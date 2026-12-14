// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import BookingBoard from "../../src/components/BookingBoard";
import { counterNavigation } from "../../src/components/CounterDesk";
import { LanguageProvider } from "../../src/components/Language";

/**
 * A walk-in in one screen (docs/features/venue-operations.md#a-walk-in-at-the-counter): opened
 * from the day list (`desk=1`), the counter form takes the number first and offers the venue's
 * own customer on it to fill in with one tap; books paid by the method pressed (none assumed) or
 * unpaid; checks them in where asked; and goes back to the day list with the new booking picked out.
 */

const DAY = "2026-11-21";
const COURT = { id: 1, venueId: 1, name: "Court 1", sport: "badminton" as const, offPeakRate: 15, peakRate: 15, capacity: 1 };
const POLICY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 120, lengths: null, defaultLength: 60, noticeMinutes: 0 };
const HOURS = [10, 11, 12];
const row = {
  court: COURT,
  grid: 60,
  unit: 1,
  policy: POLICY,
  slots: HOURS.map((hour) => ({ minute: hour * 60, hour, available: true, rate: 15, booked: 0, capacity: 1, blocked: false, className: null })),
  starts: HOURS.map((h) => ({ minute: h * 60, maxLength: 60 })),
};
const BOOKED = { code: "MS-WALKIN", date: DAY, startHour: 10, endHour: 11, startMin: 600, endMin: 660, totalPrice: 15, paymentStatus: "paid", courtId: 1, groupCode: null, participantName: null };

let calls: { url: string; method: string; body?: Record<string, unknown>; phone?: string }[] = [];
let checkInAnswer: { ok: boolean; body: unknown } = { ok: true, body: {} };
let known: unknown[] = [];

beforeEach(() => {
  calls = [];
  known = [];
  checkInAnswer = { ok: true, body: { booking: BOOKED } };
  // The venue's morning: the cells at ten and after are still to come.
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-11-21T01:00:00Z"));
  window.history.replaceState(null, "", "/venue/1?date=2026-11-21&desk=1");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string; headers?: Record<string, string> }) => {
      const u = String(url);
      const method = init?.method ?? "GET";
      const phone = init?.headers?.["X-Booking-Phone"];
      calls.push({ url: u, method, ...(init?.body ? { body: JSON.parse(init.body) } : {}), ...(phone ? { phone: decodeURIComponent(phone) } : {}) });
      if (u.includes("/api/availability"))
        return { ok: true, json: async () => ({ availability: [row], closure: null, memberRates: false, atCounter: true, mayOverride: false, timeZone: "Asia/Kuala_Lumpur" }) };
      if (u.includes("/api/quote")) return { ok: true, json: async () => ({ total: 15, court: 15, fees: 0, billedMinutes: 60, allowed: true, others: [] }) };
      if (u.includes("/api/auth/me")) return { ok: true, json: async () => ({ user: null }) };
      if (u.startsWith("/api/admin/customer-lookup")) return { ok: true, json: async () => ({ customers: known }) };
      if (u === "/api/admin/check-in") return { ok: checkInAnswer.ok, json: async () => checkInAnswer.body };
      if (u === "/api/bookings" && method === "POST")
        return {
          ok: true,
          json: async () => ({ booking: BOOKED, bookings: [BOOKED], skipped: [], seriesCode: null, court: COURT, venue: { name: "Arena", area: "KL", timeZone: "Asia/Kuala_Lumpur" } }),
        };
      return { ok: true, json: async () => ({}) };
    })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openForm() {
  await act(async () => {
    render(
      <LanguageProvider locale="en">
        <BookingBoard venueId={1} sports={["badminton"]} dates={[DAY]} />
      </LanguageProvider>
    );
  });
  await act(async () => within(screen.getByRole("table")).getAllByRole("button")[0].click());
  await act(async () => void (await new Promise((r) => setTimeout(r, 260))));
}

async function fill(name = "Walk In", phone = "0123456789") {
  await act(async () => void fireEvent.change(screen.getByLabelText(/^Phone/), { target: { value: phone } }));
  await act(async () => void fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: name } }));
}

const bookings = () => calls.filter((c) => c.url === "/api/bookings" && c.method === "POST").map((c) => c.body!);

describe("a walk-in booked at the counter", () => {
  it("asks for the number first, and books paid by the method pressed, never one assumed", async () => {
    const go = vi.spyOn(counterNavigation, "to").mockImplementation(() => undefined);
    await openForm();
    const fields = [...screen.getByTestId("booking-form").querySelectorAll("input[type=tel], input[minlength]")];
    expect((fields[0] as HTMLInputElement).type).toBe("tel");
    const pay = screen.getByTestId("counter-pay");
    for (const m of ["Cash", "QR / e-wallet", "Bank transfer", "Card terminal"]) expect(within(pay).getByRole("button", { name: m })).toBeTruthy();
    await fill();
    await act(async () => within(pay).getByRole("button", { name: "QR / e-wallet" }).click());
    expect(bookings()).toHaveLength(1);
    expect(bookings()[0]).toMatchObject({ paidAtCounter: "qr", name: "Walk In", phone: "0123456789" });
    // Back to the day list on its day, the new booking picked out.
    expect(go).toHaveBeenCalledWith("/admin?tab=bookings&date=2026-11-21&found=MS-WALKIN");
  });

  it("books unpaid with the form's own button, with no method sent", async () => {
    vi.spyOn(counterNavigation, "to").mockImplementation(() => undefined);
    await openForm();
    await fill();
    await act(async () => void fireEvent.submit(screen.getByRole("button", { name: /^Book unpaid/ }).closest("form")!));
    expect(bookings()).toHaveLength(1);
    expect(bookings()[0].paidAtCounter).toBeUndefined();
  });

  it("checks them in as it books where asked, and goes back to the day list", async () => {
    const go = vi.spyOn(counterNavigation, "to").mockImplementation(() => undefined);
    await openForm();
    await fill();
    await act(async () => screen.getByLabelText("Check them in now").click());
    await act(async () => within(screen.getByTestId("counter-pay")).getByRole("button", { name: "Cash" }).click());
    const checkIn = calls.find((c) => c.url === "/api/admin/check-in");
    expect(checkIn?.body).toEqual({ code: "MS-WALKIN" });
    expect(go).toHaveBeenCalledWith("/admin?tab=bookings&date=2026-11-21&found=MS-WALKIN");
  });

  it("stays to say why a check-in asked for did not go, with the way to the day list", async () => {
    const go = vi.spyOn(counterNavigation, "to").mockImplementation(() => undefined);
    checkInAnswer = { ok: false, body: { error: "Check-in opens 30 minutes before the start." } };
    await openForm();
    await fill();
    await act(async () => screen.getByLabelText("Check them in now").click());
    await act(async () => within(screen.getByTestId("counter-pay")).getByRole("button", { name: "Cash" }).click());
    expect(go).not.toHaveBeenCalled();
    const done = screen.getByTestId("counter-done");
    expect(done.textContent).toContain("Booked, but not checked in: Check-in opens 30 minutes before the start.");
    expect(within(done).getByText("Open in the day list").getAttribute("href")).toBe("/admin?tab=bookings&date=2026-11-21&found=MS-WALKIN");
  });
});

describe("finding a regular by number", () => {
  it("offers the venue's own customer on the number typed, and fills the form only when tapped", async () => {
    known = [{ name: "Siti Aminah", phone: "0123456789", email: "siti@example.test", lastDate: "2026-11-14", note: "Prefers court 1", strikes: { count: 1, limit: 3 }, waiverSigned: false }];
    await openForm();
    // Fewer than six digits: nothing asked.
    await act(async () => void fireEvent.change(screen.getByLabelText(/^Phone/), { target: { value: "01234" } }));
    await act(async () => void (await new Promise((r) => setTimeout(r, 400))));
    expect(calls.some((c) => c.url.startsWith("/api/admin/customer-lookup"))).toBe(false);
    await act(async () => void fireEvent.change(screen.getByLabelText(/^Phone/), { target: { value: "0123456" } }));
    await act(async () => void (await new Promise((r) => setTimeout(r, 400))));
    // The number in its header, never the address (B153).
    expect(calls.filter((c) => c.url.startsWith("/api/admin/customer-lookup")).map((c) => [c.url, c.phone])).toEqual([["/api/admin/customer-lookup?venueId=1", "0123456"]]);
    const offer = screen.getByTestId("counter-lookup");
    expect(offer.textContent).toContain("Siti Aminah");
    expect(offer.textContent).toContain("Note: Prefers court 1");
    expect(offer.textContent).toContain("1 of 3 strikes");
    expect(offer.textContent).toContain("waiver not agreed yet");
    // Not filled in by itself.
    expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe("");
    await act(async () => within(offer).getByRole("button", { name: "Use" }).click());
    expect((screen.getByLabelText(/^Name/) as HTMLInputElement).value).toBe("Siti Aminah");
    expect((screen.getByLabelText(/^Phone/) as HTMLInputElement).value).toBe("0123456789");
    expect((screen.getByPlaceholderText("you@example.com") as HTMLInputElement).value).toBe("siti@example.test");
  });
});
