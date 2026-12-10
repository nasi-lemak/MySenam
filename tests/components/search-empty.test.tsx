// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import SearchClient from "../../src/app/search/SearchClient";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * Court search with nothing to show (docs/features/discovery.md#search-defaults-and-empty-results): no activity chosen
 * is asked for, never filled in with one; an empty search says its real cause where the search knows it; and a search
 * still answering once somebody has left the page writes nothing into the address of the page they are on.
 */

const DATE = addDays(todayISO(), 1);
let reply: Record<string, unknown>;
let calls: string[];
let hold: Promise<void> | null;

beforeEach(() => {
  calls = [];
  hold = null;
  reply = {};
  window.history.replaceState(null, "", "/search");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (String(url).startsWith("/api/search")) calls.push(url);
      if (hold) await hold;
      const q = new URLSearchParams(url.split("?")[1]);
      return {
        ok: true,
        json: async () => ({ date: DATE, sport: q.get("sport"), people: 1, results: [], walkIns: [], counted: false, areas: ["Shah Alam"], covers: {}, needsArea: false, why: null, ...reply }),
      };
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settle = async () => {
  for (let i = 0; i < 4; i++) await act(async () => {});
};

describe("search with no activity chosen", () => {
  it("asks for one where several are offered, and searches nothing until then", async () => {
    render(<SearchClient sports={["badminton", "futsal"]} start={{ date: DATE }} />);
    await settle();
    expect(screen.getByTestId("search-choose").textContent).toBe("Choose an activity above to see what's free.");
    expect(calls).toHaveLength(0);
  });

  it("searches the one activity there is", async () => {
    render(<SearchClient sports={["futsal"]} start={{ date: DATE }} />);
    await settle();
    expect(screen.queryByTestId("search-choose")).toBeNull();
    expect(new URLSearchParams(calls[0].split("?")[1]).get("sport")).toBe("futsal");
  });
});

describe("why a search found nothing", () => {
  it("says no booking here takes so many people, and the most one does", async () => {
    reply = { why: "party", most: 4, counted: true };
    render(<SearchClient sports={["badminton"]} start={{ sport: "badminton", date: DATE, people: 6 }} />);
    await settle();
    expect(screen.getByText("No badminton here takes 6 people in one booking: the most is 4. Book for fewer, or make two bookings.")).toBeTruthy();
  });

  it("says no venue in the area offers the activity, rather than to try another time", async () => {
    reply = { why: "noVenue" };
    render(<SearchClient sports={["badminton"]} start={{ sport: "badminton", date: DATE, area: "Shah Alam" }} />);
    await settle();
    expect(screen.getByText("No venue offers badminton in that area.")).toBeTruthy();
  });

  it("says nothing is free in that window where the cause is the time", async () => {
    render(<SearchClient sports={["badminton"]} start={{ sport: "badminton", date: DATE }} />);
    await settle();
    expect(screen.getByText(/Nothing free for badminton in that window/)).toBeTruthy();
  });
});

describe("leaving the page while it searches", () => {
  it("writes nothing into the address of the page somebody has gone on to", async () => {
    let release = () => {};
    hold = new Promise<void>((r) => (release = r));
    reply = { counted: true };
    render(<SearchClient sports={["badminton"]} start={{ sport: "badminton", date: DATE }} />);
    await settle();
    // Gone on to a venue before the answer came.
    window.history.replaceState(null, "", "/venue/9?date=2026-12-11");
    release();
    await settle();
    expect(`${window.location.pathname}${window.location.search}`).toBe("/venue/9?date=2026-12-11");
  });
});
