// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { CourtFillPanel } from "../../src/components/admin/CourtFillPanel";
import type { ManagedVenue } from "../../src/components/admin/shared";

/**
 * Fill My Empty Courts (docs/features/fill-empty-courts.md) as a manager uses it: the review of an offer, and the draft
 * of a social post, open under the hour they were asked for, where the manager is looking, not past the end of a list
 * of fifteen hours; nothing is created until the manager approves.
 */
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const venue = {
  id: 4, name: "Arena", access: "public", publishedAt: "2026-01-01", suspendedAt: null, closedMarkedAt: null, timeZone: "Asia/Kuala_Lumpur",
  courts: [{ id: 1, name: "Court 1", sport: "badminton", activities: [], classesOnly: false }],
} as unknown as ManagedVenue;
const slot = (startMin: number) => ({ startMin, freeCourts: 3, courtName: "Court 1", total: 20, offPeak: true, offer: null });
const report = { venueId: 4, sport: "badminton", date: "2026-12-15", area: "Subang Jaya", demand: null, slots: [slot(420), slot(480), slot(540)], freeCourtHours: 9, openCourtHours: 9, bookable: true, offers: [] };

describe("Fill My Empty Courts", () => {
  it("opens the offer's review and the social draft under the hour chosen, and creates nothing on its own", async () => {
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify(report), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchSpy);
    render(<CourtFillPanel venues={[venue]} />);
    fireEvent.click(screen.getByRole("button", { name: "Find openings" }));
    const rows = await waitFor(() => {
      const items = within(screen.getByTestId("court-fill")).getAllByRole("listitem");
      expect(items).toHaveLength(3);
      return items;
    });
    fireEvent.click(within(rows[1]).getByRole("button", { name: "Review off-peak offer" }));
    expect(within(rows[1]).getByRole("heading", { name: "Review discount before approval" })).toBeTruthy();
    expect(within(rows[1]).getByRole("button", { name: "Review off-peak offer" }).getAttribute("aria-expanded")).toBe("true");
    expect(within(rows[0]).queryByRole("heading", { name: "Review discount before approval" })).toBeNull();
    expect((within(rows[1]).getByRole("button", { name: "Create promo code" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(rows[2]).getByRole("button", { name: "Prepare social session" }));
    expect(within(rows[2]).getByRole("textbox")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Review discount before approval" })).toBeNull();
    // Only the scan was asked for: no offer was made.
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
