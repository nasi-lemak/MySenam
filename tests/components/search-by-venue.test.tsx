// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import SearchClient from "../../src/app/search/SearchClient";
import { readSearchExtras, searchQuery } from "../../src/app/search/search-address";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * Court search grouped by venue (DSC-15; docs/features/discovery.md#results-by-venue): one card per venue in the
 * server's order, with where it is, the lowest price among its free times for the slot asked, in the activity's own unit
 * (each the server's price for that slot, as the quote prices it: B141), and its free times as chips under it, each
 * straight to booking it; and the wish to host
 * a game carried through search to the venue (B127).
 */

const DATE = addDays(todayISO(), 1);
const court = (id: number, venueId: number, rate: number, more: Record<string, unknown> = {}) => ({
  id,
  venueId,
  name: `Court ${id}`,
  sport: "badminton",
  offPeakRate: rate,
  peakRate: rate + 8,
  capacity: 1,
  activities: [],
  noun: null,
  perPlayer: false,
  flatRate: false,
  ...more,
});
const venue = (id: number, name: string, area: string) => ({ id, name, area, amenities: [], access: "public" });
const ARENA = venue(3, "Arena PJ", "Petaling Jaya");
const HALL = venue(5, "Hall Cheras", "Cheras");
const at = (v: ReturnType<typeof venue>, c: ReturnType<typeof court>, startMin: number, totalPrice: number, distanceKm?: number) => ({
  venue: v,
  court: c,
  startMin,
  endMin: startMin + 60,
  startHour: startMin / 60,
  endHour: startMin / 60 + 1,
  totalPrice,
  alsoFree: 0,
  pricesVary: false,
  needs: null,
  groups: [],
  ...(distanceKm !== undefined ? { distanceKm } : {}),
});

let results: unknown[];
let asked: URLSearchParams[];
beforeEach(() => {
  asked = [];
  window.history.replaceState(null, "", "/search");
  // Soonest first, as the server sends them: the two venues' times interleaved.
  results = [
    at(ARENA, court(31, 3, 12), 540, 12, 2.4),
    at(HALL, court(51, 5, 15), 540, 15, 6.1),
    at(ARENA, court(31, 3, 12), 600, 12, 2.4),
    at(HALL, court(52, 5, 18), 660, 18, 6.1),
  ];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(new URLSearchParams(url.split("?")[1]));
      return { ok: true, json: async () => ({ date: DATE, sport: "badminton", results, walkIns: [], counted: false, areas: ["Cheras", "Petaling Jaya"], covers: {}, needsArea: false }) };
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

describe("search results by venue", () => {
  it("gives each venue one card, in the order of its soonest time, with its times as chips under it", async () => {
    render(<SearchClient sports={["badminton"]} start={{ sport: "badminton", date: DATE }} />);
    await settle();
    const cards = within(screen.getByTestId("search-venues")).getAllByRole("listitem").filter((li) => li.dataset.testid?.startsWith("search-venue-"));
    expect(cards.map((c) => within(c).getByRole("heading").textContent)).toEqual(["Arena PJ", "Hall Cheras"]);
    expect(screen.getByTestId("search-count").textContent).toContain("2 venues with a time free");

    const arena = screen.getByTestId("search-venue-3");
    expect(arena.textContent).toContain("Petaling Jaya · 2.4 km");
    // The lowest price among its free times, for the slot asked, in the activity's unit: every one is RM12, so no "from".
    expect(within(arena).getByTestId("search-venue-price").textContent).toContain("Badminton · RM12 a court for 1 h");
    const times = within(arena).getAllByTestId("search-time");
    expect(times.map((l) => l.textContent)).toEqual(["Book 9:00 AM · RM12", "Book 10:00 AM · RM12"]);
    // Each chip straight to booking that time on the venue's grid; big enough for a thumb.
    expect(times[1].getAttribute("href")).toBe(`/venue/3?date=${DATE}&sport=badminton&court=31&start=600&minutes=60&via=marketplace`);
    expect(times[1].className).toContain("min-h-11");
    // The list of times is named by what it is: free for the length asked.
    expect(within(arena).getByRole("list", { name: "Free for 1 h:" })).toBeTruthy();

    const hall = screen.getByTestId("search-venue-5");
    expect(within(hall).getAllByTestId("search-time").map((l) => l.getAttribute("href")!.match(/start=(\d+)/)![1])).toEqual(["540", "660"]);
    // RM15 at 9, RM18 at 11: the lowest, from.
    expect(within(hall).getByTestId("search-venue-price").textContent).toContain("from RM15 a court for 1 h");
  });

  it("says the lowest price among the times free for what was asked, never a taken court's (B141)", async () => {
    // Hall Cheras's RM15 court is taken: only its RM18 court is free, at 11. The venue's configured rate is not said.
    results = [at(HALL, court(52, 5, 18), 660, 18)];
    render(<SearchClient sports={["badminton"]} start={{ sport: "badminton", date: DATE }} />);
    await settle();
    const price = within(screen.getByTestId("search-venue-5")).getByTestId("search-venue-price").textContent;
    expect(price).toContain("Badminton · RM18 a court for 1 h");
    expect(price).not.toMatch(/RM15|court-hour/);
  });

  it("keeps the activity's unit and the length asked (B141)", async () => {
    const gym = (id: number, startMin: number, totalPrice: number, more: Record<string, unknown> = {}) => ({
      ...at(ARENA, court(id, 3, 8, { sport: "gym", capacity: 30, perPlayer: true }), startMin, totalPrice),
      endMin: startMin + 90,
      ...more,
    });
    results = [gym(31, 540, 12), gym(31, 600, 12)];
    render(<SearchClient sports={["gym"]} start={{ sport: "gym", date: DATE, minutes: 90 }} />);
    await settle();
    expect(screen.getByTestId("search-venue-price").textContent).toContain("RM12 a player for 1 h 30 min");
    cleanup();
    // A lane with places, for three people together: the price is theirs, said as such.
    const lane = court(41, 5, 4, { sport: "swimming", capacity: 6, noun: "lane" });
    results = [{ ...at(HALL, lane, 540, 12), forPeople: 3 }];
    render(<SearchClient sports={["swimming"]} start={{ sport: "swimming", date: DATE, people: 3 }} />);
    await settle();
    expect(screen.getByTestId("search-venue-price").textContent).toContain("Swimming · RM12 for 3 people for 1 h");
  });

  it("keeps the cards by venue when sorted cheapest, in the server's order", async () => {
    results = [at(HALL, court(51, 5, 10), 660, 10), at(ARENA, court(31, 3, 12), 540, 12), at(HALL, court(51, 5, 10), 540, 10)];
    render(<SearchClient sports={["badminton"]} start={{ sport: "badminton", date: DATE, sort: "cheapest" }} />);
    await settle();
    expect(asked.at(-1)!.get("sort")).toBe("cheapest");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Hall Cheras", "Arena PJ"]);
    // A venue's times in the order of the day, whatever order they came in.
    expect(within(screen.getByTestId("search-venue-5")).getAllByTestId("search-time").map((l) => l.textContent)).toEqual(["Book 9:00 AM · RM10", "Book 11:00 AM · RM10"]);
  });
});

describe("booking a court to host a game, through search (B127)", () => {
  it("keeps the wish to host in the address and carries it to the venue chosen", async () => {
    render(<SearchClient sports={["badminton"]} start={{ sport: "badminton", date: DATE, host: true }} />);
    await settle();
    expect(new URLSearchParams(window.location.search).get("host")).toBe("1");
    for (const chip of screen.getAllByTestId("search-time")) expect(chip.getAttribute("href")).toContain("&host=1&");
  });

  it("carries nothing of hosting when nobody asked to host", async () => {
    render(<SearchClient sports={["badminton"]} start={{ sport: "badminton", date: DATE }} />);
    await settle();
    expect(new URLSearchParams(window.location.search).get("host")).toBeNull();
    for (const chip of screen.getAllByTestId("search-time")) expect(chip.getAttribute("href")).not.toContain("host=");
  });

  it("reads back the wish it writes, and nothing else as one", () => {
    const query = searchQuery({ sport: "badminton", date: DATE, fromHour: 6, toHour: 23, minutes: 60, area: "", near: null, has: [], sort: "soonest", people: 1, way: null, host: true });
    expect(new URLSearchParams(query).get("host")).toBe("1");
    expect(readSearchExtras(Object.fromEntries(new URLSearchParams(query)))).toMatchObject({ host: true });
    expect(readSearchExtras({ host: "yes" }).host).toBeUndefined();
  });
});
