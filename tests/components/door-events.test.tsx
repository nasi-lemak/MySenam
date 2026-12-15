// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { DoorEvents } from "../../src/components/admin/DoorEvents";

/**
 * The desk's recent door events (docs/features/venue-operations.md#recent-door-events): each event's status in words beside
 * its pill, the person by first name and initial, a booking by its code, the reason in words; an admission said to be
 * unconfirmed (MySenam cannot know they went through); *Reverse admission* only where the server says it may be, with a reason
 * from the list and a note for "something else", and what it gave back said afterwards; nothing at a venue with no door.
 */

const now = Date.now();
const at = (minAgo: number) => new Date(now - minAgo * 60_000).toISOString();
const base = { door: { id: 5, name: "Gym Floor" }, keyName: "Turnstile", bookingCode: null, reversal: null, reversible: null, recorded: false, person: null, entryId: null };
const page = (over: Record<string, unknown> = {}) => ({
  hasDoor: true,
  events: [
    { ...base, id: "d4", kind: "granted", at: at(1), reason: "pass", recorded: true, person: "Nur A.", entryId: 41, reversible: { until: at(-14) } },
    { ...base, id: "d3", kind: "denied", at: at(3), reason: "unknown_credential" },
    { ...base, id: "d2", kind: "granted", at: at(5), reason: "booking", recorded: true, person: "Siti B.", bookingCode: "MS-7K2P", entryId: null },
    {
      ...base,
      id: "r1",
      kind: "reversed",
      at: at(8),
      reason: "door_did_not_open",
      person: "Raj K.",
      entryId: 30,
      reversal: { id: 1, entryId: 30, at: at(8), by: "Dee Desk", reason: "door_did_not_open", note: "Arm stuck", restored: "pass_entry" },
    },
    { ...base, id: "d1", kind: "granted", at: at(40), reason: "membership", recorded: true, person: "Mei L.", entryId: 22, reversible: { why: "ENTRY_REVERSE_EXITED" } },
  ],
  next: null,
  suspension: null,
  reversalMinutes: 15,
  doors: [{ id: 5, name: "Gym Floor" }],
  reasons: ["door_did_not_open", "turned_back", "answer_lost", "scanned_by_mistake", "other"],
  ...over,
});

let answer: Record<string, unknown>;
let posts: Record<string, unknown>[];
let gets: string[];

beforeEach(() => {
  answer = page();
  posts = [];
  gets = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
      if (init?.method === "POST") {
        posts.push(JSON.parse(init.body ?? "{}"));
        return new Response(JSON.stringify({ ok: true, already: false, restored: "pass_entry", pass: { code: "P-1", remaining: 10 } }), { status: 200 });
      }
      gets.push(url);
      return new Response(JSON.stringify(answer), { status: 200 });
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the desk's door events", () => {
  it("says each event in words, names nobody in full, and says an admission is unconfirmed", async () => {
    render(<DoorEvents venues={[{ id: 9, name: "Gym" }]} />);
    const rows = await screen.findAllByTestId("door-event");
    expect(rows).toHaveLength(5);
    expect(within(rows[0]).getByText("Let in")).toBeTruthy();
    expect(within(rows[0]).getByText("Nur A.")).toBeTruthy();
    expect(within(rows[0]).getByText(/does not tell MySenam whether they went through/)).toBeTruthy();
    expect(within(rows[1]).getByText("Refused")).toBeTruthy();
    expect(within(rows[1]).getByText("Code not recognised")).toBeTruthy();
    expect(within(rows[2]).getByText("MS-7K2P")).toBeTruthy();
    expect(within(rows[3]).getByText("Admission reversed")).toBeTruthy();
    expect(within(rows[3]).getByText(/by Dee Desk/)).toBeTruthy();
    expect(within(rows[3]).getByText(/Arm stuck/)).toBeTruthy();
    // Only the first may be reversed now; the last says why not.
    expect(screen.getAllByRole("button", { name: /Reverse admission/ })).toHaveLength(1);
    expect(within(rows[4]).queryByRole("button", { name: /Reverse admission/ })).toBeNull();
    expect(gets[0]).toBe("/api/admin/door-events?venueId=9");
  });

  it("reverses with a reason from the list, a note needed for something else, and says what it gave back", async () => {
    render(<DoorEvents venues={[{ id: 9, name: "Gym" }]} />);
    fireEvent.click(await screen.findByRole("button", { name: /Reverse admission \(until/ }));
    const form = screen.getByTestId("reverse-form");
    const confirm = within(form).getByRole("button", { name: "Reverse admission" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.click(within(form).getByLabelText("Something else"));
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(form).getByRole("textbox"), { target: { value: "Gate jammed" } });
    expect(confirm.disabled).toBe(false);
    fireEvent.click(within(form).getByLabelText("The door or turnstile did not open"));
    fireEvent.click(confirm);
    await waitFor(() => expect(posts).toEqual([{ venueId: 9, entryId: 41, reason: "door_did_not_open", note: "Gate jammed" }]));
    expect((await screen.findByTestId("reverse-done")).textContent).toBe("Reversed. The pass entry was given back.");
  });

  it("filters by kind and door, says a security suspension, and shows nothing at a venue with no door", async () => {
    answer = page({ suspension: "security" });
    const { unmount } = render(<DoorEvents venues={[{ id: 9, name: "Gym" }]} />);
    expect((await screen.findByTestId("door-suspension")).textContent).toContain("doors let nobody in");
    fireEvent.change(screen.getByLabelText("Show"), { target: { value: "denied" } });
    await waitFor(() => expect(gets.some((u) => u.includes("kind=denied"))).toBe(true));
    fireEvent.change(screen.getByLabelText("Door"), { target: { value: "5" } });
    await waitFor(() => expect(gets.some((u) => u.includes("kind=denied") && u.includes("door=5"))).toBe(true));
    unmount();
    answer = { hasDoor: false };
    const { container } = render(<DoorEvents venues={[{ id: 9, name: "Gym" }]} />);
    await waitFor(() => expect(gets.length).toBeGreaterThan(3));
    expect(container.textContent).toBe("");
  });
});
