// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MonthTrend, WeekGrid } from "../../src/components/admin/ReportsTab";
import { VenueOpportunities } from "../../src/components/admin/VenueOpportunities";
import type { VenueReport } from "../../src/lib/reports";

afterEach(cleanup);

describe("report visuals", () => {
  it("does not draw expected minus collected as outstanding, and uses real zero and negative bars", () => {
    const { container } = render(<MonthTrend months={[
      { month: "2026-10", expected: 100, collected: 0, hours: 4 },
      { month: "2026-11", expected: 100, collected: -20, hours: 2 },
    ]} range={{ from: "2026-10-01", to: "2026-11-10" }} />);
    expect(screen.getByTestId("month-trend").textContent).toContain("Booked value and collected money are separate measures");
    expect(screen.getByText("Partial month")).toBeTruthy();
    expect((container.querySelector('[data-value="0"]') as HTMLElement).style.height).toBe("0%");
    expect(parseFloat((container.querySelector('[data-value="-20"]') as HTMLElement).style.height)).toBeGreaterThan(0);
    expect(screen.queryByText("Still owed")).toBeNull();
  });

  it("exposes exact heatmap evidence through a keyboard/touch-compatible button", () => {
    render(<WeekGrid cells={[{ weekday: 1, hour: 15, bookedHours: 1, openHours: 2 }]} />);
    const cell = screen.getByRole("button", { name: /Tue.*1 of 2 court-hours booked/ });
    expect(cell.textContent).toBe("50%");
    fireEvent.click(cell);
    expect(cell.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("status").textContent).toMatch(/1 of 2 court-hours booked/);
    fireEvent.click(cell);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("offers an explicitly hypothetical scenario with a capacity bound", () => {
    const report = { from: "2026-10-01", to: "2026-10-31", byWeekdayHour: [
      { weekday: 0, hour: 14, bookedHours: 16, openHours: 80 },
    ] } as VenueReport;
    render(<VenueOpportunities report={report} today="2026-11-01" onHistory={() => {}} />);
    const panel = within(screen.getByTestId("venue-opportunities"));
    expect(panel.getByText(/20% booked/)).toBeTruthy();
    fireEvent.change(panel.getByLabelText("Additional hours sold"), { target: { value: "20" } });
    fireEvent.change(panel.getByLabelText("Price per hour"), { target: { value: "15" } });
    expect(panel.getByText(/Hypothetical additional booked value: RM300/)).toBeTruthy();
    fireEvent.change(panel.getByLabelText("Additional hours sold"), { target: { value: "65" } });
    expect(panel.getByText(/Enter a non-negative price/)).toBeTruthy();
  });
});
