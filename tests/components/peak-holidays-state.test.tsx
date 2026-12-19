// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { PeakHoursEditor } from "../../src/components/admin/PeakHoursEditor";

/**
 * B318: the holidays' *Fill in* under the peak hours started on "every state (national only)" whatever the venue's address
 * said, so a venue filling them in missed its own state's holidays unless it noticed. It starts on the state the address
 * names (`GET /api/admin/peak-rules` `state`), and on every state where the address names none.
 */
const RULES = { weekdayFrom: 1080, weekdayUntil: 1380, weekendDays: [0, 6], weekendFrom: 0, weekendUntil: 1440, lastMinute: null };

function serve(state: string | null) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => (String(url).startsWith("/api/admin/peak-rules") ? { rules: RULES, holidays: [], state } : {}),
    }))
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the state the holidays are filled in for", () => {
  it("starts on the state the address names", async () => {
    serve("Pulau Pinang");
    await act(async () => void render(<PeakHoursEditor venueId={3} />));
    expect((screen.getByLabelText("State") as HTMLSelectElement).value).toBe("Pulau Pinang");
    expect(document.getElementById("peak-holidays")).toBeTruthy();
  });

  it("starts on every state where the address names none", async () => {
    serve(null);
    await act(async () => void render(<PeakHoursEditor venueId={3} />));
    expect((screen.getByLabelText("State") as HTMLSelectElement).value).toBe("");
  });
});
