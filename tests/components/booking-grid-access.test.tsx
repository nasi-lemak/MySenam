// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import BookingBoard from "../../src/components/BookingBoard";
import CheckInQr from "../../src/components/CheckInQr";
import HireEnquiry from "../../src/components/HireEnquiry";
import { LanguageProvider } from "../../src/components/Language";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * The booking grid for somebody who cannot see it or uses no mouse (mobile
 * audit, 25 November 2026, docs/audits/): each free cell is named by its row,
 * its time and what it shows, so a screen reader says which court and when
 * and speech control can say what is on it (WCAG 2.5.3); a cell chosen from
 * the keyboard opens the form with the focus in it, rather than leaving it
 * among the grid's other cells, which took about a hundred presses of Tab on
 * a venue with six courts; and on a phone the cells are 44 pixels tall.
 */

const COURT = { id: 1, venueId: 1, name: "Badminton Court 1", sport: "badminton" as const, offPeakRate: 15, peakRate: 25, capacity: 1 };
const POLICY = { startEvery: 60, startOffset: 0, startTimes: null, lengthStep: 60, minLength: 60, maxLength: 120, lengths: null, defaultLength: 60, noticeMinutes: 0 };
const HOURS = [8, 9, 10];
const slot = (hour: number, available = true) => ({ minute: hour * 60, hour, available, rate: 15, booked: available ? 0 : 1, capacity: 1, blocked: false, className: null });
const availability = [
  {
    court: COURT,
    grid: 60,
    unit: 1,
    policy: POLICY,
    slots: [slot(8), slot(9), slot(10, false), { ...slot(11, false), blocked: true }],
    starts: HOURS.slice(0, 2).map((h) => ({ minute: h * 60, maxLength: 60 })),
  },
];

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (String(url).includes("/api/availability")) return { ok: true, json: async () => ({ availability, closure: null, memberRates: false }) };
      if (String(url).includes("/api/quote")) return { ok: true, json: async () => ({ total: 15, court: 15, fees: 0, billedMinutes: 60, allowed: true, others: [] }) };
      if (String(url).includes("/api/auth/me")) return { ok: true, json: async () => ({ user: null }) };
      return { ok: true, json: async () => ({}) };
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function board() {
  await act(async () =>
    void render(
      <LanguageProvider locale="en">
        <BookingBoard venueId={1} sports={["badminton"]} dates={[addDays(todayISO(), 1)]} />
      </LanguageProvider>
    )
  );
}
const cells = () => within(screen.getByRole("table")).getAllByRole("button");

describe("the booking grid without sight or a mouse", () => {
  it("names each free cell by its row and time, then what it shows; a taken one offering its waiting list says so", async () => {
    await board();
    const [eight, nine, ten, eleven] = cells();
    expect(eight.getAttribute("aria-label")).toBe("Badminton Court 1, 8:00 AM: 15");
    expect(nine.getAttribute("aria-label")).toBe("Badminton Court 1, 9:00 AM: 15");
    // What it shows is still what it shows, and part of its name (WCAG 2.5.3).
    expect(eight.textContent).toBe("15");
    expect(eight.getAttribute("aria-label")!.endsWith(eight.textContent!)).toBe(true);
    // Taken, its waiting list offered: not a time to choose; named by what it shows and what it does (audit COM-11).
    expect(ten.getAttribute("aria-label")).toBe("Badminton Court 1, 10:00 AM: + taken, join the waiting list");
    expect(ten.textContent).toBe("+");
    expect(eleven.getAttribute("aria-label")).toBe("Badminton Court 1, 11:00 AM: Unavailable");
    expect(eleven.hasAttribute("disabled")).toBe(true);
    // And the key under the grid says what the + is for, outside the part that scrolls sideways (audit DSC-21).
    expect(screen.getByTestId("legend-queue").textContent).toContain("tap it to join the waiting list");
    expect(screen.getByTestId("board-grid").contains(screen.getByTestId("board-legend"))).toBe(false);
  });

  it("puts the focus in the form when a cell is chosen from the keyboard", async () => {
    await board();
    // A button pressed with Enter or Space clicks with no pointer: detail 0.
    await act(async () => void fireEvent.click(cells()[0], { detail: 0 }));
    const form = screen.getByTestId("booking-form");
    expect(document.activeElement).toBe(form);
    // The next Tab is inside the form: its first control is the ×.
    expect(within(form).getByRole("button", { name: "Close, and choose another time" })).toBeTruthy();
  });

  it("leaves the focus where it was when a cell is tapped or clicked", async () => {
    await board();
    const eight = cells()[0];
    eight.focus();
    await act(async () => void fireEvent.click(eight, { detail: 1 }));
    expect(screen.getByTestId("booking-form")).toBeTruthy();
    expect(document.activeElement).toBe(eight);
  });

  it("makes the cells, the activity tabs and Book 44 pixels tall on a phone, as they were on a wider screen", async () => {
    await board();
    for (const cell of cells()) expect(cell.className).toMatch(/(^| )h-11 .*sm:h-9/);
    await act(async () => void fireEvent.click(cells()[0], { detail: 1 }));
    await act(async () => void (await new Promise((r) => setTimeout(r, 260))));
    expect(screen.getByRole("button", { name: /^Book · RM15/ }).className).toMatch(/\bmin-h-11\b/);
    expect(screen.getByRole("button", { name: "Close, and choose another time" }).className).toMatch(/\bmin-h-11\b.*\bmin-w-11\b/);
  });
});

