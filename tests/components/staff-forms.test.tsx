// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { ParticipantPicker } from "../../src/components/admin/ParticipantPicker";
import { FIRST_PAGE, ListFilter } from "../../src/components/admin/ListFilter";
import { CourtChangesFromDate } from "../../src/components/admin/DatedChanges";
import { CourtPeakLights } from "../../src/components/admin/CourtPeakLights";
import type { Court } from "../../src/lib/types";

/**
 * The staff dashboard's everyday forms, where staff type in somebody else's
 * details all day: Enter does the step the box belongs to and nothing else,
 * the browser does not fill in the staff member's own name, number or email,
 * a phone number gets the phone keypad, every box keeps a name you can see
 * once typing starts, a cleared search shows the whole list again, and a time
 * can be put in on a phone.
 */

let calls: { url: string; method: string; headers: Record<string, string>; body: unknown }[];
const json = (body: unknown, status = 200) => ({ ok: status < 300, status, json: async () => body });

beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url: String(url), method, headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (String(url).startsWith("/api/admin/participants") && method === "POST")
        return json({ participant: { id: 9, displayName: "Mei" } }, 201);
      if (String(url).startsWith("/api/admin/participants")) return json({ participants: [] });
      if (String(url).includes("court-changes")) return json({ courts: [] });
      return json({ ok: true });
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const enter = (el: Element) => fireEvent.keyDown(el, { key: "Enter", code: "Enter" });

describe("the participant picker inside another form (an induction, a waiting-list place, a court entry)", () => {
  async function openPicker(onSubmit: () => void) {
    render(
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit();
        }}
        // A browser's implicit submission, which jsdom does not do: Enter in a text box sends its form unless prevented.
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.defaultPrevented && e.target instanceof HTMLInputElement) e.currentTarget.requestSubmit();
        }}
      >
        <ParticipantPicker venueId={3} phone="0123000002" guardianName="Encik Rahman" />
        <button type="submit">Send the induction</button>
      </form>
    );
    await act(async () => void fireEvent.click(screen.getByText("For somebody on this number (a child)?")));
  }

  it("finds by the other guardian's number on Enter, and never sends the outer form", async () => {
    const submitted = vi.fn();
    await openPicker(submitted);
    await act(async () => void fireEvent.click(screen.getByText("An adult not on record asks to become a guardian of a child we know?")));
    const phone = screen.getByLabelText("A recorded guardian's number") as HTMLInputElement;
    expect(phone.type).toBe("tel");
    expect(phone.inputMode).toBe("tel");
    expect(phone.autocomplete).toBe("off");
    await act(async () => void fireEvent.change(phone, { target: { value: "0123000001" } }));
    const before = calls.length;
    let event!: boolean;
    await act(async () => void (event = enter(phone)));
    expect(submitted).not.toHaveBeenCalled();
    // fireEvent returns false when the handler called preventDefault: the browser's implicit submission does not happen.
    expect(event).toBe(false);
    const found = calls.slice(before);
    expect(found).toHaveLength(1);
    expect(found[0].url).toBe("/api/admin/participants?venueId=3");
    expect(found[0].headers["X-Booking-Phone"]).toContain("0123000001");
  });

  it("adds the new child on Enter in their name or birth year, with visible labels, and never sends the outer form", async () => {
    const submitted = vi.fn();
    await openPicker(submitted);
    await act(async () => void fireEvent.click(screen.getByText("Add somebody new on this number")));
    const name = screen.getByLabelText("Their first name") as HTMLInputElement;
    const year = screen.getByLabelText("Birth year (optional)") as HTMLInputElement;
    // Named by words on screen, not a placeholder that goes once typing starts.
    for (const box of [name, year]) {
      expect(box.placeholder).toBe("");
      expect(box.closest("label")?.textContent).toContain(box === name ? "Their first name" : "Birth year");
      expect(box.autocomplete).toBe("off");
    }
    // Enter with no name yet does nothing at all.
    await act(async () => void enter(name));
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    fireEvent.change(name, { target: { value: "Mei" } });
    fireEvent.change(year, { target: { value: "2015" } });
    let event!: boolean;
    await act(async () => void (event = enter(year)));
    expect(submitted).not.toHaveBeenCalled();
    expect(event).toBe(false);
    expect(calls.find((c) => c.method === "POST")).toMatchObject({
      url: "/api/admin/participants",
      body: { venueId: 3, displayName: "Mei", birthYear: 2015, guardianName: "Encik Rahman", guardianPhone: "0123000002" },
    });
  });
});

