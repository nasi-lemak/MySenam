// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { BookingsTab } from "../../src/components/admin/BookingsTab";
import { clearToday, reportToday } from "../../src/components/admin/today-signals";
import { SetupChecklist } from "../../src/components/admin/SetupChecklist";
import { TodayOverview } from "../../src/components/admin/TodayOverview";

/**
 * *Today* at the top of the day list (OPS-1, OPS-2, OPS-5, OPS-11; docs/features/venue-operations.md#today): what
 * needs a decision (told by the panels that read it), what needs doing now (from the day list's own answer), the day
 * in numbers, each line going to its rows, and "Nothing needs you" with nothing waiting. A booking's move, change and
 * cancel panels open in view with the focus in them; a payment, check-in or no-show says it is being recorded until
 * the server answers. A live venue's set-up checklist is one line.
 */

const HOUR = 3_600_000;
const iso = (offset: number) => new Date(Date.now() + offset).toISOString();
const base = {
  seriesCode: null,
  groupCode: null,
  venueId: 1,
  venueName: "Arena MySenam",
  courtDeposit: 0,
  sport: "badminton",
  email: null,
  status: "confirmed",
  checkedOutAt: null,
  noShow: false,
  priorNoShows: 0,
  hire: null,
  classId: null,
  people: [],
  sharesPaid: 0,
  courtId: 1,
  courtName: "Court 1",
  phone: "0123334444",
  totalPrice: 20,
  startHour: 18,
  endHour: 19,
  startMin: 1080,
  endMin: 1140,
};
const soon = { ...base, id: 1, code: "MS-SOON01", name: "Ali Hassan", paymentStatus: "unpaid", checkedInAt: null, startsAt: iso(HOUR), endsAt: iso(2 * HOUR) };
const late = { ...base, id: 2, code: "MS-LATE01", name: "Mei Ling", paymentStatus: "paid", paidVia: "cash", checkedInAt: null, startsAt: iso(-HOUR / 2), endsAt: iso(HOUR / 2) };
const later = { ...base, id: 3, code: "MS-LATER1", name: "Raj", paymentStatus: "unpaid", checkedInAt: null, startsAt: iso(5 * HOUR), endsAt: iso(6 * HOUR) };

let day: { bookings: object[]; owed: object[] };
let fetchMock: ReturnType<typeof vi.fn>;
let answers: Record<string, unknown>;
/** A request held until the test lets it go. */
let held: { key: string; release: () => void } | null;

