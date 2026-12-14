// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";

import { lastWeek, monthStart, RANGES, ReportsTab, thisWeek } from "../../src/components/admin/ReportsTab";
import { OccupancyTab } from "../../src/components/admin/OccupancyTab";

/**
 * A manager's week (docs/features/reporting.md): this week and last week (weeks start on Monday, where the venue is),
 * what changed in each figure at the top against the period before of the same length, how full each hour of the week
 * was, and the occupancy grid for any week chosen.
 */

const split = (soldHours: number, sellableHours: number) => ({ soldHours, sellableHours, percent: sellableHours ? soldHours / sellableHours : 0 });

function body(days: number, cells: unknown[] = []) {
  return {
    report: {
      venueId: 1,
      venueName: "Arena",
      from: "2026-10-20",
      to: "2026-11-18",
      days,
      closedDays: 0,
      bookings: { confirmed: 6, cancelled: 2, noShows: 1, hours: 6 },
      revenue: { expected: 150, collected: 120, outstanding: 30, lateKept: 0, adjusted: 0, passPaid: { bookings: 0, value: 0 }, tax: null },
      testTakings: { bookings: 0, collected: 0 },
      collectedBy: [],
      counterSales: { sales: 0, total: 0 },
      utilisation: { courts: split(30, 100), shared: split(0, 0), revenuePerHour: 0 },
      bySport: [],
      byCourt: [],
      byMonth: [],
      byHour: [],
      byWeekdayHour: cells,
      liabilities: {
        passEntriesUnspent: 0,
        passesLive: 0,
        membershipsActive: 0,
        membershipsExpiringSoon: 0,
        owed: { storedCredit: null, giftVouchers: 0, giftVouchersLapsed: 0, bookingDeposits: 0, hireDeposits: 0, refunds: 0, passValue: 0, total: 0 },
      },
    },
    previous: { from: "2026-09-20", to: "2026-10-19", collected: 100, outstanding: 30, howFull: split(25, 100), cancelledNoShows: 5 },
    wallet: null,
  };
}

let asked: string[] = [];
function serve(answer: unknown) {
  asked = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(url);
      return { ok: true, json: async () => (url.startsWith("/api/admin/reports?") ? answer : url.startsWith("/api/admin/activity?") ? { actions: [] } : {}) };
    })
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("this week and last week", () => {
  it("start on Monday", () => {
    // Thursday 19 November 2026.
    expect(thisWeek("2026-11-19")).toEqual({ from: "2026-11-16", to: "2026-11-19" });
    expect(lastWeek("2026-11-19")).toEqual({ from: "2026-11-09", to: "2026-11-15" });
    // A Monday is the first day of its own week; a Sunday the last.
    expect(thisWeek("2026-11-16")).toEqual({ from: "2026-11-16", to: "2026-11-16" });
    expect(lastWeek("2026-11-22")).toEqual({ from: "2026-11-09", to: "2026-11-15" });
  });

  it("are counted from the venue's own today, in its time zone", async () => {
    // 00:30 on Thursday the 19th in Kuala Lumpur is still Wednesday the 18th in New York.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-18T16:30:00Z"));
    serve(body(30));
    const venues = [
      { id: 1, name: "Arena", timeZone: "Asia/Kuala_Lumpur" },
      { id: 2, name: "Queens Court", timeZone: "America/New_York" },
    ] as never;
    render(<ReportsTab venues={venues} />);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "This week" }));
    });
    expect(asked.at(-1)).toContain("venueId=1&from=2026-11-16&to=2026-11-19");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Last week" }));
    });
    expect(asked.filter((u) => u.startsWith("/api/admin/reports?")).at(-1)).toContain("from=2026-11-09&to=2026-11-15");
    await act(async () => {
      fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "2" } });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "This week" }));
    });
    expect(asked.filter((u) => u.startsWith("/api/admin/reports?")).at(-1)).toContain("venueId=2&from=2026-11-16&to=2026-11-18");
  });
});

describe("the month presets", () => {
  it("count from the venue's today, not UTC's", () => {
    const range = (label: string, today: string) => RANGES.find(([l]) => l === label)![1](today);
    expect(monthStart("2026-12-01", 0)).toBe("2026-12-01");
    expect(monthStart("2026-01-15", 2)).toBe("2025-11-01");
    // 01:00 on 1 December in Kuala Lumpur is 17:00 on 30 November in UTC: the venue's today is the 1st.
    expect(range("rpt.range.thisMonth", "2026-12-01")).toEqual({ from: "2026-12-01", to: "2026-12-01" });
    expect(range("p8b.rpt.lastMonth", "2026-12-01")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(range("rpt.range.last3", "2026-12-01")).toEqual({ from: "2026-10-01", to: "2026-12-01" });
    expect(range("rpt.range.last30", "2026-12-01")).toEqual({ from: "2026-11-02", to: "2026-12-01" });
  });

  it("send the venue's month when the browser's clock is still on the month before", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-30T17:00:00Z"));
    serve(body(30));
    render(<ReportsTab venues={[{ id: 1, name: "Arena", timeZone: "Asia/Kuala_Lumpur" }] as never} />);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "This month" }));
    });
    expect(asked.filter((u) => u.startsWith("/api/admin/reports?")).at(-1)).toContain("from=2026-12-01&to=2026-12-01");
  });
});

