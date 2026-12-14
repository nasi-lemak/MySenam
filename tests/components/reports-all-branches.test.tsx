// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { ReportsTab } from "../../src/components/admin/ReportsTab";

/**
 * *All branches* on the Reports tab (docs/features/reporting.md#all-branches-at-once): offered to a business's
 * manager and to the platform owner for a business of several branches, never to a branch's own staff; chosen, it
 * shows each branch's figures beside the total the server added, and the downloads become one file for all branches.
 */

const VENUES = [
  { id: 1, name: "Dewan Badminton Seri" },
  { id: 2, name: "Futsal Seri" },
  { id: 3, name: "Gim Seri" },
] as unknown as Parameters<typeof ReportsTab>[0]["venues"];

const split = (sold: number, sellable: number) => ({ soldHours: sold, sellableHours: sellable, percent: sellable ? sold / sellable : 0 });
const column = (venueId: number, venueName: string, collected: number, credit: number | null) => ({
  venueId,
  venueName,
  from: "2026-10-01",
  to: "2026-10-31",
  days: 31,
  closedDays: 0,
  bookings: { confirmed: 10, cancelled: 1, noShows: 0, hours: 12 },
  revenue: { expected: collected + 50, collected, outstanding: 50, lateKept: 0, adjusted: 0, passPaid: { bookings: 0, value: 0 }, tax: null },
  testTakings: { bookings: 0, collected: 0 },
  collectedBy: [{ via: "cash", amount: collected, bookings: 10 }],
  counterSales: { sales: 0, total: 0 },
  utilisation: { courts: split(12, 100), shared: split(0, 0), revenuePerHour: 5, floorTakings: 500 },
  bySport: [],
  byCourt: [],
  byMonth: [],
  byHour: [],
  byWeekdayHour: [{ weekday: 0, hour: 9, bookedHours: 1, openHours: 2 }],
  liabilities: {
    passEntriesUnspent: 0,
    passesLive: 0,
    membershipsActive: 2,
    membershipsExpiringSoon: 0,
    owed: { storedCredit: credit, giftVouchers: 0, giftVouchersLapsed: 0, bookingDeposits: 0, hireDeposits: 0, refunds: 0, passValue: 0, total: credit ?? 0 },
  },
});

const BUSINESS = {
  business: { id: 7, name: "Seri Sports" },
  from: "2026-10-01",
  to: "2026-10-31",
  currency: "MYR",
  branches: [column(1, "Dewan Badminton Seri", 1111, 80), column(2, "Futsal Seri", 2222, 80), column(3, "Gim Seri", 3333, 80)].map((report) => ({
    report,
    previous: null,
  })),
  total: { ...column(0, "", 6666, 80), byWeekdayHour: [{ weekday: 0, hour: 9, bookedHours: 3, openHours: 6 }], previous: null },
  storedCredit: { customers: 1, balance: 80, overdrawn: { customers: 0, owing: 0 } },
};

