// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import GamesPage from "../../src/app/games/GamesClient";
import { GameCard } from "../../src/components/games/GameCard";
import { GameSummary } from "../../src/components/games/GameSummary";
import { YourPlay } from "../../src/components/play/PlayHub";
import { PeopleAttention } from "../../src/components/admin/PeopleAttention";
import { translator } from "../../src/lib/i18n";
import type { AgainSettings, OpenGame } from "../../src/lib/games";
import type { PeopleAttention as PeopleData } from "../../src/lib/people-attention";
import type { PlayDashboard } from "../../src/lib/play-dashboard";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * A game's title, format and what to bring on the card, the summary and the hosting form; *Organise again* from a game
 * played, the form filled from it and its players invited only when the host ticks it; and a game over its booking's
 * players shown to its host and to staff (B151). Docs: docs/features/matchmaking.md.
 */

const t = translator("en");
const day = addDays(todayISO(), 3);

type Reply = { status?: number; body: unknown };
let routes: Record<string, Reply | ((init?: RequestInit) => Reply)>;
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
      const route = routes[`${method} ${url}`] ?? routes[`${method} ${path}`] ?? routes[path];
      const reply = typeof route === "function" ? route(init) : (route ?? { status: 404, body: {} });
      const status = reply.status ?? 200;
      return { ok: status < 300, status, json: async () => reply.body };
    })
  );
  routes["/api/sports"] = { body: { sports: ["badminton", "football"] } };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const settle = () => act(async () => {});
const posts = (path?: string) => calls.filter((c) => c.method !== "GET" && (!path || c.url === path));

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
    date: day,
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

describe("a game's title, format and what to bring, shown", () => {
  it("puts the title and format on the card, and what to bring on the summary", () => {
    const g = game({ title: "Friday Night Casual Badminton", format: "doubles", equipment: ["shuttles_provided", "indoor_shoes"] });
    render(<GameCard t={t} game={g} href="/games?game=12" testId="card" />);
    const card = screen.getByTestId("card");
    expect(within(card).getByTestId("game-title-12").textContent).toBe("Friday Night Casual Badminton");
    expect(within(card).getByTestId("game-format-12").textContent).toBe("Doubles");
    // What to bring is the game page's, not the card's.
    expect(card.textContent).not.toContain("Shuttlecocks provided");
    cleanup();
    render(<GameSummary t={t} game={g} heading="A game shared with you" />);
    expect(screen.getByTestId("game-summary-title").textContent).toBe("Friday Night Casual Badminton");
    expect(screen.getByTestId("game-summary-format").textContent).toBe("Doubles");
    expect(screen.getByTestId("game-summary-kit").textContent).toBe("Shuttlecocks provided · Indoor non-marking shoes required");
  });

  it("shows a game without them as before, with nothing empty in their place", () => {
    render(<GameCard t={t} game={game()} href="/games?game=12" testId="card" />);
    expect(screen.queryByTestId("game-title-12")).toBeNull();
    expect(screen.queryByTestId("game-format-12")).toBeNull();
    cleanup();
    render(<GameSummary t={t} game={game()} heading="A game shared with you" />);
    expect(screen.queryByTestId("game-summary-title")).toBeNull();
    expect(screen.queryByTestId("game-summary-format")).toBeNull();
    expect(screen.queryByTestId("game-summary-kit")).toBeNull();
  });
});

