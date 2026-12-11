// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { CourtChangesFromDate } from "../../src/components/admin/DatedChanges";
import { OutagesPanel } from "../../src/components/admin/OutagesPanel";
import { PriceGridPanel } from "../../src/components/admin/PriceGrid";
import { PromosPanel } from "../../src/components/admin/CreditTab";
import type { Court } from "../../src/lib/types";
import type { ManagedVenue } from "../../src/components/admin/shared";

/**
 * Managers' pricing screens (docs/features/pricing.md): rates from a date and taking courts out for every court of a
 * sport at once, the refusal naming the court that stopped it; the week's prices grid; and a promo code limited to
 * weekdays and hours.
 */

const court = (id: number, name: string, sport = "badminton") =>
  ({ id, venueId: 3, name, sport, offPeakRate: 20, peakRate: 30, memberOffPeakRate: null, memberPeakRate: null, capacity: 1, activities: [{ sport, offPeakRate: null, peakRate: null }] }) as unknown as Court;
const COURTS = [court(11, "Court 1"), court(12, "Court 2"), court(13, "Court 3"), court(14, "Squash 1", "squash")];

let sent: { url: string; method: string; body: unknown }[];
let answer: (url: string, method: string) => { status: number; body: unknown };
const json = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => body });

beforeEach(() => {
  sent = [];
  answer = () => ({ status: 200, body: {} });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method !== "GET") sent.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const a = answer(url, method);
      return json(a.body, a.status);
    })
  );
  vi.stubGlobal("confirm", () => true);
});
afterEach(() => vi.unstubAllGlobals());

const click = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};

describe("rates from a date for every court of a sport", () => {
  it("sends the other courts of the sport with it, and says how many were saved", async () => {
    answer = (url, method) => (method === "GET" ? { status: 200, body: { courts: [] } } : { status: 201, body: { change: {}, changes: [{}, {}, {}] } });
    render(<CourtChangesFromDate venueId={3} courts={COURTS} />);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByLabelText("The same for all 3 Badminton courts"));
    });
    await click("Set from this date");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ url: "/api/admin/courts/11/changes", method: "POST", body: { kind: "rates", alsoCourtIds: [12, 13] } });
    expect(screen.getByText(/Saved for 3 courts: from/)).toBeTruthy();
  });

  it("names the court that stopped it", async () => {
    answer = (url, method) =>
      method === "GET" ? { status: 200, body: { courts: [] } } : { status: 400, body: { error: "There is already a change from 2027-01-01. Change that one instead.", court: "Court 3", courtId: 13 } };
    render(<CourtChangesFromDate venueId={3} courts={COURTS} />);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByLabelText("The same for all 3 Badminton courts"));
    });
    await click("Set from this date");
    expect(screen.getByRole("alert").textContent).toContain("Court 3: There is already a change from 2027-01-01. Change that one instead. Nothing was saved for any court.");
  });
});

describe("taking every court of a sport out", () => {
  it("sends every court of the chosen one's sport", async () => {
    answer = (url, method) =>
      method === "GET"
        ? { status: 200, body: { outages: [], lateHoursOpen: [] } }
        : { status: 201, body: { outage: { courtName: "Court 1" }, outages: [{}, {}, {}], cancelled: 0, fixtures: [] } };
    render(<OutagesPanel venueId={3} courts={COURTS} />);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByLabelText("All 3 Badminton courts"));
    });
    await click("Take out of service");
    expect(sent[0]).toMatchObject({ url: "/api/admin/outages", method: "POST", body: { courtIds: [11, 12, 13] } });
    expect(sent[0].body).not.toHaveProperty("courtId");
    expect(screen.getByText("3 courts are out of service.")).toBeTruthy();
  });

  it("lists what is in the way with its court", async () => {
    answer = (url, method) =>
      method === "GET"
        ? { status: 200, body: { outages: [], lateHoursOpen: [] } }
        : { status: 409, body: { error: "There are 2 bookings and classes in that time. Move them, or cancel them and tell the customers.", affected: [
            { kind: "booking", ref: "MS-AAA111", date: "2027-01-04", startMin: 600, startHour: 10, name: "Hana", court: "Court 1" },
            { kind: "booking", ref: "MS-BBB222", date: "2027-01-04", startMin: 720, startHour: 12, name: "Ivy", court: "Court 3" },
          ] } };
    render(<OutagesPanel venueId={3} courts={COURTS} />);
    await act(async () => {});
    await act(async () => {
      fireEvent.click(screen.getByLabelText("All 3 Badminton courts"));
    });
    await click("Take out of service");
    expect(screen.getByText(/Court 1 ·/).textContent).toContain("Hana (MS-AAA111)");
    expect(screen.getByText(/Court 3 ·/).textContent).toContain("Ivy (MS-BBB222)");
  });
});

