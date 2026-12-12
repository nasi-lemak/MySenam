// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import { DateHoursRow } from "../../src/components/admin/DateHoursRow";
import type { ManagedVenue } from "../../src/components/admin/shared";
import type { DateHoursPreview } from "../../src/lib/date-hours";

/**
 * Special hours for one date on the dashboard (lib/date-hours.ts, ADR 0104): the dates set listed, several courts with
 * the same hours as one line; *Check what changes* shows each court's day and what is on it outside the new hours,
 * with whether anything must be done first; *Save* only for exactly what was checked and nothing to do first; the
 * whole venue or chosen courts sent.
 */

const VENUE = {
  id: 3,
  name: "Holiday Hall",
  openMin: 480,
  closeMin: 1320,
  courts: [
    { id: 11, name: "Court 1" },
    { id: 12, name: "Court 2" },
  ],
} as unknown as ManagedVenue;

const LISTED = [
  { id: 1, date: "2027-01-01", courtId: null, court: null, openMin: 720, closeMin: 1320, reason: "New Year" },
  { id: 2, date: "2027-01-02", courtId: 11, court: "Court 1", openMin: 360, closeMin: 1500, reason: null },
  { id: 3, date: "2027-01-02", courtId: 12, court: "Court 2", openMin: 360, closeMin: 1500, reason: null },
];

const NEEDS: DateHoursPreview = {
  date: "2027-01-05",
  changes: [{ courtId: 11, court: "Court 1", before: { start: 480, end: 1320 }, after: { start: 720, end: 1080 }, newlyOpen: [], newlyShut: [{ start: 480, end: 720 }, { start: 1080, end: 1320 }] }],
  affected: [
    { kind: "booking", ref: "MS-AB12", courtId: 11, court: "Court 1", startMin: 540, endMin: 600, action: "move_or_cancel" },
    { kind: "block", ref: "Floor cleaning", courtId: 11, court: "Court 1", startMin: 480, endMin: 540, action: "none" },
  ],
  actionNeeded: true,
};
const CLEAR: DateHoursPreview = { ...NEEDS, affected: [NEEDS.affected[1]], actionNeeded: false };

let sent: { url: string; method: string; body: unknown }[];
let previewAnswer: DateHoursPreview;
const json = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => body });

beforeEach(() => {
  sent = [];
  previewAnswer = NEEDS;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET") return json({ dateHours: LISTED });
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      sent.push({ url, method, body });
      if (method === "POST" && body?.preview) return json({ preview: previewAnswer });
      if (method === "POST") return json({ saved: [{ id: 9 }], preview: previewAnswer, offersLetGo: 0 }, 201);
      return json({ ok: true });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

const click = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};
const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

describe("special hours for one date", () => {
  it("lists the dates set, several courts with the same hours on one line", async () => {
    render(<DateHoursRow venue={VENUE} />);
    await act(async () => {});
    const list = screen.getByRole("list", { name: "Special hours set" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain("Whole venue");
    expect(items[0].textContent).toContain("12:00 PM–10:00 PM");
    expect(items[0].textContent).toContain("New Year");
    expect(items[1].textContent).toContain("Court 1, Court 2");
    expect(items[1].textContent).toContain("6:00 AM–1:00 AM");
  });

  it("checks before saving: what is in the way is shown, and saving waits until nothing needs doing", async () => {
    render(<DateHoursRow venue={VENUE} />);
    await act(async () => {});
    expect(button("Save special hours").disabled).toBe(true);
    expect(button("Check what changes").disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Date", { selector: "input" }), { target: { value: "2027-01-05" } });
    fireEvent.change(screen.getByLabelText("Opens on that date"), { target: { value: "12:00" } });
    fireEvent.change(screen.getByLabelText("Closes on that date"), { target: { value: "18:00" } });
    await click("Check what changes");
    expect(sent[0]).toMatchObject({ url: "/api/admin/venues/3/date-hours", method: "POST", body: { date: "2027-01-05", openMin: 720, closeMin: 1080, courtIds: null, preview: true } });
    const preview = screen.getByTestId("date-hours-preview");
    expect(preview.textContent).toContain("Court 1: 8:00 AM–10:00 PM → 12:00 PM–6:00 PM");
    expect(preview.textContent).toContain("newly closed 8:00 AM–12:00 PM, 6:00 PM–10:00 PM");
    expect(preview.textContent).toContain("Booking MS-AB12 · Court 1 · 9:00 AM–10:00 AM · move or cancel it first");
    expect(preview.textContent).toContain("Blocked time Floor cleaning · Court 1 · 8:00 AM–9:00 AM · nothing to do");
    expect(preview.textContent).toContain("Action needed");
    expect(preview.textContent).toContain("Saving never cancels, moves or refunds");
    expect(button("Save special hours").disabled).toBe(true);

    // Once the booking is dealt with, checked again: saved.
    previewAnswer = CLEAR;
    await click("Check what changes");
    expect(screen.getByTestId("date-hours-preview").textContent).toContain("Nothing needs doing first");
    expect(button("Save special hours").disabled).toBe(false);
    // Any change to the form asks for a fresh check.
    fireEvent.change(screen.getByLabelText("Reason (optional)"), { target: { value: "Staff training" } });
    expect(button("Save special hours").disabled).toBe(true);
    expect(screen.queryByTestId("date-hours-preview")).toBeNull();
    await click("Check what changes");
    await click("Save special hours");
    expect(sent[sent.length - 1]).toMatchObject({ method: "POST", body: { date: "2027-01-05", openMin: 720, closeMin: 1080, courtIds: null, reason: "Staff training" } });
    expect((sent[sent.length - 1].body as { preview?: boolean }).preview).toBeUndefined();
    expect(screen.getByRole("status").textContent).toMatch(/Special hours saved for .*Nothing was cancelled or refunded\./);
  });

  it("sends the courts chosen, and asks for one before checking", async () => {
    previewAnswer = CLEAR;
    render(<DateHoursRow venue={VENUE} />);
    await act(async () => {});
    fireEvent.change(screen.getByLabelText("Date", { selector: "input" }), { target: { value: "2027-01-06" } });
    fireEvent.change(screen.getByLabelText("For"), { target: { value: "courts" } });
    expect(button("Check what changes").disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Court 2"));
    await click("Check what changes");
    expect(sent[0].body).toMatchObject({ date: "2027-01-06", courtIds: [12] });
  });
});
