// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { ActivityReportPanel } from "../../src/components/admin/ActivityReportPanel";

afterEach(cleanup);

describe("activity report panels", () => {
  it("does not render irrelevant panels for a venue without shared capacity or programmes", () => {
    render(<ActivityReportPanel activityUse={[{ sport: "badminton", model: "floor", resources: 1, usedHours: 4, availableHours: 10 }]} hourly={[]} programmes={[]} />);
    expect(screen.getByText("Exclusive court-floor hours")).toBeTruthy();
    expect(screen.getByText("40%")).toBeTruthy();
    expect(screen.queryByText("Shared place-hours")).toBeNull();
    expect(screen.queryByText("Classes and coached lessons")).toBeNull();
  });
  it("shows class fill and coaching separately and does not label it attendance", () => {
    render(<ActivityReportPanel activityUse={[]} hourly={[]} programmes={[{ sport: "gym", scheduledClasses: 2, cancelledClasses: 1, offeredPlaces: 10, enrolledPlaces: 6, coachedBookings: 3, coachedBookingHours: 4.5 }]} />);
    expect(screen.getByText("60%")).toBeTruthy();
    expect(screen.getByText("6 of 10 scheduled class places booked")).toBeTruthy();
    expect(screen.getByText("3 coached lesson bookings · 4.5 booked hours")).toBeTruthy();
    expect(screen.getByText(/not attendance/)).toBeTruthy();
  });
});
