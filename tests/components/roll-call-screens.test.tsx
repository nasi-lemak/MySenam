// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import GamesPage from "../../src/app/games/page";
import type { GamePlayer, OpenGame } from "../../src/lib/games";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * Roll call on `/games` (ADR 0089; docs/features/matchmaking.md#roll-call-for-a-groups-games): the host sees who is
 * in, out and has not answered, or when a weekly date's roll call goes; a member answers I'm in or I'm out, and once
 * out may be in after all; a game, or a weekly game, is opened with one of the player's groups; a weekly game's group
 * is changed; and a booking named in the address is the one chosen.
 */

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
  routes["/api/sports"] = { body: { sports: ["badminton"] } };
  routes["/api/games"] = { body: { games: [], signedIn: true } };
  routes["/api/my/levels"] = { body: { levels: {} } };
  routes["/api/games/series"] = { body: { series: [] } };
  routes["/api/games/recommended"] = { status: 404, body: {} };
  routes["/api/my/bookings"] = { body: { bookings: [] } };
  routes["/api/groups"] = {
    body: {
      groups: [
        { id: 7, name: "Tuesday Smashers", status: "active", mine: { memberId: 1, role: "organiser", status: "member" } },
        { id: 8, name: "Asked only", status: "active", mine: { memberId: 2, role: "member", status: "requested" } },
        { id: 9, name: "Not mine", status: "active", mine: null },
      ],
    },
  };
  mine = { hosting: [], playing: [], noShows: 0, maxNoShows: 3, marks: [] };
  routes["/api/my/games"] = () => ({ body: mine });
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

let mine: { hosting: OpenGame[]; playing: OpenGame[]; noShows: number; maxNoShows: number; marks: unknown[] };
const settle = async () => {
  for (let i = 0; i < 3; i++) await act(async () => {});
};
const posts = (path?: string) => calls.filter((c) => c.method !== "GET" && (!path || c.url === path));
const day = addDays(todayISO(), 3);

function game(over: Partial<OpenGame> = {}): OpenGame {
  return {
    id: 12,
    bookingId: 70,
    bookingCode: "MS-HOST1",
    hostId: 5,
    hostName: "Aina",
    hostLevel: null,
    venueId: 1,
    venueName: "Arena PJ",
    area: "Petaling Jaya",
    timeZone: "Asia/Kuala_Lumpur",
    courtName: "Court 2",
    sport: "badminton",
    date: day,
    startHour: 20,
    endHour: 22,
    level: null,
    who: "anyone",
    spots: 3,
    joined: 1,
    held: 0,
    waiting: 1,
    visibility: "private",
    waitlist: true,
    intensity: "any",
    adultsOnly: false,
    seriesId: null,
    share: 5,
    autoAccept: false,
    note: null,
    status: "open",
    payOnline: false,
    ...over,
  } as OpenGame;
}

const p = (id: number, name: string, status: GamePlayer["status"], invited = true): GamePlayer => ({
  id,
  userId: id + 100,
  name,
  level: null,
  status,
  paid: false,
  noShow: false,
  expiresAt: null,
  invited,
  toConfirm: false,
});

describe("the host's roll call", () => {
  it("says who is in, out and has not answered, and lists those out as an answer with nothing to do", async () => {
    mine.hosting = [
      game({
        id: 15,
        yours: true,
        rollCall: { groupId: 7, groupName: "Tuesday Smashers", sentAt: "2026-11-21 08:00:00" },
        players: [p(1, "Bala", "accepted"), p(2, "Chen", "left"), p(3, "Dara", "invited"), p(4, "Eli", "waitlisted"), p(5, "Fay", "left", false)],
      }),
    ];
    render(<GamesPage />);
    await settle();
    const hosted = screen.getByTestId("hosted-15");
    expect(within(hosted).getByTestId("roll-call").textContent).toBe("Roll call to Tuesday Smashers: 1 in · 1 out · 1 not answered yet · 1 waiting");
    // Chen said out; Fay asked and withdrew, which is not an answer to the roll call.
    const out = within(hosted).getAllByTestId("roll-call-out");
    expect(out.map((li) => li.textContent)).toEqual(["Chen · out this time"]);
    expect(within(out[0]).queryAllByRole("button")).toHaveLength(0);
  });

  it("says when a weekly date's roll call goes, before it has", async () => {
    mine.hosting = [game({ id: 16, yours: true, seriesId: 3, rollCall: { groupId: 7, groupName: "Tuesday Smashers", sentAt: null }, players: [] })];
    render(<GamesPage />);
    await settle();
    expect(within(screen.getByTestId("hosted-16")).getByTestId("roll-call").textContent).toBe("Roll call to Tuesday Smashers goes out 6 days before.");
    expect(within(screen.getByTestId("hosted-16")).queryByText("Nobody has asked yet.")).toBeNull();
  });
});

describe("a member answering", () => {
  it("answers I'm in or I'm out to the group's roll call", async () => {
    mine.playing = [game({ id: 17, mine: { playerId: 9, status: "invited", paid: false, expiresAt: null }, rollCall: { groupId: 7, groupName: "Tuesday Smashers", sentAt: "x" } })];
    routes["POST /api/games/17"] = { body: { ok: true } };
    render(<GamesPage />);
    await settle();
    const card = screen.getByTestId("playing-17");
    expect(within(card).getByText(/Tuesday Smashers: are you in\?/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "I'm in" }));
    });
    expect(posts("/api/games/17")[0].body).toEqual({ action: "join" });
    await act(async () => {
      fireEvent.click(within(screen.getByTestId("playing-17")).getByRole("button", { name: "I'm out" }));
    });
    expect(posts("/api/games/17")[1].body).toEqual({ action: "leave" });
  });

  it("once out, may say I'm in after all, with nothing to leave", async () => {
    mine.playing = [game({ id: 18, mine: { playerId: 9, status: "left", paid: false, expiresAt: null }, rollCall: { groupId: 7, groupName: "Tuesday Smashers", sentAt: "x" } })];
    routes["POST /api/games/18"] = { body: { ok: true } };
    render(<GamesPage />);
    await settle();
    const card = screen.getByTestId("playing-18");
    expect(within(card).getByText(/You said you're out/)).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "I'm out" })).toBeNull();
    expect(within(card).queryByRole("button", { name: /Leave/ })).toBeNull();
    await act(async () => {
      fireEvent.click(within(card).getByRole("button", { name: "I'm in after all" }));
    });
    expect(posts("/api/games/18")[0].body).toEqual({ action: "backIn" });
  });

  it("an ordinary invitation keeps its own words", async () => {
    mine.playing = [game({ id: 19, mine: { playerId: 9, status: "invited", paid: false, expiresAt: null } })];
    render(<GamesPage />);
    await settle();
    const card = screen.getByTestId("playing-19");
    expect(within(card).getByRole("button", { name: "Say yes" })).toBeTruthy();
    expect(within(card).getByRole("button", { name: "No thanks" })).toBeTruthy();
  });
});