let asked: string[] = [];
beforeEach(() => {
  asked = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(url);
      const body = url.startsWith("/api/admin/reports/branches?")
        ? { report: BUSINESS }
        : url.startsWith("/api/admin/reports?")
          ? { report: column(1, "Dewan Badminton Seri", 1111, 80), wallet: null }
          : url.startsWith("/api/admin/businesses")
            ? {
                businesses: [
                  { id: 7, name: "Seri Sports", branches: [{ id: 1 }, { id: 2 }, { id: 3 }] },
                  { id: 8, name: "One Court Only", branches: [{ id: 9 }] },
                ],
              }
            : url.startsWith("/api/admin/activity?")
              ? { actions: [] }
              : {};
      return { ok: true, json: async () => body };
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const options = () => within(screen.getAllByRole("combobox")[0]).getAllByRole("option").map((o) => o.textContent);

describe("All branches on the Reports tab", () => {
  it("is offered to a business's manager, and shows each branch beside the total", async () => {
    render(<ReportsTab venues={VENUES} business={{ id: 7, name: "Seri Sports" }} />);
    await act(async () => {});
    expect(options()).toContain("All branches of Seri Sports");

    await act(async () => {
      fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "all:7" } });
    });
    expect(asked.some((u) => u.startsWith("/api/admin/reports/branches?businessId=7&"))).toBe(true);

    const details = screen.getByTestId("report-branch-details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(screen.getByTestId("branch-headlines")).toBeTruthy();
    fireEvent.click(details.querySelector("summary")!);
    expect(details.open).toBe(true);
    const table = screen.getByRole("table", { name: "All branches" });
    const heads = within(within(table).getAllByRole("rowgroup")[0]).getAllByRole("columnheader").map((h) => h.textContent);
    expect(heads).toEqual(["Figure", "Dewan Badminton Seri", "Futsal Seri", "Gim Seri", "All branches"]);
    const collected = within(table).getAllByRole("row").find((r) => within(r).queryByRole("rowheader")?.textContent === "Collected")!;
    expect(within(collected).getAllByRole("cell").map((c) => c.textContent)).toEqual(["RM1,111", "RM2,222", "RM3,333", "RM6,666"]);
    // The business's stored credit once, in the total, not under each branch.
    const credit = within(table).getAllByRole("row").find((r) => within(r).queryByRole("rowheader")?.textContent?.startsWith("Stored credit"))!;
    expect(within(credit).getAllByRole("cell").map((c) => c.textContent)).toEqual(["—", "—", "—", "RM80"]);
    expect(screen.getByText(/Every amount is in MYR/)).toBeTruthy();

    // The downloads are one file of each kind for all branches; the per-branch panels say to choose a branch.
    const link = screen.getByRole("link", { name: "Bookings (CSV)" }) as HTMLAnchorElement;
    expect(link.getAttribute("href")).toMatch(/^\/api\/admin\/export\/branches\?businessId=7&from=.*&kind=bookings$/);
    expect(screen.getByText(/choose a branch to see them/)).toBeTruthy();

    // Back to one branch: its own report again.
    await act(async () => {
      fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "2" } });
    });
    expect(screen.queryByTestId("all-branches")).toBeNull();
    expect((screen.getByRole("link", { name: "Bookings (CSV)" }) as HTMLAnchorElement).getAttribute("href")).toMatch(/^\/api\/admin\/export\?venueId=2&/);
  });

  it("shows the money by month for all branches, the branches' months added, once there are two", async () => {
    const months = [
      { month: "2026-10", expected: 900, collected: 600, hours: 30 },
      { month: "2026-11", expected: 1200, collected: 1200, hours: 41 },
    ];
    const saved = BUSINESS.total.byMonth;
    BUSINESS.total.byMonth = months as never;
    try {
      render(<ReportsTab venues={VENUES} business={{ id: 7, name: "Seri Sports" }} />);
      await act(async () => {});
      await act(async () => {
        fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "all:7" } });
      });
      const all = screen.getByTestId("all-branches");
      const trend = within(all).getByTestId("month-trend");
      expect(within(trend).getByRole("heading", { name: "Taken by month" })).toBeTruthy();
      // Each month's booked figure over its bar, as the total the server added.
      expect(trend.textContent).toContain("RM900");
      expect(trend.textContent).toContain("RM1,200");
      expect(within(all).getByText(/Every branch's months added together/)).toBeTruthy();
    } finally {
      BUSINESS.total.byMonth = saved;
    }
  });

  it("shows no month chart for a period of one month", async () => {
    render(<ReportsTab venues={VENUES} business={{ id: 7, name: "Seri Sports" }} />);
    await act(async () => {});
    await act(async () => {
      fireEvent.change(screen.getAllByRole("combobox")[0], { target: { value: "all:7" } });
    });
    expect(within(screen.getByTestId("all-branches")).queryByTestId("month-trend")).toBeNull();
  });

  it("is not offered to a branch's own staff", async () => {
    render(<ReportsTab venues={VENUES.slice(0, 1)} />);
    await act(async () => {});
    expect(options()).toEqual(["Dewan Badminton Seri"]);
    expect(asked.some((u) => u.startsWith("/api/admin/businesses"))).toBe(false);
  });

  it("is offered to the platform owner for each business of several branches", async () => {
    render(<ReportsTab venues={VENUES} owner />);
    await act(async () => {});
    expect(options()).toContain("All branches of Seri Sports");
    expect(options()).not.toContain("All branches of One Court Only");
  });
});
