// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { ReportsTab, WeekGrid } from "../../src/components/admin/ReportsTab";
import { AllBranchesReport } from "../../src/components/admin/AllBranchesReport";
import { OutstandingPayments } from "../../src/components/admin/OutstandingPayments";
import { formatHour } from "../../src/lib/time";

/**
 * The answer-first Reports (docs/features/reporting.md#the-answer-first-sentences, ADR 0108): each section's sentence reads
 * in its summary while the section is folded; what is still owed counts only the bookings with a balance; the
 * outstanding list hides those with nothing left to pay until asked; hours past midnight say "+1" in the chart and its
 * table (B186); the download line writes its dates in words.
 */

const split = (soldHours: number, sellableHours: number) => ({ soldHours, sellableHours, percent: sellableHours ? soldHours / sellableHours : 0 });
const owed = (id: number, date: string, owing: number, price = 20) => ({ id, code: `MS-${id}`, date, startMin: 1140, courtId: 3, courtName: "Court 1", name: `Player ${id}`, price, owing });

function body() {
  return {
    report: {
      venueId: 1,
      venueName: "Arena",
      from: "2026-10-01",
      to: "2026-10-30",
      days: 30,
      closedDays: 0,
      // Four standing bookings not paid in full: one owes RM15, three owe nothing (given free, or paid down by a deposit).
      bookings: { confirmed: 6, cancelled: 2, noShows: 1, hours: 6, cancelledBy: { staff: 1, customer: 1 }, held: { bookings: 0, value: 0, hours: 0 } },
      revenue: { expected: 135, collected: 120, outstanding: 15, owingBookings: 1, lateKept: 0, adjusted: 0, passPaid: { bookings: 0, value: 0 }, tax: null },
      outstandingBookings: [owed(11, "2026-10-04", 15), owed(12, "2026-10-05", 0, 0), owed(13, "2026-10-06", 0), owed(14, "2026-10-07", 0)],
      testTakings: { bookings: 0, collected: 0 },
      collectedBy: [],
      counterSales: { sales: 0, total: 0 },
      utilisation: { courts: split(6, 100), shared: split(0, 0), revenuePerHour: 0 },
      bySport: [],
      byCourt: [],
      byMonth: [],
      // 11 PM, and 1 AM the morning after: the day's own hours run on past midnight.
      byHour: [
        { hour: 23, hours: 2 },
        { hour: 25, hours: 3 },
      ],
      byWeekdayHour: [{ weekday: 1, hour: 19, bookedHours: 6, openHours: 100 }],
      // Every confirmed booking by where it came from, as the report gives them.
      bySource: [
        { channel: "venue_link", bookings: 2, expected: 40, collected: 40 },
        { channel: "counter", bookings: 4, expected: 95, collected: 80 },
      ],
      liabilities: {
        passEntriesUnspent: 0,
        passesLive: 0,
        membershipsActive: 0,
        membershipsExpiringSoon: 0,
        owed: { storedCredit: null, giftVouchers: 0, giftVouchersLapsed: 0, bookingDeposits: 0, hireDeposits: 0, refunds: 0, passValue: 0, total: 0 },
      },
    },
    previous: { from: "2026-09-01", to: "2026-09-30", collected: 100, outstanding: 30, howFull: split(5, 100), cancelledNoShows: 5 },
    wallet: null,
  };
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () => (url.startsWith("/api/admin/reports?") ? body() : url.startsWith("/api/admin/activity?") ? { actions: [] } : {}),
    }))
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function open() {
  render(<ReportsTab venues={[{ id: 1, name: "Arena", timeZone: "Asia/Kuala_Lumpur" }] as never} />);
  await act(async () => {});
}