describe("a counter list's search (invoices, vouchers, receipts, memberships, passes)", () => {
  function Harness({ onChange }: { onChange: (q: typeof FIRST_PAGE) => void }) {
    return <ListFilter query={{ ...FIRST_PAGE, q: "Aminah" }} onChange={onChange} more={false} statuses={[]} />;
  }

  it("shows the whole list again as soon as the box is emptied, without Find", () => {
    const change = vi.fn();
    render(<Harness onChange={change} />);
    const box = screen.getByRole("searchbox") as HTMLInputElement;
    // The words applied are in the box (typed earlier); deleting them, or the browser's own ✕, empties it.
    fireEvent.change(box, { target: { value: "Amin" } });
    expect(change).not.toHaveBeenCalled();
    fireEvent.change(box, { target: { value: "" } });
    expect(change).toHaveBeenLastCalledWith({ q: "", status: "", page: 1 });
  });

  it("has a Clear button while a search is applied, and none without one", () => {
    const change = vi.fn();
    const { rerender } = render(<ListFilter query={FIRST_PAGE} onChange={change} more={false} statuses={[]} />);
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
    rerender(<ListFilter query={{ ...FIRST_PAGE, q: "Aminah", page: 3 }} onChange={change} more={false} statuses={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(change).toHaveBeenLastCalledWith({ q: "", status: "", page: 1 });
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("");
  });
});

describe("peak hours and lights times, typed on a phone", () => {
  const COURT = {
    id: 11,
    venueId: 3,
    name: "Court 1",
    sport: "badminton",
    offPeakRate: 20,
    peakRate: 30,
    memberOffPeakRate: null,
    memberPeakRate: null,
    activities: [],
    ownPeak: { weekday: { from: 1080, until: 1500 }, weekend: null },
    lights: null,
  } as unknown as Court;

  it("are the device's time picker in the dated rates form (a number pad has no ':'), and an end before its start is the next morning", async () => {
    render(<CourtChangesFromDate venueId={3} courts={[COURT]} />);
    await act(async () => {});
    fireEvent.change(screen.getByLabelText("From", { selector: "input" }), { target: { value: "2027-03-01" } });
    const box = screen.getByTestId("dated-peak-lights");
    await act(async () => void fireEvent.click(within(box).getByRole("checkbox")));
    const from = within(box).getByLabelText("Weekday peak: From") as HTMLInputElement;
    const until = within(box).getByLabelText("Weekday peak: Until") as HTMLInputElement;
    const lightsFrom = within(box).getByLabelText("Lights fee an hour: From") as HTMLInputElement;
    for (const f of [from, until, lightsFrom]) expect(f.type).toBe("time");
    expect(box.textContent).toContain("Peak hours left empty are the venue's");
    // 18:00 until 01:00, as it stands (25:00, the next morning), shown on the clock.
    expect(from.value).toBe("18:00");
    expect(until.value).toBe("01:00");
    fireEvent.change(within(box).getByLabelText("Weekend peak: From"), { target: { value: "17:00" } });
    fireEvent.change(within(box).getByLabelText("Weekend peak: Until"), { target: { value: "00:30" } });
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Preview prices" })));
    expect(calls.at(-1)?.body).toMatchObject({
      preview: true,
      peakLights: { ownPeak: { weekday: { from: 1080, until: 1500 }, weekend: { from: 1020, until: 1470 } }, lights: null },
    });
  });

  it("are the time picker in the courts' own peak hours, and a lights fee takes pence", async () => {
    render(<CourtPeakLights courts={[{ ...COURT, ownPeak: null } as unknown as Court]} onSaved={vi.fn()} />);
    const from = screen.getByLabelText("Court 1: weekday peak from") as HTMLInputElement;
    expect(from.type).toBe("time");
    expect((screen.getByLabelText("Court 1: lights from") as HTMLInputElement).type).toBe("time");
    expect((screen.getByLabelText("Court 1: lights fee an hour") as HTMLInputElement).inputMode).toBe("decimal");
    fireEvent.change(from, { target: { value: "19:00" } });
    fireEvent.change(screen.getByLabelText("Court 1: weekday peak until"), { target: { value: "01:00" } });
    await act(async () => void fireEvent.click(screen.getByText("Save")));
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ ownPeak: { weekday: { from: 1140, until: 1500 }, weekend: null }, lights: null });
  });
});
