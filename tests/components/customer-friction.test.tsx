// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import SearchClient from "../../src/app/search/SearchClient";
import { readSearchExtras, searchQuery, widerKm } from "../../src/app/search/search-address";
import ClassesPage from "../../src/app/classes/page";
import GamesPage from "../../src/app/games/GamesClient";
import { LanguageProvider } from "../../src/components/Language";
import type { OpenGame } from "../../src/lib/games";
import { addDays, todayISO } from "../../src/lib/time";
import { CLOSE_HOUR, OPEN_HOUR } from "../../src/lib/types";

/**
 * Customer friction: a court search kept in the address, ways on from an
 * empty or failed search, Search handing its activity to Classes, a class's
 * confirmation saying when and where with a calendar entry and the booking's
 * link, and on Find a game: signing in back to the game, what came of joining
 * beside the game, and ending a weekly game only once asked.
 */

type Reply = { status?: number; body: unknown };
let routes: Record<string, Reply | ((url: string, init?: RequestInit) => Reply)>;
let calls: { url: string; method: string; body: unknown }[];

beforeEach(() => {
  calls = [];
  routes = {};
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const path = url.split("?")[0];
      const route = routes[`${method} ${path}`] ?? routes[path];
      const reply = typeof route === "function" ? route(url, init) : (route ?? { status: 404, body: {} });
      const status = reply.status ?? 200;
      return { ok: status < 300, status, json: async () => reply.body };
    })
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const settle = async () => {
  for (let i = 0; i < 4; i++) await act(async () => {});
};
const DAY = addDays(todayISO(), 2);
const searches = () => calls.filter((c) => c.url.startsWith("/api/search?")).map((c) => new URLSearchParams(c.url.split("?")[1]));

describe("court search in the address", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/search");
    routes["/api/search"] = { body: { results: [], areas: ["Bangsar", "Cheras"], covers: {}, needsArea: false } };
  });

  it("starts from every choice the address holds, and writes each change back", async () => {
    render(
      <SearchClient
        sports={["badminton", "futsal"]}
        start={{ sport: "badminton", date: DAY, fromHour: 17, toHour: 22, minutes: 90, area: "Bangsar", has: ["indoor", "parking", "bogus"], sort: "cheapest" }}
      />
    );
    await settle();
    const asked = searches().at(-1)!;
    expect(asked.get("minutes")).toBe("90");
    expect(asked.get("area")).toBe("Bangsar");
    expect(asked.get("has")).toBe("indoor,parking");
    expect(asked.get("sort")).toBe("cheapest");
    const address = new URLSearchParams(window.location.search);
    expect(window.location.pathname).toBe("/search");
    expect(Object.fromEntries(address)).toEqual({
      sport: "badminton",
      date: DAY,
      from: "17",
      to: "22",
      minutes: "90",
      area: "Bangsar",
      has: "indoor,parking",
      sort: "cheapest",
    });
    // A change is in the address at once, so Back from a venue comes back to it.
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /Futsal/ })));
    await settle();
    expect(new URLSearchParams(window.location.search).get("sport")).toBe("futsal");
  });

  it("reads back what it writes, and nothing it does not understand", () => {
    const query = searchQuery({
      sport: "padel",
      date: DAY,
      fromHour: 6,
      toHour: 11,
      minutes: 90,
      area: "Cheras",
      near: { lat: 3.1, lng: 101.6, km: 25, where: "Bangsar" },
      has: ["floodlit"],
      sort: "nearest",
      people: 3,
      way: "times",
    });
    const q = Object.fromEntries(new URLSearchParams(query));
    // Near somewhere is where: an area beside it is not written.
    expect(q).toEqual({ sport: "padel", date: DAY, from: "6", to: "11", minutes: "90", near: "3.10000,101.60000", km: "25", where: "Bangsar", has: "floodlit", sort: "nearest", people: "3", way: "times" });
    expect(readSearchExtras(q)).toEqual({ minutes: 90, has: ["floodlit"], sort: "nearest", people: 3, way: "times" });
    expect(readSearchExtras({ minutes: "7", sort: "random", has: "<script>", area: "  ", people: "40", way: "fly" })).toEqual({});
    // One person, or no way chosen, writes nothing.
    expect(new URLSearchParams(searchQuery({ sport: "gym", date: DAY, fromHour: 6, toHour: 11, minutes: 60, area: "", near: null, has: [], sort: "soonest", people: 1, way: null })).has("people")).toBe(false);
    expect(widerKm(10)).toBe(25);
    expect(widerKm(50)).toBeNull();
  });
});