describe("what changed against the period before", () => {
  it("is said under each figure at the top", async () => {
    serve(body(30));
    render(<ReportsTab venues={[{ id: 1, name: "Arena" }] as never} />);
    await act(async () => {});
    const lines = screen.getAllByTestId("vs-before").map((e) => e.textContent);
    expect(lines).toHaveLength(4);
    expect(lines[0]).toMatch(/^\+RM ?20 \(\+20%\) on the 30 days before \(RM ?100\)$/);
    expect(lines[1]).toMatch(/^No change on the 30 days before \(RM ?30\)$/);
    // How full: in percentage points, not a share of a share.
    expect(lines[2]).toBe("+5 pts on the 30 days before (25 pts)");
    expect(lines[3]).toBe("−2 on the 30 days before (5)");
  });

  it("says new, not a percentage nobody reads, for a rise from almost nothing (OPS-19)", async () => {
    const b = body(30);
    serve({ ...b, previous: { ...b.previous, collected: 2 } });
    render(<ReportsTab venues={[{ id: 1, name: "Arena" }] as never} />);
    await act(async () => {});
    const first = screen.getAllByTestId("vs-before")[0].textContent ?? "";
    expect(first).toMatch(/^\+RM ?118 \(new\) on the 30 days before \(RM ?2\)$/);
    expect(first).not.toMatch(/%/);
  });

  it("names the months on the takings chart, with the year on the first (OPS-19)", async () => {
    const b = body(30);
    const month = (m: string) => ({ month: m, expected: 100, collected: 100, hours: 4 });
    serve({ ...b, report: { ...b.report, byMonth: [month("2026-11"), month("2026-12"), month("2027-01")] } });
    render(<ReportsTab venues={[{ id: 1, name: "Arena" }] as never} />);
    await act(async () => {});
    expect(screen.getByText("Nov 2026")).toBeTruthy();
    expect(screen.getByText("Dec")).toBeTruthy();
    expect(screen.getByText("Jan 2027")).toBeTruthy();
    expect(screen.queryByText("11")).toBeNull();
  });

  it("is left out when there is no period before to compare with", async () => {
    serve({ ...body(30), previous: null });
    render(<ReportsTab venues={[{ id: 1, name: "Arena" }] as never} />);
    await act(async () => {});
    expect(screen.queryAllByTestId("vs-before")).toHaveLength(0);
  });
});

describe("how full each hour of the week was", () => {
  it("shows an empty open hour as 0%, apart from a closed one", async () => {
    serve(
      body(7, [
        { weekday: 1, hour: 15, bookedHours: 1, openHours: 2 },
        { weekday: 1, hour: 16, bookedHours: 0, openHours: 2 },
        { weekday: 5, hour: 15, bookedHours: 2, openHours: 2 },
      ])
    );
    render(<ReportsTab venues={[{ id: 1, name: "Arena" }] as never} />);
    await act(async () => {});
    expect(screen.getByText("How full each hour of the week was")).toBeTruthy();
    expect(screen.getByTitle(/^Tue 3(:00)? PM: 1 of 2 court-hours booked$/).textContent).toBe("50%");
    expect(screen.getByTitle(/^Tue 4(:00)? PM: 0 of 2 court-hours booked$/).textContent).toBe("0%");
    expect(screen.getByTitle(/^Sat 3(:00)? PM: 2 of 2 court-hours booked$/).textContent).toBe("100%");
    expect(screen.getByTitle(/^Wed 3(:00)? PM: closed$/).textContent).toBe("–");
  });

  it("is not shown where the venue has no courts' floor", async () => {
    serve(body(7, []));
    render(<ReportsTab venues={[{ id: 1, name: "Arena" }] as never} />);
    await act(async () => {});
    expect(screen.queryByText("How full each hour of the week was")).toBeNull();
  });
});

describe("the occupancy tab's week", () => {
  beforeEach(() => {
    asked = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        return { ok: true, json: async () => ({ totalSlotsPerDay: 10, courts: [], days: [] }) };
      })
    );
  });

  it("opens on today where the venue is, and shows any week chosen", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-18T16:30:00Z"));
    render(<OccupancyTab venues={[{ id: 7, name: "Arena", courts: [], timeZone: "Asia/Kuala_Lumpur" }] as never} />);
    await act(async () => {});
    expect(asked.at(-1)).toBe("/api/admin/occupancy?venueId=7&start=2026-11-19&days=7");
    await act(async () => {
      fireEvent.change(screen.getByLabelText("Seven days from"), { target: { value: "2026-12-07" } });
    });
    expect(asked.at(-1)).toBe("/api/admin/occupancy?venueId=7&start=2026-12-07&days=7");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "← Week before" }));
    });
    expect(asked.at(-1)).toContain("start=2026-11-30");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Week after →" }));
    });
    expect(asked.at(-1)).toContain("start=2026-12-07");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "From today" }));
    });
    expect(asked.at(-1)).toContain("start=2026-11-19");
    expect(screen.queryByRole("button", { name: "From today" })).toBeNull();
  });
});