describe("the hosting form", () => {
  let mine: { hosting: OpenGame[]; playing: OpenGame[]; noShows: number; maxNoShows: number; marks: unknown[] };
  const booking = (over: Record<string, unknown> = {}) => ({
    code: "MS-NEW1",
    date: day,
    startHour: 19,
    endHour: 21,
    status: "confirmed",
    totalPrice: 40,
    classId: null,
    courtName: "Court 1",
    venueName: "Arena PJ",
    venueTimeZone: "Asia/Kuala_Lumpur",
    sport: "badminton",
    mostSpots: 10,
    ...over,
  });
  beforeEach(() => {
    mine = { hosting: [], playing: [], noShows: 0, maxNoShows: 3, marks: [] };
    routes["/api/games"] = () => ({ body: { games: [], signedIn: true } });
    routes["/api/my/games"] = () => ({ body: mine });
    routes["/api/my/levels"] = { body: { levels: {} } };
    routes["/api/games/series"] = { body: { series: [] } };
    routes["/api/games/recommended"] = { status: 404, body: {} };
    routes["/api/my/bookings"] = { body: { bookings: [booking()] } };
    routes["/api/games/hostable"] = { body: { codes: ["MS-NEW1"] } };
    routes["POST /api/games"] = { body: { game: game() } };
  });

  it("offers the activity's own formats and kit, and sends a title, format and kit only where given", async () => {
    render(<GamesPage hostOnly />);
    await settle();
    const format = screen.getByLabelText("Format") as HTMLSelectElement;
    expect([...format.options].map((o) => o.textContent)).toEqual(["Not said", "Singles", "Doubles", "Mixed doubles", "Friendly rotation"]);
    const kit = screen.getByTestId("game-kit");
    expect(within(kit).getByLabelText("Shuttlecocks provided")).toBeTruthy();
    expect(within(kit).queryByLabelText("Boots or turf shoes")).toBeNull();
    fireEvent.change(screen.getByLabelText("Title (optional)"), { target: { value: "Friday night casual badminton" } });
    fireEvent.change(format, { target: { value: "doubles" } });
    fireEvent.click(within(kit).getByLabelText("Indoor non-marking shoes required"));
    fireEvent.click(within(kit).getByLabelText("Shuttlecocks provided"));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Find players" })));
    expect(posts("/api/games")[0].body).toMatchObject({
      bookingCode: "MS-NEW1",
      title: "Friday night casual badminton",
      format: "doubles",
      equipment: ["indoor_shoes", "shuttles_provided"],
    });
    expect(posts("/api/games")[0].body).not.toHaveProperty("inviteFrom");
  });

  it("offers a pitch a pitch's words: no racket, no doubles", async () => {
    routes["/api/my/bookings"] = { body: { bookings: [booking({ code: "MS-PITCH", sport: "football", courtName: "Pitch 1", mostSpots: 21 })] } };
    routes["/api/games/hostable"] = { body: { codes: ["MS-PITCH"] } };
    render(<GamesPage hostOnly />);
    await settle();
    const options = [...(screen.getByLabelText("Format") as HTMLSelectElement).options].map((o) => o.textContent);
    expect(options).not.toContain("Doubles");
    expect(options).toContain("Small-sided game");
    const kit = screen.getByTestId("game-kit");
    expect(within(kit).queryByLabelText("Bring your own racket")).toBeNull();
    expect(within(kit).getByLabelText("Boots or turf shoes")).toBeTruthy();
  });

  it("is filled from the game organised again, the share worked out afresh, and invites its players only when ticked", async () => {
    const was: AgainSettings = {
      gameId: 44,
      sport: "badminton",
      venueName: "Arena PJ",
      date: addDays(todayISO(), -4),
      spots: 3,
      level: "advanced",
      intensity: "competitive",
      autoAccept: true,
      waitlist: false,
      visibility: "private",
      who: "anyone",
      adultsOnly: true,
      note: "Same as last week",
      title: "Friday night casual badminton",
      format: "doubles",
      equipment: ["shuttles_provided"],
      players: 3,
    };
    routes["/api/games/44/again"] = { body: { settings: was } };
    routes["POST /api/games"] = { body: { game: game({ id: 45 }), invited: 2 } };
    window.history.replaceState(null, "", "/games?booking=MS-NEW1&again=44");
    render(<GamesPage hostOnly />);
    await settle();
    await settle();
    expect(calls.some((c) => c.url === "/api/games/44/again?prefill=1")).toBe(true);
    expect(screen.getByTestId("organise-again-filled").textContent).toContain("nobody from that game is in this one");
    expect((screen.getByLabelText("Title (optional)") as HTMLInputElement).value).toBe("Friday night casual badminton");
    expect((screen.getByLabelText("Format") as HTMLSelectElement).value).toBe("doubles");
    expect((screen.getByLabelText("Players wanted") as HTMLInputElement).value).toBe("3");
    expect((screen.getByLabelText("Level") as HTMLSelectElement).value).toBe("advanced");
    // The share is this booking's own: RM40 among four, RM10 each.
    expect((screen.getByLabelText("Each player pays (RM)") as HTMLInputElement).placeholder).toBe("10");
    const invite = within(screen.getByTestId("organise-again-invite")).getByRole("checkbox") as HTMLInputElement;
    expect(invite.checked).toBe(false);
    expect(screen.getByTestId("organise-again-invite").textContent).toContain("Also invite the 3 players from that game again");
    fireEvent.click(invite);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Open the game and send the invitations" })));
    expect(posts("/api/games")[0].body).toMatchObject({
      bookingCode: "MS-NEW1",
      spots: 3,
      level: "advanced",
      share: 10,
      autoAccept: true,
      waitlist: false,
      visibility: "private",
      adultsOnly: true,
      intensity: "competitive",
      note: "Same as last week",
      title: "Friday night casual badminton",
      format: "doubles",
      equipment: ["shuttles_provided"],
      inviteFrom: 44,
    });
    // A private game is not found by strangers, so it is not said to be (games.openedPrivate).
    expect(screen.getByText("Your private game is open. Invite the people you want to play with. 2 invitations sent.")).toBeTruthy();
  });

  it("sends no invitations from the old game unless ticked", async () => {
    routes["/api/games/44/again"] = { body: { settings: { gameId: 44, sport: "badminton", venueName: "Arena PJ", date: day, spots: 2, level: null, intensity: "any", autoAccept: false, waitlist: true, visibility: "public", who: "anyone", adultsOnly: false, note: null, title: null, format: null, equipment: [], players: 2 } } };
    window.history.replaceState(null, "", "/games?booking=MS-NEW1&again=44");
    render(<GamesPage hostOnly />);
    await settle();
    await settle();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Find players" })));
    expect(posts("/api/games")[0].body).not.toHaveProperty("inviteFrom");
  });

  it("B166: weekly repeat offers first-game invitations, unchecked by default", async () => {
    routes["/api/my/bookings"] = { body: { bookings: [booking({ seriesCode: "SERIES1" })] } };
    routes["/api/games/44/again"] = { body: { settings: { gameId: 44, sport: "badminton", venueName: "Arena PJ", date: day, spots: 2, level: null, intensity: "any", autoAccept: false, waitlist: true, visibility: "public", who: "anyone", adultsOnly: false, note: null, title: null, format: null, equipment: [], players: 2 } } };
    routes["POST /api/games/series"] = { body: { series: { games: [] }, invited: 1 } };
    window.history.replaceState(null, "", "/games?booking=MS-NEW1&again=44");
    render(<GamesPage hostOnly />);
    await settle();
    await settle();
    fireEvent.click(document.querySelector('input[name="weekly"]')!);
    const invite = within(screen.getByTestId("organise-again-invite")).getByRole("checkbox") as HTMLInputElement;
    expect(invite.checked).toBe(false);
    expect(screen.getByTestId("organise-again-invite").textContent).toContain("first game only");
    fireEvent.click(invite);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Start the weekly game and invite" })));
    expect(posts("/api/games/series")[0].body).toMatchObject({ bookingCode: "MS-NEW1", inviteFrom: 44 });
    expect(screen.getByText("Weekly game set up: a game on each date of the booking. 1 invitation sent.")).toBeTruthy();
  });

  it("offers Organise again on a game played, which finds the next free time and goes there", async () => {
    mine.hosting = [game({ id: 30, yours: true, date: addDays(todayISO(), -2), players: [] })];
    routes["/api/games/30/again"] = { body: { url: "/venue/1?date=2026-12-18&sport=badminton&court=3&start=1200&minutes=120&host=1&again=30" } };
    const assign = vi.fn();
    const location = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...location, assign, search: "", pathname: "/games", hash: "" } });
    try {
      render(<GamesPage manageOnly />);
      await settle();
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Show 1 past game" })));
      await act(async () => fireEvent.click(within(screen.getByTestId("hosted-30")).getByTestId("organise-again-30")));
      expect(assign).toHaveBeenCalledWith("/venue/1?date=2026-12-18&sport=badminton&court=3&start=1200&minutes=120&host=1&again=30");
    } finally {
      Object.defineProperty(window, "location", { configurable: true, value: location });
    }
  });

  it("tells the host of a game over its booking's players, and sets its places to the booking's on a tap (B151)", async () => {
    mine.hosting = [game({ id: 31, yours: true, spots: 3, joined: 2, overCap: { places: 10, booked: 4, inGame: 3 }, players: [] })];
    routes["POST /api/games/31"] = { body: { game: game({ id: 31 }) } };
    render(<GamesPage manageOnly />);
    await settle();
    const note = screen.getByTestId("over-cap-31");
    expect(note.textContent).toContain("opened with 10 places, more than your booking is for: 4 players, you included");
    expect(note.textContent).toContain("nobody already in it is taken out, and nothing more is charged");
    await act(async () => fireEvent.click(within(note).getByRole("button", { name: "Set its places to 3" })));
    expect(posts("/api/games/31")[0].body).toEqual({ action: "fitToBooking" });
  });

  it("offers no fix where more are in it than booked: nobody is taken out (B151)", async () => {
    mine.hosting = [game({ id: 32, yours: true, spots: 3, joined: 4, overCap: { places: 10, booked: 4, inGame: 5 }, players: [] })];
    render(<GamesPage manageOnly />);
    await settle();
    expect(within(screen.getByTestId("over-cap-32")).queryByRole("button")).toBeNull();
  });
});