beforeEach(() => {
  clearToday();
  window.history.replaceState(null, "", "/admin?tab=bookings");
  day = { bookings: [soon, late, later], owed: [] };
  answers = {};
  held = null;
  fetchMock = vi.fn(async (url: string, init?: { method?: string }) => {
    const key = `${init?.method ?? "GET"} ${url.split("?")[0]}`;
    const reply = (body: unknown) => ({ ok: true, status: 200, clone() { return this; }, json: async () => body });
    if (held && key === held.key) await new Promise<void>((r) => (held!.release = r));
    if (key in answers) return reply(answers[key]);
    if (key === "GET /api/admin/bookings") return reply({ ...day, payouts: [], revenue: 60, collected: 20, outstanding: 40 });
    return reply({});
  });
  vi.stubGlobal("fetch", fetchMock);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function show() {
  render(<BookingsTab venues={[{ id: 1, name: "Arena MySenam" }]} />);
  await act(async () => {});
}

describe("Today", () => {
  it("lists what needs doing now, each line picking its booking out in the list", async () => {
    await show();
    const now = screen.getByTestId("today-now");
    expect(now.textContent).toContain("1 unpaid booking starting within 2 hours");
    expect(now.textContent).toContain("MS-SOON01 · Court 1");
    expect(now.textContent).toContain("1 booking started with nobody checked in");
    expect(now.textContent).toContain("MS-LATE01");
    // Five hours away is not now.
    expect(now.textContent).not.toContain("MS-LATER1");
    await act(async () => within(now).getByText(/MS-SOON01/).click());
    expect(new URLSearchParams(window.location.search).get("found")).toBe("MS-SOON01");
    // The day in numbers, from the day list's own answer.
    expect(screen.getByTestId("today-numbers").textContent).toContain("RM40");
  });

  it("says what is still due on an unpaid booking, not its whole price, as the day list's chip does", async () => {
    day = { bookings: [{ ...soon, sharesPaid: 5 }, late, later], owed: [] };
    await show();
    const now = screen.getByTestId("today-now");
    expect(now.textContent).toContain("MS-SOON01 · Court 1 · 6:00 PM · RM15");
    expect(now.textContent).not.toContain("RM20");
  });

  it("makes \"and n more\" narrow the day list to what that line counts, every court and venue, with the list brought into view", async () => {
    const unpaidSoon = Array.from({ length: 7 }, (_, i) => ({ ...soon, id: 10 + i, code: `MS-SOON1${i}`, checkedInAt: iso(-HOUR) }));
    day = { bookings: [...unpaidSoon, late, later], owed: [] };
    await show();
    const more = screen.getByTestId("today-more-unpaid");
    expect(more.tagName).toBe("BUTTON");
    expect(more.textContent).toBe("and 2 more: show them in the list");
    const filters = screen.getByTestId("day-filters");
    const [onlyUnpaid, onlyNotIn] = within(filters).getAllByRole("checkbox") as HTMLInputElement[];
    // Another filter on before: the line's own replaces it.
    await act(async () => fireEvent.click(onlyNotIn));
    expect(onlyNotIn.checked).toBe(true);
    (filters.scrollIntoView as ReturnType<typeof vi.fn>).mockClear();
    await act(async () => fireEvent.click(more));
    expect(onlyUnpaid.checked).toBe(true);
    expect(onlyNotIn.checked).toBe(false);
    expect(filters.scrollIntoView).toHaveBeenCalled();
    expect(document.activeElement).toBe(filters);
    // The list shows the seven unpaid, and not the paid booking.
    const rows = [...screen.getByRole("table").querySelectorAll("tbody tr")].map((r) => r.textContent ?? "");
    expect(rows.filter((r) => r.includes("MS-SOON1"))).toHaveLength(7);
    expect(rows.some((r) => r.includes("MS-LATE01"))).toBe(false);
  });

  it("lists what the panels say needs a decision, and takes the focus to its rows", async () => {
    reportToday({ key: "approvals:1", label: "2 applications to approve", count: 2, target: "approvals-waiting-1" });
    const rows = document.createElement("div");
    rows.id = "approvals-waiting-1";
    document.body.appendChild(rows);
    try {
      await show();
      const decide = screen.getByTestId("today-decide");
      expect(decide.textContent).toContain("2 applications to approve");
      await act(async () => within(decide).getByText("2 applications to approve").click());
      expect(document.activeElement).toBe(rows);
      expect(rows.scrollIntoView).toHaveBeenCalled();
      // A panel that has nothing left takes its line back.
      await act(async () => reportToday({ key: "approvals:1", label: "", count: 0, target: "" }));
      expect(decide.textContent).not.toContain("applications to approve");
    } finally {
      rows.remove();
    }
  });

  it("counts money owed back on cancelled bookings among the decisions", async () => {
    render(<TodayOverview date="2026-12-10" bookings={[]} kitOut={[]} owedCount={2} now={Date.now()} revenue={0} collected={0} outstanding={0} onOpen={() => undefined} />);
    expect(screen.getByTestId("today-decide").textContent).toContain("2 payments owed back on cancelled bookings");
  });

  it("says nothing needs you when nothing does", async () => {
    day.bookings = [later];
    await show();
    expect(screen.getByTestId("today-nothing").textContent).toBe("Nothing needs you right now.");
  });

  it("keeps its place while the day is read, drawn as Today is drawn, so the list below does not move when it comes (B137)", async () => {
    // A day with nothing waiting: Today is a line and the day's figures, as its place is.
    day.bookings = [later];
    held = { key: "GET /api/admin/bookings", release: () => undefined };
    await show();
    const place = screen.getByTestId("today-placeholder");
    expect(place.getAttribute("aria-hidden")).toBe("true");
    // Checked by its classes and parts, not by measuring: jsdom draws no layout.
    const shape = (box: HTMLElement) => ({
      box: box.className,
      rows: [...box.children].map((c) => c.className),
      // The heading, and beside it the cash-up and walk-in buttons or their places, in one group.
      head: [...box.children[0].children].map((c) => (c.tagName === "DIV" ? [...c.children].map((b) => b.tagName === "BUTTON" || b.tagName === "SPAN") : false)),
      parts: [...box.children[1].children].map((c) => c.className),
      figures: box.querySelectorAll("dt").length + box.querySelectorAll("dd").length,
    });
    const waiting = shape(place);
    expect(waiting.head).toEqual([false, [true, true]]);
    expect(waiting.figures).toBe(8);
    await act(async () => held!.release());
    await act(async () => {});
    expect(screen.queryByTestId("today-placeholder")).toBeNull();
    expect(shape(screen.getByTestId("today-overview"))).toEqual(waiting);
  });

  it("is on today's list only, with a way back to today from another day", async () => {
    await show();
    await act(async () => fireEvent.change(screen.getByLabelText("Day to show"), { target: { value: "2026-01-02" } }));
    expect(screen.queryByTestId("today-overview")).toBeNull();
    await act(async () => screen.getByText("Back to today").click());
    expect(screen.getByTestId("today-overview")).toBeTruthy();
  });
});

describe("a booking's panels", () => {
  it("open in view with the focus in them, and close on Escape", async () => {
    answers["GET /api/admin/bookings/move"] = { courts: [{ id: 2, name: "Court 2" }] };
    await show();
    const row = [...screen.getByRole("table").querySelectorAll("tbody tr")].find((r) => r.textContent?.includes("MS-SOON01")) as HTMLElement;
    await act(async () => within(row).getByText("Move").click());
    const panel = screen.getByRole("region", { name: "Move MS-SOON01 to which court?" });
    expect(document.activeElement).toBe(panel);
    expect(panel.scrollIntoView).toHaveBeenCalled();
    await act(async () => fireEvent.keyDown(panel, { key: "Escape" }));
    expect(screen.queryByRole("region", { name: "Move MS-SOON01 to which court?" })).toBeNull();
  });
});

describe("a payment at the counter", () => {
  it("says it is being recorded until the server answers, never unpaid", async () => {
    await show();
    const row = [...screen.getByRole("table").querySelectorAll("tbody tr")].find((r) => r.textContent?.includes("MS-LATER1")) as HTMLElement;
    await act(async () => within(row).getByText("unpaid").click());
    held = { key: "POST /api/admin/payments", release: () => undefined };
    await act(async () => {
      within(row).getByText("cash").click();
    });
    const busy = within(row).getByText("Recording…");
    expect(busy.closest("button")!.disabled).toBe(true);
    expect(busy.closest("button")!.getAttribute("aria-busy")).toBe("true");
    expect(within(row).queryByText("unpaid")).toBeNull();
    await act(async () => held!.release());
    expect(within(row).queryByText("Recording…")).toBeNull();
  });
});

describe("a live venue's set-up checklist", () => {
  it("is one line with the steps left, opened on demand, and offers what the counter sells", async () => {
    answers["GET /api/admin/setup"] = { venueId: 7, courts: 2, detailsChecked: true, testBooking: false, onlinePayment: false, photos: false, facilities: false, counterSells: false, dismissed: false, complete: false };
    render(<SetupChecklist venueId={7} compact refreshKey="2" onGo={() => undefined} />);
    await act(async () => {});
    const line = screen.getByTestId("setup-line");
    expect(line.textContent).toContain("1 step to go");
    expect(line.querySelector("ol")).toBeNull();
    await act(async () => within(line).getByText("Show").click());
    expect(line.textContent).toContain("What the counter sells");
  });
});
