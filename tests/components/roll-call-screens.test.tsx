// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import GamesPage from "../../src/app/games/GamesClient";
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
        rollCall: { groupId: 7, groupName: "Tuesday Smashers", groupPublic: true, sentAt: "2026-11-21 08:00:00" },
        players: [p(1, "Bala", "accepted"), p(2, "Chen", "left"), p(3, "Dara", "invited"), p(4, "Eli", "waitlisted"), p(5, "Fay", "left", false)],
      }),
    ];
    render(<GamesPage manageOnly />);
    await settle();
    const hosted = screen.getByTestId("hosted-15");
    expect(within(hosted).getByTestId("roll-call").textContent).toBe("Roll call to Tuesday Smashers: 1 in · 1 out · 1 not answered yet · 1 waiting");
    // Chen said out; Fay asked and withdrew, which is not an answer to the roll call.
    const out = within(hosted).getAllByTestId("roll-call-out");
    expect(out.map((li) => li.textContent)).toEqual(["Chen · out this time"]);
    expect(within(out[0]).queryAllByRole("button")).toHaveLength(0);
  });

  it("says when a weekly date's roll call goes, before it has", async () => {
    mine.hosting = [game({ id: 16, yours: true, seriesId: 3, rollCall: { groupId: 7, groupName: "Tuesday Smashers", groupPublic: true, sentAt: null }, players: [] })];
    render(<GamesPage manageOnly />);
    await settle();
    expect(within(screen.getByTestId("hosted-16")).getByTestId("roll-call").textContent).toBe("Roll call to Tuesday Smashers goes out 6 days before.");
    expect(within(screen.getByTestId("hosted-16")).queryByText("Nobody has asked yet.")).toBeNull();
  });
});

describe("a member answering", () => {
  it("answers I'm in or I'm out to the group's roll call", async () => {
    mine.playing = [game({ id: 17, mine: { playerId: 9, status: "invited", paid: false, expiresAt: null }, rollCall: { groupId: 7, groupName: "Tuesday Smashers", groupPublic: true, sentAt: "x" } })];
    routes["POST /api/games/17"] = { body: { ok: true } };
    render(<GamesPage manageOnly />);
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
    mine.playing = [game({ id: 18, mine: { playerId: 9, status: "left", paid: false, expiresAt: null }, rollCall: { groupId: 7, groupName: "Tuesday Smashers", groupPublic: true, sentAt: "x" } })];
    routes["POST /api/games/18"] = { body: { ok: true } };
    render(<GamesPage manageOnly />);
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
    render(<GamesPage manageOnly />);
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
    routes["/api/games/hostable"] = { body: { codes: bookings.map((b) => b.code) } };
    routes["POST /api/games"] = { body: { ok: true } };
    render(<GamesPage hostOnly />);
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
    routes["/api/games/hostable"] = { body: { codes: bookings.map((b) => b.code) } };
    routes["POST /api/games/series"] = { body: { ok: true } };
    render(<GamesPage hostOnly />);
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

  it("offers a member's older group, read by their own membership however many newer public groups there are (B119)", async () => {
    // The first page of every group: thirty newer public ones, none the player's. Their own groups are asked for apart.
    routes["GET /api/groups"] = {
      body: { groups: Array.from({ length: 30 }, (_, i) => ({ id: 100 + i, name: `Newer ${i}`, status: "active", mine: null })) },
    };
    routes["GET /api/groups?mine=1"] = { body: { groups: [{ id: 40, name: "Old crowd", status: "active", mine: { memberId: 4, role: "member", status: "member" } }] } };
    routes["/api/my/bookings"] = { body: { bookings } };
    routes["/api/games/hostable"] = { body: { codes: bookings.map((b) => b.code) } };
    mine.hosting = [game({ id: 15, yours: true, players: [] })];
    render(<GamesPage hostOnly />);
    await settle();
    const select = screen.getByLabelText("Invite a group") as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual(["No group", "Old crowd"]);
    // A hosted game's *Invite a group* reads the same.
    cleanup();
    render(<GamesPage manageOnly />);
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Invite a group" }));
    });
    expect(within(screen.getByTestId("my-groups")).getByRole("button", { name: "Old crowd" })).toBeTruthy();
    const asked = calls.filter((c) => c.url.startsWith("/api/groups")).map((c) => c.url);
    expect(asked.length).toBeGreaterThan(1);
    expect(asked.every((u) => u === "/api/groups?mine=1")).toBe(true);
  });

  it("has the group chosen when come from its *Organise a group game*, only a group the player is in (B298)", async () => {
    routes["/api/my/bookings"] = { body: { bookings } };
    routes["/api/games/hostable"] = { body: { codes: bookings.map((b) => b.code) } };
    routes["POST /api/games"] = { body: { ok: true } };
    window.history.replaceState(null, "", "/games/host?group=7");
    render(<GamesPage hostOnly />);
    await settle();
    expect((screen.getByLabelText(/^Invite a group/) as HTMLSelectElement).value).toBe("7");
    expect(screen.getByText("Each member is invited and answers I'm in or I'm out.")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Find players" }));
    });
    expect(posts("/api/games")[0].body).toMatchObject({ bookingCode: "MS-OPEN1", groupId: 7 });
    cleanup();
    // A group the player is not a member of is not chosen.
    window.history.replaceState(null, "", "/games/host?group=9");
    render(<GamesPage hostOnly />);
    await settle();
    expect((screen.getByLabelText(/^Invite a group/) as HTMLSelectElement).value).toBe("");
  });

  it("asks nothing about groups of a player in none", async () => {
    routes["/api/groups"] = { body: { groups: [] } };
    routes["/api/my/bookings"] = { body: { bookings } };
    routes["/api/games/hostable"] = { body: { codes: bookings.map((b) => b.code) } };
    render(<GamesPage hostOnly />);
    await settle();
    expect(screen.queryByLabelText("Invite a group")).toBeNull();
  });
});