describe("the week's prices", () => {
  it("shows each hour's public and member price, holidays, peak and closed days", async () => {
    const days = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08", "2027-01-09", "2027-01-10"].map((date, i) => ({
      date,
      weekday: (i + 1) % 7,
      closed: i === 2,
      holiday: i === 1 ? "Hari Raya" : null,
    }));
    const cell = (p: number, m: number | null, peak: boolean) => ({ public: p, member: m, peak });
    answer = (url) => {
      expect(url).toMatch(/^\/api\/admin\/price-grid\?courtId=11&from=\d{4}-\d{2}-\d{2}$/);
      return {
        status: 200,
        body: {
          grid: {
            courtId: 11, courtName: "Court 1", sport: "badminton", per: null, fees: 2, members: true, days,
            rows: [{ start: 600, cells: [cell(20, 15, false), cell(30, 25, true), null, cell(20, 15, false), cell(20, 15, false), cell(30, 25, true), cell(30, 25, true)] }],
          },
        },
      };
    };
    render(<PriceGridPanel courts={COURTS} />);
    await act(async () => {
      fireEvent.click(screen.getByText("What customers pay: a week's prices"));
      const details = document.querySelector("details")!;
      details.open = true;
      fireEvent(details, new Event("toggle"));
    });
    await act(async () => {});
    const table = screen.getByRole("table", { name: "Prices on Court 1 by day and hour" });
    expect(table.textContent).toContain("Hari Raya");
    expect(table.textContent).toContain("Closed");
    expect(table.textContent).toMatch(/Member RM ?15/);
    expect(table.querySelectorAll("[data-peak]")).toHaveLength(3);
    expect(screen.getByText(/Each booking also pays RM ?2/)).toBeTruthy();
  });
});

describe("an off-peak promo code", () => {
  it("is made with the days ticked and its hours, an end before the start running past midnight", async () => {
    answer = (url, method) => (method === "GET" ? { status: 200, body: { promos: [], stacking: "never" } } : { status: 201, body: { promo: { code: "LATE10" } } });
    const venues = [{ id: 3, name: "Club", courts: COURTS }] as unknown as ManagedVenue[];
    render(<PromosPanel venues={venues} />);
    await act(async () => {});
    fireEvent.change(screen.getByPlaceholderText("RAYA20", { exact: false }), { target: { value: "LATE10" } });
    fireEvent.change(screen.getByPlaceholderText("20% off for Raya"), { target: { value: "Late nights" } });
    fireEvent.change(screen.getByLabelText("Until", { selector: "input[type=date]" }), { target: { value: "2027-02-01" } });
    for (const d of ["Mon", "Tue", "Wed"]) fireEvent.click(screen.getByRole("button", { name: d }));
    fireEvent.change(screen.getByLabelText("From (time)"), { target: { value: "22:00" } });
    fireEvent.change(screen.getByLabelText("Until (time)"), { target: { value: "01:00" } });
    await click("Create code");
    expect(sent[0]).toMatchObject({ url: "/api/admin/promos", method: "POST", body: { code: "LATE10", days: [1, 2, 3], fromMin: 1320, untilMin: 1500 } });
  });

  it("lists a code's days and hours", async () => {
    answer = () => ({
      status: 200,
      body: { stacking: "never", promos: [{ id: 1, code: "AM20", venueId: 3, venueName: "Club", sport: null, description: "Weekday mornings", kind: "percent", value: 20, minHours: 1, validFrom: "2027-01-01", validTo: "2027-02-01", maxUses: null, maxPerCustomer: null, used: 0, status: "active", days: [1, 2, 3, 4, 5], fromMin: 540, untilMin: 720 }] },
    });
    render(<PromosPanel venues={[{ id: 3, name: "Club", courts: COURTS }] as unknown as ManagedVenue[]} />);
    await act(async () => {});
    expect(screen.getByText(/only Mon Tue Wed Thu Fri 09:00–12:00/)).toBeTruthy();
  });
});

describe("the rates table", () => {
  it("puts one row's rates on every court of its sport in one request", async () => {
    const { CourtsTab } = await import("../../src/components/admin/CourtsTab");
    answer = (url, method) =>
      method === "PATCH" && url === "/api/admin/courts"
        ? { status: 200, body: { courts: [{}, {}, {}] } }
        : url.startsWith("/api/admin/auth/me")
          ? { status: 200, body: { venues: [{ id: 3, name: "Club", courts: COURTS }] } }
          : // The tab's other panels: nothing for them here.
            { status: 404, body: { error: "Not here." } };
    render(<CourtsTab venues={[{ id: 3, name: "Club", courts: COURTS }] as never} onVenuesChange={() => undefined} />);
    await act(async () => {});
    fireEvent.change(screen.getByLabelText(/^Off-peak .*: Court 2$/), { target: { value: "24" } });
    const buttons = screen.getAllByRole("button", { name: "Rates for all 3 Badminton" });
    expect(buttons).toHaveLength(3);
    // Squash has one court: nothing to share.
    expect(screen.queryByRole("button", { name: /Rates for all 1/ })).toBeNull();
    // Asked first in the page's own dialog, which says what the prices do; kept, nothing is sent.
    await act(async () => {
      fireEvent.click(buttons[1]);
    });
    let dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading").textContent).toBe("Put this row's off-peak, peak and member rates on all 3 Badminton courts?");
    expect(dialog.textContent).toContain("bookings already made keep their price. If one court cannot take them, none is changed.");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Never mind" }));
    });
    expect(sent.find((s) => s.url === "/api/admin/courts")).toBeUndefined();
    await act(async () => {
      fireEvent.click(buttons[1]);
    });
    dialog = screen.getByRole("dialog");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Rates for all 3 Badminton" }));
    });
    expect(sent.find((s) => s.url === "/api/admin/courts")).toEqual({
      url: "/api/admin/courts",
      method: "PATCH",
      body: { venueId: 3, courtIds: [11, 12, 13], offPeakRate: 24, peakRate: 30, memberOffPeakRate: null, memberPeakRate: null },
    });
    expect(screen.getByText("Saved for 3 courts.")).toBeTruthy();
  });
});