describe("opening a game with a group", () => {
  const bookings = [
    { code: "MS-OPEN1", date: day, startHour: 19, endHour: 21, status: "confirmed", totalPrice: 40, classId: null, courtName: "Court 1", venueName: "Arena PJ", venueTimeZone: "Asia/Kuala_Lumpur", sport: "badminton" },
    { code: "MS-WEEK1", date: day, startHour: 21, endHour: 22, status: "confirmed", totalPrice: 20, classId: null, courtName: "Court 3", venueName: "Arena PJ", venueTimeZone: "Asia/Kuala_Lumpur", sport: "badminton", seriesCode: "SR-ABC" },
  ];

  it("offers only the groups the player is in, and sends the one chosen", async () => {
    routes["/api/my/bookings"] = { body: { bookings } };
    routes["POST /api/games"] = { body: { ok: true } };
    render(<GamesPage />);
    await settle();
    const select = screen.getByLabelText("Invite a group") as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(["No group", "Tuesday Smashers"]);
    fireEvent.change(select, { target: { value: "7" } });
    expect(screen.getByText("Each member is invited and answers I'm in or I'm out.")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Find players" }));
    });
    expect(posts("/api/games")[0].body).toMatchObject({ bookingCode: "MS-OPEN1", groupId: 7 });
    expect(screen.getByText("Game open: your group is invited, and each will answer in or out.")).toBeTruthy();
  });

  it("chooses the booking named in the address, and makes a weekly booking's group each week's", async () => {
    window.history.replaceState(null, "", "/games?booking=ms-week1");
    routes["/api/my/bookings"] = { body: { bookings } };
    routes["POST /api/games/series"] = { body: { ok: true } };
    render(<GamesPage />);
    await settle();
    expect((screen.getByLabelText("Booking") as HTMLSelectElement).value).toBe("MS-WEEK1");
    fireEvent.click(screen.getByLabelText("Every week (this booking repeats weekly)"));
    fireEvent.change(screen.getByLabelText("Invite a group each week"), { target: { value: "7" } });
    expect(screen.getByText("Each week, every member is invited 6 days before and answers I'm in or I'm out.")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Find players" }));
    });
    expect(posts("/api/games/series")[0].body).toMatchObject({ bookingCode: "MS-WEEK1", groupId: 7 });
  });

  it("asks nothing about groups of a player in none", async () => {
    routes["/api/groups"] = { body: { groups: [] } };
    routes["/api/my/bookings"] = { body: { bookings } };
    render(<GamesPage />);
    await settle();
    expect(screen.queryByLabelText("Invite a group")).toBeNull();
  });
});

describe("a weekly game's group", () => {
  it("is shown and changed on the weekly game", async () => {
    routes["/api/games/series"] = { body: { series: [{ id: 3, title: "Tuesday nights", group: { id: 7, name: "Tuesday Smashers" }, games: [game({ seriesId: 3 })] }] } };
    routes["POST /api/games/series/3"] = { body: { ok: true } };
    render(<GamesPage />);
    await settle();
    const select = screen.getByTestId("weekly-group-3") as HTMLSelectElement;
    expect(select.value).toBe("7");
    await act(async () => {
      fireEvent.change(select, { target: { value: "" } });
    });
    expect(posts("/api/games/series/3")[0].body).toEqual({ action: "group", groupId: null });
  });
});
