// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ManagementPrint } from "../../src/components/admin/ManagementPrint";
import type { VenueReport } from "../../src/lib/reports";
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("management print", () => {
  it("prints the selected aggregate report with its identity and a prepared timestamp", () => {
    const report = {
      venueId: 5, venueName: "Arena A", from: "2026-11-01", to: "2026-11-30",
      revenue: { expected: 100, collected: 80, outstanding: 20 },
      bookings: { confirmed: 4, cancelled: 1, noShows: 0 },
      utilisation: { courts: { soldHours: 3, sellableHours: 12 }, shared: { soldHours: 0, sellableHours: 0 }, revenuePerHour: 8 },
      counterSales: { total: 0 }, testTakings: { collected: 0 },
    } as unknown as VenueReport;
    const { container } = render(<ManagementPrint report={report} />);
    const print = vi.spyOn(window, "print").mockImplementation(() => {
      expect(container.querySelector("[data-management-print]")?.textContent).toContain("Prepared (UTC):");
    });
    fireEvent.click(screen.getByRole("button", { name: "Print management summary" }));
    expect(print).toHaveBeenCalledTimes(1);
    const content = container.querySelector("[data-management-print]")?.textContent;
    expect(content).toContain("Arena A");
    expect(content).toContain("2026-11-01");
    expect(content).toContain("2026-11-30");
    expect(content).toContain("25%");
  });
});
