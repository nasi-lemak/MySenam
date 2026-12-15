// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";

import { ScheduleTab, scheduleCellName } from "../../src/components/admin/ScheduleTab";
import { staffTranslator } from "../../src/lib/staff-i18n";

/**
 * The court schedule's cells say what they show (B188, the owner's decision D18; docs/features/venue-operations.md):
 * a shared court's count (*0/25*) or a booking's code starts the cell's name, so a voice-control user saying what they
 * see reaches it (WCAG 2.5.3, Label in Name), and the court, time and state follow, as OPS-13 named them.
 */

const slots = {
  courts: [
    {
      court: { id: 1, name: "Court 1", sport: "badminton", capacity: 1, venueId: 1 },
      grid: 60,
      slots: [
        { minute: 900, hour: 15, status: "free", booked: 0 },
        { minute: 960, hour: 16, status: "booked", booked: 1, bookingCode: "MS-K7QD2P" },
        { minute: 1020, hour: 17, status: "free", booked: 0, partly: true },
      ],
      entries: [],
    },
    {
      court: { id: 2, name: "Pool lanes", sport: "swimming", capacity: 25, venueId: 1 },
      grid: 60,
      slots: [
        { minute: 900, hour: 15, status: "free", booked: 0 },
        { minute: 960, hour: 16, status: "booked", booked: 12 },
        { minute: 1020, hour: 17, status: "free", booked: 3, blockedPlaces: 5 },
      ],
      entries: [],
    },
  ],
};

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => (url.startsWith("/api/admin/slots") ? slots : {}) }))
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function show() {
  render(<ScheduleTab venues={[{ id: 1, name: "Arena MySenam", courts: [] } as never]} />);
  await act(async () => {});
  return within(screen.getByRole("table"));
}

describe("a schedule cell's name", () => {
  it("starts with the count drawn in a shared court's cell, then court, time and places taken", async () => {
    const table = await show();
    const cells = table.getAllByRole("button");
    const shared = cells.slice(3);
    expect(shared.map((b) => b.textContent)).toEqual(["0/25", "12/25", "3/20"]);
    expect(shared.map((b) => b.getAttribute("aria-label"))).toEqual([
      "0/25 — Pool lanes, 3:00 PM, 0 of 25 places taken",
      "12/25 — Pool lanes, 4:00 PM, 12 of 25 places taken",
      "3/20 — Pool lanes, 5:00 PM, 3 of 20 places taken",
    ]);
    // Each name begins with what is drawn, so saying it reaches the cell.
    for (const b of shared) expect(b.getAttribute("aria-label")!.startsWith(b.textContent!)).toBe(true);
    expect(table.getByRole("button", { name: /^0\/25/ })).toBe(shared[0]);
  });

  it("starts with a booking's code where the code is drawn, and keeps a sign out of it", async () => {
    const table = await show();
    const [free, booked, partly] = table.getAllByRole("button");
    expect(booked.textContent).toBe("K7QD2P");
    expect(booked.getAttribute("aria-label")).toBe("K7QD2P — Court 1, 4:00 PM, Booked: MS-K7QD2P");
    // A dot or a half is a sign, not words: the state says it.
    expect([free.textContent, free.getAttribute("aria-label")]).toEqual(["·", "Court 1, 3:00 PM, free"]);
    expect([partly.textContent, partly.getAttribute("aria-label")]).toEqual(["½", "Court 1, 5:00 PM, free"]);
  });

  it("holds every cell's drawn words within its name, word for word, as axe's label-in-name rule reads them", async () => {
    // axe's *label-content-name-mismatch* needs the browser's layout to find the drawn text, which jsdom does not have;
    // its test is the same: the drawn words, split where axe splits them, appear in order within the name's words.
    // A sign drawn alone (·, ½, ⛔) is not text axe compares, as it is not here: only letters and digits are words.
    const words = (s: string) => s.toLowerCase().split(/[^\p{L}\p{Nd}]+/u).filter(Boolean);
    const within = (name: string[], shown: string[]) => shown.length === 0 || name.some((_, i) => shown.every((w, k) => name[i + k] === w));
    const table = await show();
    const cells = table.getAllByRole("button");
    for (const b of cells) expect(within(words(b.getAttribute("aria-label")!), words(b.textContent!)), b.getAttribute("aria-label")!).toBe(true);
    // The names before this change, by court first, did not hold *0/25* in order: the check tells them apart.
    expect(within(words("Pool lanes, 3:00 PM, 0 of 25 places taken"), words("0/25"))).toBe(false);
  });

  it("is said in the dashboard's other languages the same way round", () => {
    const parts = { court: "Gelanggang 1", time: "3:00 PTG", state: "0 daripada 25 tempat diambil" };
    expect(scheduleCellName(staffTranslator("ms"), "0/25", parts)).toBe("0/25 — Gelanggang 1, 3:00 PTG, 0 daripada 25 tempat diambil");
    expect(scheduleCellName(staffTranslator("zh"), "0/25", { court: "1号场", time: "下午3:00", state: "已订 0/25" })).toBe("0/25 — 1号场，下午3:00，已订 0/25");
    expect(scheduleCellName(staffTranslator("en"), "⛔", { court: "Court 1", time: "3:00 PM", state: "blocked" })).toBe("Court 1, 3:00 PM, blocked");
  });
});
