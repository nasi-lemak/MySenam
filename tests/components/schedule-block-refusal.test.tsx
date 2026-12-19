// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { ScheduleTab } from "../../src/components/admin/ScheduleTab";
import { bookingsChanged } from "../../src/components/admin/place";

/**
 * The court schedule over a booking (OPS-6, OPS-13; docs/features/venue-operations.md#blocking-time-on-the-court-schedule):
 * a block refused because bookings hold the time is said with their codes and the exact-time form stays as typed; a
 * block that went around a booking says so; classes and courts out of service in the way are named too (B130); each cell is named by court, time and state, after the count or code drawn in it where there is one (B188).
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

describe("blocking over a class or a court out of service (B130)", () => {
  it("names the class and the outage in the refusal, beside any booking", async () => {
    blockAnswer = {
      status: 409,
      body: {
        error: "In the way at that time: …",
        code: "BLOCKED_BY_BOOKINGS",
        bookings: ["MS-HELD01"],
        classes: [{ id: 3, name: "Junior squad", start: 1080, end: 1140 }],
        outages: [{ id: 4, startsOn: "2026-12-20", endsOn: null, reason: "Resurfacing" }],
      },
    };
    await show();
    await act(async () => screen.getByText("Block an exact time…").click());
    await act(async () => screen.getByText("Block it").click());
    expect(screen.getByTestId("schedule-error").textContent).toBe(
      "Not blocked: MS-HELD01, the class Junior squad (6:00 PM–7:00 PM), the court out of service (Resurfacing) at that time. A block never covers what is booked or scheduled: move or cancel it first."
    );
    expect(screen.getByText("Block it")).toBeTruthy();
  });

  it("names a class alone, where no booking is in the way", async () => {
    blockAnswer = { status: 409, body: { error: "In the way at that time: …", code: "BLOCKED_IN_THE_WAY", bookings: [], classes: [{ id: 3, name: "Junior squad", start: 1080, end: 1140 }], outages: [] } };
    await show();
    await act(async () => screen.getByText("Block an exact time…").click());
    await act(async () => screen.getByText("Block it").click());
    expect(screen.getByTestId("schedule-error").textContent).toContain("the class Junior squad (6:00 PM–7:00 PM)");
  });

  it("says a block went around a class", async () => {
    blockAnswer = { status: 200, body: { changed: 1, around: [], aroundClasses: [{ id: 3, name: "Junior squad", start: 1080, end: 1140 }], aroundOutages: [] } };
    await show();
    await act(async () => screen.getByText("Block an exact time…").click());
    await act(async () => screen.getByText("Block it").click());
    expect(screen.getByTestId("schedule-notice").textContent).toBe("Blocked around the class Junior squad (6:00 PM–7:00 PM): that time stays as it is.");
  });
});

describe("the schedule's cells", () => {
  it("are named by court, time and state", async () => {
    await show();
    const table = screen.getByRole("table");
    const names = within(table)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"));
    // A booking's code drawn in the cell (HELD01) starts its name, so it can be said as seen (B188); a sign (·, ⛔) is not said.
    expect(names).toEqual(["Court 7, 6:00 PM, free", "HELD01 — Court 7, 7:00 PM, Booked: MS-HELD01", "Court 7, 8:00 PM, blocked"]);
    await act(async () => fireEvent.click(within(table).getByRole("button", { name: "Court 7, 6:00 PM, free" })));
    expect(screen.getByTestId("free-cell-choice")).toBeTruthy();
  });

  it("write the chosen day out beside the date field", async () => {
    await show();
    expect(screen.getAllByTestId("date-words")[0].getAttribute("data-words")).toMatch(/\d{4}$/);
  });
});

describe("a blocked cell", () => {
  const deletes = () => fetchMock.mock.calls.filter((c) => String(c[0]).startsWith("/api/admin/blocks") && c[1]?.method === "DELETE").map((c) => JSON.parse(String(c[1].body)));

  it("says why it is blocked and releases it only from Release; Cancel leaves it blocked", async () => {
    slots.courts[0].slots[2] = { minute: 1200, hour: 20, status: "blocked", booked: 0, blockReason: "Net repair" } as (typeof slots.courts)[0]["slots"][number];
    try {
      await show();
      const cell = within(screen.getByRole("table")).getByRole("button", { name: "Court 7, 8:00 PM, blocked" });
      await act(async () => fireEvent.click(cell));
      const choice = screen.getByTestId("blocked-cell-choice");
      expect(choice.textContent).toContain("Court 7, 8:00 PM: blocked (Net repair). Release it to put it back on sale?");
      expect(deletes()).toEqual([]);
      await act(async () => fireEvent.click(within(choice).getByRole("button", { name: "Cancel" })));
      expect(screen.queryByTestId("blocked-cell-choice")).toBeNull();
      expect(deletes()).toEqual([]);
      await act(async () => fireEvent.click(cell));
      await act(async () => fireEvent.click(within(screen.getByTestId("blocked-cell-choice")).getByRole("button", { name: "Release" })));
      expect(deletes()).toEqual([{ courtId: 7, date: expect.any(String), hours: [20] }]);
      expect(screen.queryByTestId("blocked-cell-choice")).toBeNull();
    } finally {
      slots.courts[0].slots[2] = { minute: 1200, hour: 20, status: "blocked", booked: 0 };
    }
  });

  it("says when no reason was given", async () => {
    await show();
    await act(async () => fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: "Court 7, 8:00 PM, blocked" })));
    expect(screen.getByTestId("blocked-cell-choice").textContent).toContain("Court 7, 8:00 PM: blocked, no reason given.");
  });

  it("keeps a refusal said when the schedule reads itself again", async () => {
    blockAnswer = { status: 409, body: { error: "Booked at that time: MS-HELD01.", code: "BLOCKED_BY_BOOKINGS", bookings: ["MS-HELD01"] } };
    await show();
    await act(async () => fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: "Court 7, 6:00 PM, free" })));
    await act(async () => fireEvent.click(within(screen.getByTestId("free-cell-choice")).getByRole("button", { name: "Block" })));
    expect(screen.getByTestId("schedule-error").textContent).toContain("MS-HELD01");
    await act(async () => {
      bookingsChanged();
    });
    await act(async () => {});
    expect(screen.getByTestId("schedule-error").textContent).toContain("MS-HELD01");
  });
});

describe("a past cell (B258)", () => {
  const posts = () => fetchMock.mock.calls.filter((c) => String(c[0]).startsWith("/api/admin/blocks") && c[1]?.method === "POST").map((c) => JSON.parse(String(c[1].body)));

  it("blocks nothing on a tap: it says the time has passed, and blocks only from Block anyway", async () => {
    const was = slots.courts[0].slots[0];
    slots.courts[0].slots[0] = { minute: 1080, hour: 18, status: "past", booked: 0 };
    try {
      await show();
      const cell = within(screen.getByRole("table")).getByRole("button", { name: "Court 7, 6:00 PM, past" });
      await act(async () => fireEvent.click(cell));
      expect(posts()).toEqual([]);
      const choice = screen.getByTestId("past-cell-choice");
      expect(choice.textContent).toContain("Court 7, 6:00 PM has passed: nobody can book it now, so there is nothing to block.");
      await act(async () => fireEvent.click(within(choice).getByRole("button", { name: "Cancel" })));
      expect(screen.queryByTestId("past-cell-choice")).toBeNull();
      expect(posts()).toEqual([]);
      await act(async () => fireEvent.click(cell));
      await act(async () => fireEvent.click(within(screen.getByTestId("past-cell-choice")).getByRole("button", { name: "Block anyway" })));
      expect(posts()).toEqual([{ courtId: 7, date: expect.any(String), hours: [18] }]);
      expect(screen.queryByTestId("past-cell-choice")).toBeNull();
    } finally {
      slots.courts[0].slots[0] = was;
    }
  });
});