describe("the answer-first sections", () => {
  it("read each section's sentence in its summary while it is folded", async () => {
    await open();
    for (const id of ["report-finance", "report-capacity", "report-demand", "report-programmes"]) {
      const section = screen.getByTestId(id) as HTMLDetailsElement;
      expect(section.open, id).toBe(false);
      const answer = within(section.querySelector("summary")!).getByTestId(`${id}-answer`);
      expect(answer.textContent!.length, id).toBeGreaterThan(20);
    }
    expect(screen.getByTestId("report-finance-answer").textContent).toBe("Collected revenue rose 20% on the previous 30 days: RM120 against RM100.");
    expect(screen.getByTestId("report-capacity-answer").textContent).toBe("Weekday evenings had the most unused court-floor hours: 94 of 100 sellable.");
    expect(screen.getByTestId("report-demand-answer").textContent).toBe("At the counter brought the most bookings: 4 of 6.");
    expect(screen.getByTestId("report-programmes-answer").textContent).toBe("No classes, lessons or competitions in this period.");
    // Administration is a set of tools, not a measure: no sentence.
    expect(screen.queryByTestId("report-administration-answer")).toBeNull();
  });

  it("counts only the bookings with a balance in what is still owed", async () => {
    await open();
    expect(screen.getByTestId("owing-bookings").textContent).toBe("across 1 booking");
  });

  it("writes the download line's dates in words", async () => {
    await open();
    // The line itself; the printed summary beside it keeps the period's ISO dates, as the files do.
    const line = document.querySelector("#report-downloads > span")!.textContent!;
    expect(line).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(line).toMatch(/Download for your accountant \(\d{1,2} [A-Z][a-z]{2} 2026 to \d{1,2} [A-Z][a-z]{2} 2026\):/);
  });

  it("marks hours past midnight +1 in the chart and its table, with the note saying what it means (B186)", async () => {
    await open();
    const late = `${formatHour(1, "en")} +1`;
    const section = screen.getByTestId("report-capacity");
    // The hour chart's table of values (the week grid's is the other table in the section).
    const table = [...section.querySelectorAll("table")].find((x) => x.querySelector("thead")?.textContent?.startsWith("Hour"))!;
    expect(within(table).getByRole("rowheader", { name: late })).toBeTruthy();
    expect(within(table).getByRole("rowheader", { name: formatHour(23, "en") })).toBeTruthy();
    expect(section.querySelector(`[title^="${late}"]`)).not.toBeNull();
    expect(within(section).getByTestId("plus-one-note").textContent).toMatch(/^\+1: past midnight/);
  });
});

describe("the outstanding payments", () => {
  it("hide the bookings with nothing left to pay until asked, and hide them again", async () => {
    await open();
    const list = screen.getByTestId("outstanding-payments");
    expect(within(list).getAllByTestId("outstanding-row")).toHaveLength(1);
    expect(within(list).getByTestId("outstanding-answer").textContent).toBe("1 booking already played needs payment follow-up: RM15.");
    const toggle = within(list).getByRole("button", { name: "Also show 3 bookings with nothing left to pay" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(within(list).getAllByTestId("outstanding-row")).toHaveLength(4);
    const hide = within(list).getByRole("button", { name: "Hide bookings with nothing left to pay" });
    expect(hide.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(hide);
    expect(within(list).getAllByTestId("outstanding-row")).toHaveLength(1);
  });

  it("offer no toggle when every booking listed owes something, and say so when nothing is owed", () => {
    const { unmount } = render(<OutstandingPayments bookings={[owed(1, "2026-10-04", 5)]} venueId={1} today="2026-10-10" />);
    expect(screen.queryByRole("button")).toBeNull();
    unmount();
    render(<OutstandingPayments bookings={[owed(2, "2026-10-04", 0)]} venueId={1} today="2026-10-10" />);
    expect(screen.getByTestId("outstanding-answer").textContent).toBe("Nothing is owed on the bookings in this period.");
    expect(screen.queryAllByTestId("outstanding-row")).toHaveLength(0);
  });
});

describe("the week grid past midnight", () => {
  it("labels a 1 AM row +1, as the hour chart does (B186)", () => {
    render(<WeekGrid cells={[{ weekday: 1, hour: 25, bookedHours: 1, openHours: 2 }]} />);
    expect(screen.getByRole("button", { name: new RegExp(`${formatHour(1, "en")} \\+1`) })).toBeTruthy();
    expect(screen.getByText(/^\+1: past midnight/)).toBeTruthy();
  });
});

describe("all branches", () => {
  it("read their sentences in the folded summaries", async () => {
    const column = (venueId: number, venueName: string, confirmed: number, collected: number) => {
      const r = body().report;
      return { ...r, venueId, venueName, bookings: { ...r.bookings, confirmed }, revenue: { ...r.revenue, collected } };
    };
    const business = {
      business: { id: 7, name: "Seri Sports" },
      from: "2026-10-01",
      to: "2026-10-30",
      currency: "MYR",
      branches: [
        { report: column(1, "Arena", 6, 120), previous: null },
        { report: column(2, "Rawang", 9, 120), previous: null },
      ],
      total: { ...column(0, "", 15, 240), previous: { from: "2026-09-01", to: "2026-09-30", collected: 200, outstanding: 60, howFull: split(10, 200), cancelledNoShows: 10 } },
      storedCredit: null,
    };
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ report: business }) })));
    render(<AllBranchesReport businessId={7} from="2026-10-01" to="2026-10-30" grid={() => null} trend={() => null} />);
    await act(async () => {});
    for (const id of ["report-branch-details", "report-branch-analysis"]) expect((screen.getByTestId(id) as HTMLDetailsElement).open, id).toBe(false);
    expect(screen.getByTestId("report-branch-analysis-answer").textContent).toBe("Rawang had the most bookings: 9 of 15.");
    expect(screen.getByTestId("report-branch-details-answer").textContent).toBe("Collected revenue rose 20% on the previous 30 days: RM240 against RM200.");
  });
});