describe("Organise again on Play, and over-cap games for staff", () => {
  it("offers the last game hosted in Your play", () => {
    const dashboard = { items: [], more: false, waiting: [], competitions: [], hasMatches: false, lastHosted: { gameId: 30, sport: "badminton", venueName: "Arena PJ", date: "2026-12-04" } } as PlayDashboard;
    render(<YourPlay t={t} dashboard={dashboard} today={todayISO()} />);
    const row = screen.getByTestId("your-play-again");
    expect(row.textContent).toContain("Your last game: Badminton at Arena PJ");
    expect(within(row).getByTestId("organise-again-30").textContent).toBe("Organise again");
  });

  it("lists games over their booking's players for staff, by the booking's code", async () => {
    const data = {
      noShow: null,
      expiring: [],
      low: [],
      strikes: [],
      coaches: [],
      noGuardian: null,
      overCap: [{ gameId: 31, bookingCode: "MS-CAP1", venueId: 1, venueName: "Arena PJ", courtName: "Pitch P", date: day, startMin: 1200, places: 10, booked: 4, inGame: 5 }],
    } as PeopleData;
    render(<PeopleAttention data={data} />);
    await settle();
    const block = await screen.findByTestId("people-over-cap");
    expect(block.textContent).toContain("1 game has more places than its booking's players");
    expect(block.textContent).toContain("MS-CAP1");
    expect(block.textContent).toContain("5 in the game, the booking is for 4");
    expect(block.textContent).toContain("nothing is charged");
  });
});