describe("an empty or failed court search", () => {
  beforeEach(() => window.history.replaceState(null, "", "/search"));

  it("offers the next day, the whole day and further out, each one tap", async () => {
    routes["/api/search"] = { body: { results: [], areas: [], covers: {}, needsArea: false } };
    render(
      <SearchClient sports={["badminton"]} start={{ sport: "badminton", date: DAY, fromHour: 17, toHour: 22, near: { lat: 3.1, lng: 101.6, km: 10, where: "Bangsar" } }} />
    );
    await settle();
    const empty = screen.getByTestId("empty-state");
    await act(async () => fireEvent.click(within(empty).getByRole("button", { name: "Next day" })));
    await settle();
    expect(searches().at(-1)!.get("date")).toBe(addDays(DAY, 1));
    await act(async () => fireEvent.click(within(screen.getByTestId("empty-state")).getByRole("button", { name: "Any time" })));
    await settle();
    expect(searches().at(-1)!.get("from")).toBe(String(OPEN_HOUR));
    expect(searches().at(-1)!.get("to")).toBe(String(CLOSE_HOUR - 1));
    await act(async () => fireEvent.click(within(screen.getByTestId("empty-state")).getByRole("button", { name: "Wider area: 25 km" })));
    await settle();
    expect(searches().at(-1)!.get("km")).toBe("25");
    // The whole day searched already, it is not offered again; games stay a way on.
    const now = within(screen.getByTestId("empty-state"));
    expect(now.queryByRole("button", { name: "Any time" })).toBeNull();
    expect(now.getByRole("link", { name: "Find a game" }).getAttribute("href")).toBe("/games");
  });

  it("offers to try again after a failed search", async () => {
    let failing = true;
    routes["/api/search"] = () =>
      failing ? { status: 500, body: { error: "Search failed." } } : { body: { results: [], areas: [], covers: {}, needsArea: false } };
    render(<SearchClient sports={["badminton"]} start={{ sport: "badminton", date: DAY }} />);
    await settle();
    const before = searches().length;
    failing = false;
    await act(async () => fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: "Try again" })));
    await settle();
    expect(searches().length).toBe(before + 1);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

const CLASS = {
  id: 77,
  venueId: 1,
  venueName: "Dialog Hall",
  venueArea: "Cheras",
  courtId: 3,
  name: "Morning Spin",
  instructor: "Ravi",
  sport: "yoga",
  date: DAY,
  startHour: 9.5,
  endHour: 10.5,
  startMin: 570,
  endMin: 630,
  capacity: 10,
  enrolled: 4,
  price: 20,
  who: "anyone",
  seriesCode: null,
};

describe("from search to classes", () => {
  it("links to the Classes page with the activity chosen, and the page starts from it", async () => {
    window.history.replaceState(null, "", "/search");
    routes["/api/search"] = { body: { results: [], areas: [], covers: {}, needsArea: false } };
    render(<SearchClient sports={["badminton"]} classes={["yoga"]} start={{ sport: "badminton", date: DAY }} />);
    await settle();
    expect(screen.getByRole("link", { name: "See classes" }).getAttribute("href")).toBe("/classes?sport=yoga");
    cleanup();

    window.history.replaceState(null, "", `/classes?sport=yoga&date=${DAY}`);
    routes["/api/classes"] = { body: { classes: [CLASS], sports: [{ sport: "yoga", count: 1 }] } };
    render(<ClassesPage />);
    await settle();
    const loads = calls.filter((c) => c.url.startsWith("/api/classes"));
    // Loaded once, already with the choice: no list of everything first.
    expect(loads.map((c) => c.url)).toEqual([`/api/classes?sport=yoga&date=${DAY}`]);
  });
});

describe("a class's confirmation", () => {
  it("says when and where, adds it to a calendar, and links to the booking", async () => {
    window.history.replaceState(null, "", "/classes");
    const enrolled = { id: 9, code: "MS-CLS001", totalPrice: 20, paymentStatus: "unpaid" };
    routes["/api/auth/me"] = { body: { user: null } };
    routes["/api/classes"] = { body: { classes: [CLASS] } };
    routes["POST /api/classes/enrol"] = { status: 201, body: { booking: enrolled, bookings: [enrolled], timeZone: "Asia/Kuala_Lumpur", payOnline: false, link: "tok.sig", session: CLASS } };
    const made: Blob[] = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => (made.push(b), "blob:x"), revokeObjectURL: () => {} }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(
      <LanguageProvider locale="en">
        <ClassesPage />
      </LanguageProvider>
    );
    await settle();
    await act(async () => screen.getByRole("button", { name: "Enrol" }).click());
    const form = screen.getByRole("dialog", { name: "Morning Spin" });
    fireEvent.change(within(form).getByLabelText("Name"), { target: { value: "Siti Test" } });
    fireEvent.change(within(form).getByLabelText("Phone"), { target: { value: "0123456789" } });
    await act(async () => void fireEvent.submit(form.querySelector("form")!));
    await settle();
    const done = screen.getByRole("dialog", { name: "You're enrolled" });
    expect(within(done).getByTestId("class-when").textContent).toMatch(/9:30.*10:30.* at Dialog Hall$/);
    expect(within(done).getByRole("link", { name: "View my booking" }).getAttribute("href")).toBe("/my-booking?code=MS-CLS001&t=tok.sig");
    expect(within(done).getByRole("link", { name: "Google Calendar" }).getAttribute("href")).toContain("calendar.google.com");
    fireEvent.click(within(done).getByRole("button", { name: /Add to calendar/ }));
    expect(click).toHaveBeenCalledOnce();
    expect(made[0].type).toBe("text/calendar");
    click.mockRestore();
  });
});

