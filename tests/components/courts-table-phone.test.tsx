// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { CourtsTab } from "../../src/components/admin/CourtsTab";

/**
 * B321 (the journey walk of 19 December 2026): on a phone the courts table was 620 px wide, so each court's Peak price,
 * Save and *Rates for all* were off the right of the screen with nothing to say so. Below sm each court is a card: every
 * field with its column's name over it and Save at its foot, the table's head not shown; from sm, the table as before. The
 * same fields and the same Save, in the same order.
 */
const json = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => body });
const court = (id: number, name: string) => ({ id, venueId: 7, name, sport: "badminton", capacity: 1, offPeakRate: 20, peakRate: 30, memberOffPeakRate: null, memberPeakRate: null, deposit: 0, activities: [], unmanned: false });
const venues = [{ id: 7, name: "Arena", courts: [court(1, "Court 1"), court(2, "Court 2")] }] as never;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 0))));

beforeEach(() => {
  window.history.replaceState(null, "", "/admin");
  vi.stubGlobal("fetch", vi.fn(async () => json({}, 404)));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const classes = (el: Element | null) => (el?.getAttribute("class") ?? "").split(/\s+/);

describe("the courts and their rates on a phone", () => {
  it("draws each court as a card, every field named over it, Save at its foot, and the table from sm", async () => {
    render(<CourtsTab venues={venues} onVenuesChange={() => {}} />);
    await settle();
    const table = screen.getByTestId("court-rates-table");
    // No fixed width on a phone: nothing off the screen.
    expect(classes(table)).not.toContain("min-w-[620px]");
    expect(classes(table)).toEqual(expect.arrayContaining(["block", "sm:table", "sm:min-w-[620px]"]));
    expect(classes(table.querySelector("thead"))).toEqual(expect.arrayContaining(["hidden", "sm:table-header-group"]));
    const row = within(table).getByDisplayValue("Court 1").closest("tr")!;
    expect(classes(row)).toEqual(expect.arrayContaining(["grid", "sm:table-row"]));
    for (const cell of row.querySelectorAll("td")) expect(classes(cell)).toEqual(expect.arrayContaining(["block", "sm:table-cell"]));
    // Each field with its column's name over it in the card, where the head is not shown.
    const named = [...row.querySelectorAll("td > span[aria-hidden]")].map((s) => s.textContent);
    expect(named).toEqual(["Court", "Sport", "Off-peak (RM/hr)", "Peak (RM/hr)", "Member off-peak", "Member peak", "Capacity", "Deposit (RM)", "Door"]);
    for (const s of row.querySelectorAll("td > span[aria-hidden]")) expect(classes(s)).toContain("sm:hidden");
    // Peak, Save and the rates for every court of the sport are in the card, Save's cell across it at the foot.
    expect(within(row).getByLabelText(/^Peak \(RM\/hr\).*Court 1/)).toBeTruthy();
    const save = within(row).getByRole("button", { name: "Save" });
    expect(within(row).getByRole("button", { name: /all 2/i })).toBeTruthy();
    expect(classes(save.closest("td"))).toContain("col-span-2");
    expect(save.closest("td")).toBe(row.lastElementChild);
  });
});
