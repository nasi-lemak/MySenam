// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { BookingsTab } from "../../src/components/admin/BookingsTab";

/**
 * Hire kit at the desk (docs/features/venue-operations.md#equipment-hire-and-deposits): a deposit for each item hired, offered when the
 * kit is handed over; *Kit still out*, the kit handed over and not yet back from any day, *Overdue* past the booking's end, each taken
 * back from the list; and the booking's own kit chip saying *overdue*.
 */

const base = {
  groupCode: null,
  venueId: 1,
  venueName: "Lake Hub",
  sport: "kayak",
  date: "2026-11-22",
  email: null,
  status: "confirmed",
  checkedOutAt: null,
  noShow: false,
  priorNoShows: 0,
  classId: null,
  people: [],
  sharesPaid: 0,
  seriesCode: null,
};
const PAST = "2026-11-21T05:00:00.000Z";
const LATER = "2099-01-01T05:00:00.000Z";
const hire = (over: Record<string, unknown>) => ({
  id: 1, bookingId: 1, bookingCode: "MS-OLD001", courtId: 1, courtName: "Single kayak", venueId: 1, name: "Yesterday Yusof", phone: "0175550001",
  deposit: 100, depositVia: "cash", depositViaStated: null, takenAt: "2026-11-21T03:00:00Z", returnedAt: null, withheld: null, condition: null, note: null,
  items: 2, dueAt: PAST, ...over,
});
const yesterdays = hire({});
const todays = hire({ id: 2, bookingId: 2, bookingCode: "MS-NOW002", name: "Today Tan", participantName: "Tan Junior", items: 1, deposit: 50, dueAt: LATER, courtName: "Double kayak" });
const overdueToday = hire({ id: 3, bookingId: 3, bookingCode: "MS-LATE03", name: "Late Lim", items: 1, deposit: 40, dueAt: PAST, courtName: "Paddleboard" });

const toHandOver = { ...base, id: 4, code: "MS-THREE4", courtId: 1, courtName: "Single kayak", startHour: 10, endHour: 11, name: "Group Goh", phone: "0175550004", totalPrice: 60, paymentStatus: "paid", checkedInAt: null, courtDeposit: 50, hireItems: 3, depositExpected: 150, hire: null, players: 3 };
const lateRow = { ...base, id: 3, code: "MS-LATE03", courtId: 3, courtName: "Paddleboard", startHour: 9, endHour: 10, name: "Late Lim", phone: "0175550003", totalPrice: 20, paymentStatus: "paid", checkedInAt: "2026-11-22T01:00:00Z", courtDeposit: 40, hireItems: 1, depositExpected: 40, hire: overdueToday };

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    const key = `${init?.method ?? "GET"} ${url.split("?")[0]}`;
    if (key === "GET /api/admin/hire") return { ok: true, json: async () => ({ hires: [], deductions: [] }) };
    if (key === "POST /api/admin/hire") return { ok: true, json: async () => ({ hire: { ...yesterdays, returnedAt: "2026-11-22T04:00:00Z", withheld: 0, condition: "ok" } }) };
    return {
      ok: true,
      json: async () => ({ bookings: [toHandOver, lateRow], payouts: [], owed: [], feesOwed: [], kitOut: [yesterdays, overdueToday, todays], revenue: 80, collected: 80, outstanding: 0 }),
    };
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const posts = () => fetchMock.mock.calls.filter((c) => c[1]?.method === "POST" && String(c[0]).startsWith("/api/admin/hire")).map((c) => JSON.parse(c[1].body));

async function show() {
  render(<BookingsTab venues={[{ id: 1, name: "Lake Hub" }]} />);
  await act(async () => {});
}

describe("a deposit for each item hired, at the desk", () => {
  it("offers the resource's deposit for each item on the booking, says so, and holds what staff confirm", async () => {
    await show();
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "hand out" })[0]);
    });
    expect(screen.getByTestId("deposit-per-item").textContent).toBe("RM50 for each of 3 hired: RM150");
    const amount = screen.getByLabelText("Deposit held (RM)") as HTMLInputElement;
    expect(amount.value).toBe("150");
    fireEvent.change(screen.getByLabelText("Held as"), { target: { value: "cash" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Hand over" }));
    });
    expect(posts()).toEqual([{ code: "MS-THREE4", action: "take", deposit: 150, via: "cash" }]);
  });
});

describe("kit still out", () => {
  it("lists kit out from any day with who, what and how many, when it is due back, and Overdue once that has passed", async () => {
    await show();
    const box = screen.getByTestId("kit-still-out");
    expect(within(box).getByRole("heading").textContent).toContain("Kit still out");
    const rows = within(box).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain("Yesterday Yusof");
    expect(rows[0].textContent).toContain("Single kayak × 2");
    expect(rows[0].textContent).toContain("Due back");
    expect(rows[0].textContent).toContain("Overdue");
    expect(rows[0].textContent).toContain("RM100 held");
    // Not yet due: no mark; somebody else's kit says whose it is.
    expect(rows[2].textContent).toContain("Today Tan");
    expect(rows[2].textContent).toContain("for Tan Junior");
    expect(rows[2].textContent).toContain("Double kayak");
    expect(rows[2].textContent).not.toContain("×");
    expect(rows[2].textContent).not.toContain("Overdue");
  });

  it("opens the return of yesterday's kit from the list and settles it on its own booking", async () => {
    await show();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Take back Single kayak on MS-OLD001" }));
    });
    expect(screen.getByText("Take Single kayak back in on MS-OLD001")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Take back" }));
    });
    expect(posts()).toEqual([expect.objectContaining({ code: "MS-OLD001", action: "return", condition: "ok" })]);
  });

  it("marks the booking's own kit chip overdue once its time has passed", async () => {
    await show();
    expect(screen.getAllByRole("button", { name: "overdue · RM40" }).length).toBeGreaterThan(0);
  });
});

describe("the hand-over and take-back panels", () => {
  it("open in view with the focus in them, wherever the button pressed was, and close on Escape (OPS-5)", async () => {
    Element.prototype.scrollIntoView = vi.fn();
    await show();
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: "hand out" })[0]);
    });
    const take = screen.getByRole("region", { name: "Hand Single kayak over on MS-THREE4" });
    expect(document.activeElement).toBe(take);
    expect(take.scrollIntoView).toHaveBeenCalled();
    await act(async () => fireEvent.keyDown(take, { key: "Escape" }));
    expect(screen.queryByRole("region", { name: "Hand Single kayak over on MS-THREE4" })).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Take back Single kayak on MS-OLD001" }));
    });
    const back = screen.getByRole("region", { name: "Take Single kayak back in on MS-OLD001" });
    expect(document.activeElement).toBe(back);
    expect(back.scrollIntoView).toHaveBeenCalled();
    await act(async () => fireEvent.keyDown(back, { key: "Escape" }));
    expect(screen.queryByRole("region", { name: "Take Single kayak back in on MS-OLD001" })).toBeNull();
  });
});