const gameDay = addDays(todayISO(), 3);
function game(over: Partial<OpenGame> = {}): OpenGame {
  return {
    id: 12,
    bookingId: 70,
    bookingCode: "MS-HOST1",
    hostId: 5,
    hostName: "Aina",
    hostLevel: "intermediate",
    venueId: 1,
    venueName: "Arena PJ",
    area: "Petaling Jaya",
    timeZone: "Asia/Kuala_Lumpur",
    courtName: "Court 2",
    sport: "badminton",
    date: gameDay,
    startHour: 20,
    endHour: 22,
    level: "intermediate",
    who: "anyone",
    spots: 3,
    joined: 1,
    held: 0,
    waiting: 0,
    visibility: "public",
    waitlist: true,
    intensity: "casual",
    adultsOnly: false,
    seriesId: null,
    share: 12.5,
    autoAccept: false,
    note: null,
    status: "open",
    payOnline: false,
    ...over,
  } as OpenGame;
}

describe("find a game", () => {
  beforeEach(() => {
    routes["/api/sports"] = { body: { sports: ["badminton"] } };
  });

  it("signing in to join a game comes back to that game, which opens by its number", async () => {
    window.history.replaceState(null, "", "/games");
    routes["/api/games"] = { body: { games: [game()], signedIn: false } };
    render(<GamesPage />);
    await settle();
    const signIn = within(screen.getByTestId("game-12")).getByRole("link", { name: "Sign in to join" });
    expect(signIn.getAttribute("href")).toBe(`/login?next=${encodeURIComponent("/games?game=12")}`);
    cleanup();

    window.history.replaceState(null, "", "/games?game=12");
    routes["/api/games/12"] = { body: { game: game({ venueName: "Opened Arena" }) } };
    render(<GamesPage />);
    await settle();
    expect(calls.some((c) => c.url === "/api/games/12")).toBe(true);
    const opened = screen.getByTestId("shared-game");
    expect(within(opened).getByText("The game you opened")).toBeTruthy();
    expect(within(opened).getByRole("link", { name: "Opened Arena" })).toBeTruthy();
  });

  describe("signed in", () => {
    let mine: { hosting: OpenGame[]; playing: OpenGame[]; noShows: number; maxNoShows: number; marks: [] };
    let series: { id: number; title: string | null; games: OpenGame[] }[];
    beforeEach(() => {
      window.history.replaceState(null, "", "/games");
      mine = { hosting: [], playing: [], noShows: 0, maxNoShows: 3, marks: [] };
      series = [];
      routes["/api/games"] = { body: { games: [game(), game({ id: 13, venueName: "Court Hub" })], signedIn: true } };
      routes["/api/my/games"] = () => ({ body: mine });
      routes["/api/my/levels"] = { body: { levels: {} } };
      routes["/api/games/series"] = () => ({ body: { series } });
      routes["/api/games/recommended"] = { status: 404, body: {} };
      routes["/api/my/bookings"] = { body: { bookings: [] } };
    });

    it("says what came of joining beside the game, not at the top of the page", async () => {
      routes["POST /api/games/13"] = { status: 403, body: { error: "This game is for players who say they are 18 or over." } };
      render(<GamesPage />);
      await settle();
      await act(async () => fireEvent.click(within(screen.getByTestId("game-13")).getByRole("button", { name: "Ask to join" })));
      await settle();
      const there = within(screen.getByTestId("game-13")).getByRole("alert");
      expect(there.textContent).toBe("This game is for players who say they are 18 or over.");
      expect(screen.getAllByText("This game is for players who say they are 18 or over.")).toHaveLength(1);
      expect(within(screen.getByTestId("game-12")).queryByRole("alert")).toBeNull();
    });

    it("ends a weekly game only once asked, saying how many games and players", async () => {
      const players = (ids: number[]) =>
        ids.map((u, i) => ({ id: 100 + u * 10 + i, userId: u, name: `P${u}`, level: null, status: u === 9 ? "invited" : "accepted", paid: false, noShow: false, expiresAt: null, invited: u === 9, toConfirm: false }));
      const week1 = game({ id: 30, seriesId: 4, yours: true, joined: 2 });
      const week2 = game({ id: 31, seriesId: 4, yours: true, joined: 2, date: addDays(gameDay, 7) });
      const gone = game({ id: 32, seriesId: 4, yours: true, status: "cancelled", date: addDays(gameDay, 14) });
      series = [{ id: 4, title: "Thursday doubles", games: [week1, week2, gone] }];
      // Players 21 and 22 in both weeks, 23 in one; 9 only invited, and an invitation is not told.
      mine.hosting = [
        { ...week1, players: players([21, 22, 9]) },
        { ...week2, players: players([21, 23]) },
      ] as OpenGame[];
      routes["POST /api/games/series/4"] = { body: { ok: true, calledOff: 2 } };
      // A weekly game is managed from the player's own games (/games/mine), not the public list (docs/features/matchmaking.md).
      render(<GamesPage manageOnly />);
      await settle();
      const weekly = screen.getByTestId("weekly-games");
      await act(async () => fireEvent.click(within(weekly).getByRole("button", { name: "End the weekly game" })));
      const ask = within(weekly).getByTestId("end-weekly-4");
      expect(ask.textContent).toContain("2 upcoming games will be called off.");
      expect(ask.textContent).toContain("3 players in them will be told.");
      expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
      // Cancel keeps everything.
      await act(async () => fireEvent.click(within(ask).getByRole("button", { name: "Cancel" })));
      expect(within(weekly).queryByTestId("end-weekly-4")).toBeNull();
      expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
      await act(async () => fireEvent.click(within(weekly).getByRole("button", { name: "End the weekly game" })));
      await act(async () => fireEvent.click(within(screen.getByTestId("end-weekly-4")).getByRole("button", { name: "End it" })));
      await settle();
      expect(calls.filter((c) => c.method === "POST").map((c) => [c.url, c.body])).toEqual([["/api/games/series/4", { action: "end", callOffUpcoming: true }]]);
    });
  });
});