describe("a weekly game's group", () => {
  it("is shown and changed on the weekly game", async () => {
    routes["/api/games/series"] = { body: { series: [{ id: 3, title: "Tuesday nights", group: { id: 7, name: "Tuesday Smashers" }, games: [game({ seriesId: 3 })] }] } };
    routes["POST /api/games/series/3"] = { body: { ok: true } };
    render(<GamesPage manageOnly />);
    await settle();
    const select = screen.getByTestId("weekly-group-3") as HTMLSelectElement;
    expect(select.value).toBe("7");
    await act(async () => {
      fireEvent.change(select, { target: { value: "" } });
    });
    expect(posts("/api/games/series/3")[0].body).toEqual({ action: "group", groupId: null });
  });
});

describe("sharing on WhatsApp", () => {
  const textOf = (a: HTMLElement) => new URL(a.getAttribute("href")!).searchParams.get("text")!;

  it("the host posts the roll call: the game's own address to answer at, and where to ask to join a public group", async () => {
    mine.hosting = [
      game({ id: 15, yours: true, rollCall: { groupId: 7, groupName: "Tuesday Smashers", groupPublic: true, sentAt: "2026-11-21 08:00:00" }, players: [p(1, "Bala", "accepted")] }),
      game({ id: 16, yours: true, rollCall: { groupId: 8, groupName: "Quiet ones", groupPublic: false, sentAt: "2026-11-21 08:00:00" }, players: [] }),
      game({ id: 17, yours: true, status: "closed", rollCall: { groupId: 7, groupName: "Tuesday Smashers", groupPublic: true, sentAt: "2026-11-21 08:00:00" }, players: [] }),
    ];
    render(<GamesPage manageOnly />);
    await settle();
    const share = within(screen.getByTestId("hosted-15")).getByTestId("roll-call-share");
    expect(share.getAttribute("href")!.startsWith("https://wa.me/?text=")).toBe(true);
    const text = textOf(share);
    expect(text).toContain("Tuesday Smashers:");
    expect(text).toContain("Arena PJ (Court 2)");
    expect(text).toContain(`${window.location.origin}/games?game=15`);
    expect(text).toContain(`Ask to join it: ${window.location.origin}/games/groups/7`);
    expect(within(screen.getByTestId("hosted-15")).getByText(/Only the group's members can answer/)).toBeTruthy();
    // For any other app, the same message to copy beside it.
    expect(within(screen.getByTestId("hosted-15")).getByRole("button", { name: "Copy message" })).toBeTruthy();
    // A private group is not offered to anybody else; a game no longer open is not posted.
    expect(textOf(within(screen.getByTestId("hosted-16")).getByTestId("roll-call-share"))).not.toContain("/games/groups/");
    expect(within(screen.getByTestId("hosted-17")).queryByTestId("roll-call-share")).toBeNull();
  });

  it("a member opening the posted address answers from their own card, not as a stranger asking", async () => {
    window.history.replaceState(null, "", "/games?game=17");
    mine.playing = [game({ id: 17, mine: { playerId: 9, status: "invited", paid: false, expiresAt: null }, rollCall: { groupId: 7, groupName: "Tuesday Smashers", groupPublic: true, sentAt: "x" } })];
    render(<GamesPage />);
    await settle();
    expect(screen.queryByTestId("shared-game")).toBeNull();
    expect(screen.queryByTestId("shared-missing")).toBeNull();
    const card = screen.getByTestId("playing-17");
    expect(card.id).toBe("game-17");
    expect(card.className).toContain("ring-2");
    expect(within(card).getByRole("button", { name: "I'm in" })).toBeTruthy();
    expect(calls.some((c) => c.method === "GET" && c.url.startsWith("/api/games/17"))).toBe(false);
  });

  it("a friend signed out from a shared link sees the game and Sign in to join first, before finding or hosting games (B294)", async () => {
    window.history.replaceState(null, "", "/games?game=31");
    routes["/api/games"] = { body: { games: [], signedIn: false } };
    routes["/api/games/31"] = { body: { game: game({ id: 31, visibility: "public" }) } };
    render(<GamesPage />);
    await settle();
    const summary = screen.getByTestId("shared-game");
    const signIn = within(summary).getByRole("link", { name: "Sign in to join" });
    expect(signIn.getAttribute("href")).toContain(encodeURIComponent("/games?game=31"));
    // Nothing of finding a game, hosting one or typing a code comes before it.
    for (const later of [screen.getByTestId("host-game"), screen.getByTestId("game-discovery-more"), screen.getByRole("button", { name: /code/i })])
      expect(summary.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("somebody the address does not open for is told so: to sign in, or to ask whoever sent it", async () => {
    window.history.replaceState(null, "", "/games?game=99");
    routes["/api/games"] = { body: { games: [], signedIn: false } };
    const first = render(<GamesPage />);
    await settle();
    const missing = screen.getByTestId("shared-missing");
    expect(missing.textContent).toContain("Sign in to see this game");
    expect(within(missing).getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe(`/login?next=${encodeURIComponent("/games?game=99")}`);
    first.unmount();

    routes["/api/games"] = { body: { games: [], signedIn: true } };
    render(<GamesPage />);
    await settle();
    expect(screen.getByTestId("shared-missing").textContent).toBe("This game isn't one you can see. If somebody sent you the link, ask them to invite you.");
  });

  it("the host posts a game's link: where and when, places left, the link and its code", async () => {
    mine.hosting = [game({ id: 21, yours: true, spots: 4, joined: 1, players: [] })];
    routes["POST /api/games/21"] = { body: { ok: true, url: "https://mysenam.com/games?game=21&link=SECRET", code: "K7Q4-MXR2", expiresAt: "2026-11-24 20:00:00" } };
    render(<GamesPage manageOnly />);
    await settle();
    await act(async () => {
      fireEvent.click(within(screen.getByTestId("hosted-21")).getByRole("button", { name: "Make a link" }));
    });
    const text = textOf(screen.getByTestId("game-link-share"));
    // What is played, and where (B289).
    expect(text).toContain("Badminton at Arena PJ,");
    expect(text).toContain("Places left: 3.");
    expect(text).toContain("Ask to join: https://mysenam.com/games?game=21&link=SECRET");
    expect(text).toContain("Or type the code K7Q4-MXR2 under Join with a code.");
  });
});

describe("a player passing on a listed game", () => {
  it("shares a public game they are in, by its number; never a private one", async () => {
    mine.playing = [
      game({ id: 31, visibility: "public", mine: { playerId: 9, status: "accepted", paid: false, expiresAt: null } }),
      game({ id: 32, visibility: "private", mine: { playerId: 10, status: "accepted", paid: false, expiresAt: null } }),
    ];
    render(<GamesPage manageOnly />);
    await settle();
    const text = new URL(screen.getByTestId("game-share-31").getAttribute("href")!).searchParams.get("text")!;
    expect(text).toContain(`Ask to join: ${window.location.origin}/games?game=31`);
    expect(text).not.toContain("link=");
    expect(screen.queryByTestId("game-share-32")).toBeNull();
  });
});

describe("a player in a game, on its card", () => {
  it("adds it to a calendar and finds the way there, once in and while it is still to come (B300)", async () => {
    mine.playing = [
      game({ id: 41, venueId: 3, mine: { playerId: 9, status: "accepted", paid: false, expiresAt: null } }),
      game({ id: 42, mine: { playerId: 10, status: "requested", paid: false, expiresAt: null } }),
    ];
    render(<GamesPage manageOnly />);
    await settle();
    const links = within(screen.getByTestId("game-calendar-41"));
    expect(links.getByRole("link", { name: "Add to calendar" }).getAttribute("href")).toBe("/api/games/41/calendar?format=ics");
    expect(links.getByRole("link", { name: "Add to Google Calendar" }).getAttribute("href")).toBe("/api/games/41/calendar?format=google");
    expect(links.getByRole("link", { name: "Getting here" }).getAttribute("href")).toBe("/venue/3#getting-here");
    // Only asked: nothing to put in a calendar yet.
    expect(screen.queryByTestId("game-calendar-42")).toBeNull();
  });
});