describe("small buttons on the way to a booking, on a phone", () => {
  it("are 44 pixels tall where a thumb uses them at the venue: the check-in code and asking about private hire", async () => {
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <CheckInQr token="abc123" />
          <HireEnquiry venueId={1} venueName="Arena" />
        </LanguageProvider>
      )
    );
    expect(screen.getByRole("button", { name: /Show check-in code/ }).className).toMatch(/\bmin-h-11\b.*\bsm:min-h-0\b/);
    expect(screen.getByRole("button", { name: /Ask about private hire/ }).className).toMatch(/\bmin-h-11\b.*\bsm:min-h-0\b/);
  });
});

describe("a cell that cannot be chosen, tapped on a phone (B265)", () => {
  /** The board on a day, with these cells and this day's closure, if any. */
  async function boardWith(slots: ReturnType<typeof slot>[], { date = addDays(todayISO(), 1), closure = null as null | { date: string; reason: string } } = {}) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).includes("/api/availability"))
          return { ok: true, json: async () => ({ availability: [{ ...availability[0], slots, starts: [] }], closure, memberRates: false }) };
        if (String(url).includes("/api/auth/me")) return { ok: true, json: async () => ({ user: null }) };
        return { ok: true, json: async () => ({}) };
      })
    );
    await act(async () =>
      void render(
        <LanguageProvider locale="en">
          <BookingBoard venueId={1} sports={["badminton"]} dates={[date]} />
        </LanguageProvider>
      )
    );
  }
  /** A tap: on a phone it lands on the cell around the disabled button, which lets it through. */
  const tap = async (button: HTMLElement) => act(async () => void fireEvent.click(button.closest("td")!));
  const said = () => screen.getByTestId("board-why-region").textContent;

  it("says why in the page, not only in a tooltip, and keeps the button disabled and named as before", async () => {
    await boardWith([slot(8), { ...slot(9, false), className: "Yoga Flow" } as never, { ...slot(10, false), outside: true } as never, { ...slot(11, false), blocked: true }]);
    const [eight, nine, ten, eleven] = cells();
    for (const shut of [nine, ten, eleven]) {
      expect(shut.hasAttribute("disabled")).toBe(true);
      // A tap passes through the disabled button to its cell, which hears it.
      expect(shut.className).toMatch(/\bdisabled:pointer-events-none\b/);
    }
    expect(eleven.getAttribute("aria-label")).toBe("Badminton Court 1, 11:00 AM: Unavailable");
    expect(said()).toBe("");

    await tap(nine);
    expect(screen.getByTestId("board-why").textContent).toContain("Badminton Court 1, 9:00 AM: Reserved for Yoga Flow");
    await tap(ten);
    expect(said()).toContain("Badminton Court 1, 10:00 AM: Outside opening hours");
    // A block by the venue is not explained: unavailable, as its tooltip says.
    await tap(eleven);
    expect(said()).toContain("Badminton Court 1, 11:00 AM: Unavailable");
    // OK puts it away, and choosing a free time does too.
    await act(async () => screen.getByRole("button", { name: "OK" }).click());
    expect(said()).toBe("");
    await tap(nine);
    await act(async () => void fireEvent.click(eight, { detail: 1 }));
    expect(screen.queryByTestId("board-why")).toBeNull();
  });

  it("says a closed day's reason, and that a time has gone", async () => {
    const tomorrow = addDays(todayISO(), 1);
    // A closed day's times come shut, none to queue for.
    await boardWith([{ ...slot(8, false), blocked: true }, { ...slot(9, false), blocked: true }], { date: tomorrow, closure: { date: tomorrow, reason: "Public holiday" } });
    await tap(cells()[0]);
    expect(said()).toContain("Badminton Court 1, 8:00 AM: Closed: Public holiday");
    cleanup();
    // Midnight today is gone by the time the test runs.
    await boardWith([slot(0, false), slot(23)], { date: todayISO() });
    await tap(cells()[0]);
    expect(said()).toContain("Badminton Court 1, 12:00 AM: Past: this time has gone");
  });
});
