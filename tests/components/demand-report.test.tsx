// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { DemandReportPanel } from "../../src/components/admin/DemandReportPanel";

afterEach(cleanup);

describe("recorded demand report UI", () => {
  it("explains missing data instead of inventing campaign or waitlist performance", () => {
    render(<DemandReportPanel venueId={1} demand={{ promotions: [], promotionCount: 0, queues: [] }} />);
    expect(screen.getByText(/No recorded standing promo uses/)).toBeTruthy();
    expect(screen.getByText(/No retained waitlist entries/)).toBeTruthy();
    expect(screen.queryByText("Investigate recurring queue expiry")).toBeNull();
  });
  it("shows recorded amounts and links repeated expiry evidence to the correct venue", () => {
    render(<DemandReportPanel venueId={7} demand={{ promotions: [{ id: 1, code: "OFFPEAK", bookings: 4, discount: 12, bookedValue: 48 }], promotionCount: 1, queues: [
      { courtId: 3, courtName: "Court A", kind: "slot", waiting: 1, offered: 0, claimed: 3, expired: 5, cancelled: 1, expiredDates: 3, lastExpiredDate: "2026-10-15" },
    ] }} />);
    expect(screen.getByText("OFFPEAK")).toBeTruthy();
    expect(screen.getByText(/not whether it brought in new business/)).toBeTruthy();
    expect(screen.getByText(/5 expired entries across 3 requested dates/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Review latest expired request date" }).getAttribute("href")).toBe("/admin?tab=schedule&venue=7&date=2026-10-15");
  });
});
