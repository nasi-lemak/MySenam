// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { OperationalReview } from "../../src/components/admin/OperationalReview";
import { StaffMayProvider } from "../../src/components/admin/StaffMay";
import type { OperationalOpportunities } from "../../src/lib/operational-opportunities";

afterEach(cleanup);
const review: OperationalOpportunities = {
  asOf: "2026-12-13", expiryThrough: "2027-01-12",
  collections: { amount: 120, bookings: 3, reviewDate: "2026-12-10" },
  membershipsExpiring: 5, passes: { passes: 4, minutes: 90, entries: 3 },
  resource: { id: 4, name: "Court 4", sport: "badminton", capacity: 1, used: 20, available: 100, fraction: 0.2, peerCount: 2, peerFraction: 0.65 },
};
describe("operational review", () => {
  it("preserves venue and review context and keeps pass units separate", () => {
    render(<OperationalReview review={review} venueId={17} />);
    expect(screen.getByRole("link", { name: "Review unpaid bookings on Thu, 10 Dec" }).getAttribute("href")).toBe("/admin?tab=bookings&venue=17&date=2026-12-10&unpaid=1");
    expect(screen.getByRole("link", { name: "Review expiring memberships" }).getAttribute("href")).toContain("venue=17&review=memberships");
    expect(screen.getByRole("link", { name: "Review expiring passes" }).getAttribute("href")).toContain("venue=17&review=passes");
    expect(screen.getByText("90 unused minutes")).toBeTruthy();
    expect(screen.getByText("3 unused session entries")).toBeTruthy();
    expect(screen.getByText(/not necessarily overdue debt/)).toBeTruthy();
  });
  it("says how much of the next week's floor is still unbooked, with the emptiest day to act on", () => {
    const upcoming = { from: "2026-12-14", to: "2026-12-20", soldHours: 6, sellableHours: 98, emptiest: { date: "2026-12-15", freeHours: 14 } };
    render(<OperationalReview review={{ ...review, collections: null, membershipsExpiring: 0, passes: { passes: 0, minutes: 0, entries: 0 }, resource: null, upcoming }} venueId={17} />);
    expect(screen.getByTestId("upcoming-floor").textContent).toContain("Next 7 days (Mon, 14 Dec to Sun, 20 Dec): 92 of 98 court-floor hours not booked yet.");
    expect(screen.getByText("Most free: Tue, 15 Dec, 14 court-floor hours.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open the schedule for Tue, 15 Dec" }).getAttribute("href")).toBe("/admin?tab=schedule&venue=17&date=2026-12-15");
    expect(screen.getByRole("link", { name: "Open the occupancy grid" }).getAttribute("href")).toBe("/admin?tab=occupancy&venue=17");
  });
  it("omits pricing actions without permission and hides empty reviews", () => {
    const { rerender } = render(<StaffMayProvider may={{ courtChange: false }}><OperationalReview review={review} venueId={17} /></StaffMayProvider>);
    expect(screen.queryByRole("link", { name: "Review court pricing" })).toBeNull();
    rerender(<OperationalReview review={{ ...review, collections: null, membershipsExpiring: 0, passes: { passes: 0, minutes: 0, entries: 0 }, resource: null }} venueId={17} />);
    expect(screen.queryByTestId("operational-review")).toBeNull();
  });
});
