// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";

import { PromosPanel } from "../../src/components/admin/CreditTab";
import type { Court } from "../../src/lib/types";
import type { ManagedVenue } from "../../src/components/admin/shared";

/**
 * A code migration 0413 set aside at a branch (B163, B223; the owner's decision D15 of 15 December 2026), as staff read
 * it in the list of codes: at the branch where it is not the one found, and at the branch that made it, with the
 * earlier bookings there that keep its discount. Other codes carry no such line.
 */

const COURTS = [{ id: 11, venueId: 3, name: "Court 1", sport: "badminton", offPeakRate: 20, peakRate: 30, capacity: 1, activities: [] }] as unknown as Court[];
const VENUES = [{ id: 3, name: "Club", courts: COURTS }] as unknown as ManagedVenue[];
const CODE = {
  id: 1, code: "RAYA10", venueId: 3, venueName: "Club", sport: null, description: "Raya", kind: "percent", value: 10, minHours: 1,
  validFrom: "2026-01-01", validTo: "2099-01-01", maxUses: null, maxPerCustomer: null, used: 4, status: "active", combinable: false,
  days: null, fromMin: null, untilMin: null, firstTime: false, branches: [{ id: 4, name: "South" }],
};
// South's RAYA10 also names Club, where Club's own is the one found; Club's RAYA10 names South, where South's own is.
const FROM_SOUTH = { ...CODE, id: 2, venueId: 4, venueName: "South", branches: [{ id: 3, name: "Club" }] };
const OTHER = { ...CODE, id: 5, code: "SOLO8", branches: [] };
const SET_ASIDE = [
  { venueId: 3, venueName: "Club", code: "RAYA10", setAsidePromoId: 2, setAsideFrom: 4, keptPromoId: 1, usesThere: 3, recordedAt: "2026-12-15T00:00:00.000Z" },
  { venueId: 4, venueName: "South", code: "RAYA10", setAsidePromoId: 1, setAsideFrom: 3, keptPromoId: 2, usesThere: 0, recordedAt: "2026-12-15T00:00:00.000Z" },
];

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ promos: [CODE, FROM_SOUTH, OTHER], stacking: "never", branches: [{ id: 4, name: "South" }], setAside: SET_ASIDE }) })));
});
afterEach(() => vi.unstubAllGlobals());

describe("a code set aside by migration 0413", () => {
  it("says where it is not used, which code customers there get, and that earlier bookings keep their discount", async () => {
    render(<PromosPanel venues={VENUES} />);
    await act(async () => {});
    const notes = screen.getAllByTestId("promo-set-aside").map((n) => n.textContent);
    expect(notes).toEqual([
      "Not used at South: another RAYA10 already covered it before names were reserved, so customers there are given that one. Bookings there that used this one before keep their discount (0).",
      "Not used here: another RAYA10 already covered this branch before names were reserved, so customers here are given that one. Bookings here that used this one before keep their discount (3).",
    ]);
    // Each beside its own code's row, and none beside a code that was not set aside.
    const rows = screen.getAllByRole("row");
    expect(rows.find((r) => r.textContent?.includes("made at South"))?.textContent).toContain("Not used here");
    expect(rows.filter((r) => r.textContent?.includes("SOLO8")).every((r) => !r.textContent?.includes("Not used"))).toBe(true);
  });
});
