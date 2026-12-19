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
    // Said first, above the form it asks about, so it is in view on a phone (B309).
    expect(screen.getByTestId("search-choose").textContent).toBe("Choose an activity below to see what's free.");
    expect(screen.getByTestId("search-choose").compareDocumentPosition(screen.getByRole("searchbox")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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

describe("arriving with a search (B309)", () => {
  it("opens on what it found, the choices said in one line, and Change opens the form", async () => {
    reply = { results: [] };
    render(<SearchClient sports={["badminton", "futsal"]} start={{ sport: "badminton", date: DATE, fromHour: 17, toHour: 23, minutes: 60, near: { lat: 3.1, lng: 101.6, km: 10, where: null }, handed: true }} />);
    await settle();
    const summary = screen.getByTestId("search-summary");
    expect(summary.textContent).toContain("Badminton");
    expect(summary.textContent).toContain("Evening");
    expect(summary.textContent).toContain("Within 10 km of you");
    // No form above the answer: the activity's chooser is folded away, the empty answer straight under the line.
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.getByText(/Nothing within 10 km/)).toBeTruthy();
    await act(async () => void screen.getByRole("button", { name: "Change" }).click());
    await settle();
    expect(screen.queryByTestId("search-summary")).toBeNull();
    expect(screen.getByRole("searchbox")).toBeTruthy();
  });

  it("keeps the whole form open when the address carried no activity", async () => {
    render(<SearchClient sports={["badminton", "futsal"]} start={{ date: DATE, handed: false }} />);
    await settle();
    expect(screen.queryByTestId("search-summary")).toBeNull();
    expect(screen.getByRole("searchbox")).toBeTruthy();
  });
});
