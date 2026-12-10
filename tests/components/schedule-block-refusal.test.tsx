// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { ScheduleTab } from "../../src/components/admin/ScheduleTab";

/**
 * The court schedule over a booking (OPS-6, OPS-13; docs/features/venue-operations.md#blocking-time-on-the-court-schedule):
 * a block refused because bookings hold the time is said with their codes and the exact-time form stays as typed; a
 * block that went around a booking says so; each cell is named by court, time and state, not by the mark drawn in it.
 */

const slots = {
  courts: [
    {
      court: { id: 7, name: "Court 7", sport: "badminton", capacity: 1, venueId: 1 },
      grid: 60,
      slots: [
        { minute: 1080, hour: 18, status: "free", booked: 0 },
        { minute: 1140, hour: 19, status: "booked", booked: 1, bookingCode: "MS-HELD01" },
        { minute: 1200, hour: 20, status: "blocked", booked: 0 },
      ],
      entries: [],
    },
  ],
};

let blockAnswer: { status: number; body: object };
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  blockAnswer = { status: 200, body: { changed: 1, around: [] } };
  fetchMock = vi.fn(async (url: string, init?: { method?: string }) => {
    if (url.startsWith("/api/admin/blocks") && init?.method === "POST")
      return { ok: blockAnswer.status < 400, status: blockAnswer.status, json: async () => blockAnswer.body };
    return { ok: true, status: 200, json: async () => (url.startsWith("/api/admin/slots") ? slots : {}) };
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function show() {
  render(<ScheduleTab venues={[{ id: 1, name: "Arena MySenam", courts: [] } as never]} />);
  await act(async () => {});
}

describe("blocking over a booking on the court schedule", () => {
  it("says the refusal with the booking's code and keeps the exact-time form open", async () => {
    blockAnswer = { status: 409, body: { error: "Booked at that time: MS-HELD01. Move or cancel the booking first.", code: "BLOCKED_BY_BOOKINGS", bookings: ["MS-HELD01"] } };
    await show();
    await act(async () => screen.getByText("Block an exact time…").click());
    await act(async () => screen.getByText("Block it").click());
    const said = screen.getByTestId("schedule-error");
    expect(said.getAttribute("role")).toBe("alert");
    expect(said.textContent).toBe("Not blocked: MS-HELD01 booked at that time. A block never covers a booking: move or cancel it first.");
    // The form is still there, as typed.
    expect(screen.getByText("Block it")).toBeTruthy();
  });

  it("says which bookings a block went around", async () => {
    blockAnswer = { status: 200, body: { changed: 2, around: ["MS-HELD01"] } };
    await show();
    await act(async () => screen.getByText("Block an exact time…").click());
    await act(async () => screen.getByText("Block it").click());
    expect(screen.getByTestId("schedule-notice").textContent).toBe("Blocked around MS-HELD01: the booked time stays booked.");
    expect(screen.queryByText("Block it")).toBeNull();
  });
});

describe("the schedule's cells", () => {
  it("are named by court, time and state", async () => {
    await show();
    const table = screen.getByRole("table");
    const names = within(table)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual(["Court 7, 6:00 PM, free", "Court 7, 7:00 PM, Booked: MS-HELD01", "Court 7, 8:00 PM, blocked"]);
    await act(async () => fireEvent.click(within(table).getByRole("button", { name: "Court 7, 6:00 PM, free" })));
    expect(screen.getByTestId("free-cell-choice")).toBeTruthy();
  });

  it("write the chosen day out beside the date field", async () => {
    await show();
    expect(screen.getAllByTestId("date-words")[0].getAttribute("data-words")).toMatch(/\d{4}$/);
  });
});
