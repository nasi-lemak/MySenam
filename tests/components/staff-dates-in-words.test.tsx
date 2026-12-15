// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

import { BookingsTab } from "../../src/components/admin/BookingsTab";
import { PromosPanel } from "../../src/components/admin/CreditTab";
import { LeaguesTab } from "../../src/components/admin/LeaguesTab";
import { TournamentsTab } from "../../src/components/admin/TournamentsTab";
import CoachSelfService from "../../src/components/CoachSelfService";
import type { ManagedVenue } from "../../src/components/admin/shared";
import { TEMPLATES } from "../../src/lib/competition-templates";
import { longDate } from "../../src/lib/region";
import { todayISO } from "../../src/lib/time";

/**
 * Days on the staff and coach screens are written in words ("Tue, 15 Dec 2026"), never as the ISO dates the server
 * sends (2026-12-15), as the customer's screens already are (tests/components/competition-cards.test.tsx and others):
 * the day list's empty day, the tournaments and box leagues listed, the promo codes, a coach's time off. Found on the
 * staging walk of 15 December 2026 (B230); a team's invitations are in tests/components/teams-ui.test.tsx and the
 * coach's own page in tests/coach-record.test.ts.
 */

const ISO = /\d{4}-\d{2}-\d{2}/;
const VENUE = { id: 1, name: "Arena", openMin: 480, closeMin: 1380, courts: [{ id: 7, venueId: 1, name: "Court 1", sport: "badminton", capacity: 1, activities: [] }] } as unknown as ManagedVenue;
let answer: (url: string) => unknown;

beforeEach(() => {
  window.history.replaceState(null, "", "/admin");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({ ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => answer(url), text: async () => JSON.stringify(answer(url)) }))
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("days on the staff screens", () => {
  it("the day list's empty day", async () => {
    answer = () => ({ bookings: [], revenue: 0, collected: 0, outstanding: 0 });
    render(<BookingsTab />);
    await act(async () => {});
    const empty = screen.getByText(/No bookings on/);
    expect(empty.textContent).toBe(`No bookings on ${longDate(todayISO(), "en")}.`);
    expect(empty.textContent).not.toMatch(ISO);
  });

  it("the promo codes: their days and their hours", async () => {
    const promo = {
      id: 1, code: "FILL-6F42", venueId: 1, venueName: "Arena", sport: null, description: "An empty hour", kind: "percent", value: 20, minHours: 1,
      validFrom: "2026-12-15", validTo: "2026-12-15", maxUses: 1, maxPerCustomer: null, used: 0, status: "active", combinable: false,
      days: null, fromMin: 900, untilMin: 960, firstTime: false, branches: [],
    };
    const later = { ...promo, id: 2, code: "XMAS", validFrom: "2026-12-20", validTo: "2026-12-31", fromMin: null, untilMin: null };
    answer = () => ({ promos: [promo, later], stacking: "never", branches: [] });
    render(<PromosPanel venues={[VENUE]} />);
    await act(async () => {});
    const table = screen.getByRole("table");
    expect(table.textContent).toContain("only 3:00 PM–4:00 PM");
    expect(table.textContent).toContain("Tue, 15 Dec 2026");
    expect(table.textContent).toContain("Sun, 20 Dec 2026 → Thu, 31 Dec 2026");
    expect(table.textContent).not.toMatch(ISO);
    expect(table.textContent).not.toContain("15:00");
  });

  it("the box leagues listed, forming and under way", async () => {
    const league = (id: number, status: "forming" | "running", startsOn: string, endsOn: string) => ({
      id, venueId: 1, venueName: "Arena", area: "PJ", timeZone: "Asia/Kuala_Lumpur", name: `League ${id}`, sport: "badminton", teamSize: 1, who: "anyone", level: null,
      boxSize: 5, moves: 1, seasonDays: 28, fee: 0, description: null, status: "running", players: 1, payOnline: false,
      current: { id: id * 10, number: 1, startsOn, endsOn, status },
    });
    answer = () => ({ leagues: [league(1, "forming", "2026-12-17", "2027-01-14"), league(2, "running", "2026-11-01", "2026-11-29")], templates: TEMPLATES });
    render(<LeaguesTab venues={[VENUE]} />);
    await act(async () => {});
    expect(document.body.textContent).toContain("season 1 starts Thu, 17 Dec 2026");
    expect(document.body.textContent).toContain("Sun, 29 Nov 2026");
    expect(document.body.textContent).not.toMatch(ISO);
  });

  it("the tournaments listed, one day and several", async () => {
    const tournament = (id: number, startsOn: string, endsOn: string) => ({
      id, venueId: 1, venueName: "Arena", name: `Open ${id}`, sport: "badminton", startsOn, endsOn, startMin: 600, endMin: 780, status: "open",
      entered: 2, maxEntries: 16, waitlisted: 0, competition: null,
    });
    answer = (url) =>
      url.startsWith("/api/admin/tournaments?")
        ? { tournaments: [tournament(1, "2026-12-31", "2026-12-31"), tournament(2, "2027-01-02", "2027-01-03")], competitions: [], templates: TEMPLATES, venueTemplates: [] }
        : {};
    render(<TournamentsTab venues={[VENUE]} />);
    await act(async () => {});
    const list = screen.getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(list.find((x) => x.includes("Open 1"))).toContain("Thu, 31 Dec 2026");
    expect(list.find((x) => x.includes("Open 2"))).toContain("Sat, 2 Jan 2027 to Sun, 3 Jan 2027");
    for (const x of list) expect(x).not.toMatch(ISO);
  });
});

describe("a coach's own time off, at their private link", () => {
  it("is written in words", async () => {
    answer = () => ({});
    render(<CoachSelfService token="t" hours={[]} timeOff={[{ id: 1, from: "2026-12-24", until: "2026-12-26", reason: "Holiday" }, { id: 2, from: "2027-01-01", until: "2027-01-01", reason: null }]} />);
    await act(async () => {});
    expect(document.body.textContent).toContain("Thu, 24 Dec 2026 – Sat, 26 Dec 2026");
    expect(document.body.textContent).toContain("Fri, 1 Jan 2027");
    expect(document.body.textContent).not.toMatch(ISO);
  });
});
