// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import GamesPage from "../../src/app/games/GamesClient";
import type { GamePlayer, OpenGame } from "../../src/lib/games";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * A regular group's organiser on `/games/mine` (docs/features/matchmaking.md): the roll call's reminder and its tally on
 * WhatsApp, calling off a date only once asked, the week at a glance, changing a game, and carrying a weekly game on.
 */

type Reply = { status?: number; body: unknown };
let routes: Record<string, Reply | ((init?: RequestInit) => Reply)>;
let calls: { url: string; method: string; body: unknown }[];
let mine: { hosting: OpenGame[]; playing: OpenGame[]; noShows: number; maxNoShows: number; marks: unknown[] };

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
  routes["/api/games/series"] = { body: { series: [], weeklyBookings: [] } };
  routes["/api/games/recommended"] = { status: 404, body: {} };
  routes["/api/my/bookings"] = { body: { bookings: [] } };
  routes["/api/groups"] = { body: { groups: [] } };
  mine = { hosting: [], playing: [], noShows: 0, maxNoShows: 3, marks: [] };
  routes["/api/my/games"] = () => ({ body: mine });
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const settle = async () => {
  for (let i = 0; i < 3; i++) await act(async () => {});
};
const posts = () => calls.filter((c) => c.method === "POST");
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
    spots: 8,
    joined: 0,
    held: 0,
    waiting: 0,
    visibility: "private",
    waitlist: true,
    intensity: "any",
    adultsOnly: false,
    seriesId: null,
    share: 5,
    autoAccept: false,
    note: null,
    status: "open",
    payOnline: true,
    yours: true,
    players: [],
    ...over,
  } as OpenGame;
}

const p = (id: number, name: string, status: GamePlayer["status"], paid = false): GamePlayer => ({
  id,
  userId: id + 100,
  name,
  level: null,
  status,
  paid,
  noShow: false,
  expiresAt: null,
  invited: true,
  toConfirm: false,
});

const textOf = (a: HTMLElement) => new URL(a.getAttribute("href")!).searchParams.get("text")!;

describe("the roll call's reminder and tally", () => {
  const rollCall = { groupId: 7, groupName: "Tuesday Smashers", groupPublic: false, sentAt: "2026-11-20 08:00:00" };

  it("reminds those who have not answered in one tap, and then says when it did", async () => {
    mine.hosting = [game({ id: 15, joined: 2, rollCall, players: [p(1, "Bala", "accepted"), p(2, "Chong", "accepted"), p(3, "Devi", "invited"), p(4, "Eng", "invited")] })];
    routes["POST /api/games/15"] = { body: { ok: true, reminded: 2, at: "2026-11-21 04:00:00" } };
    render(<GamesPage manageOnly />);
    await settle();
    const card = screen.getByTestId("hosted-15");
    const nudge = within(card).getByTestId("roll-call-nudge");
    expect(nudge.textContent).toBe("Remind the 2 who haven't answered");
    await act(async () => fireEvent.click(nudge));
    await settle();
    expect(posts().map((c) => [c.url, c.body])).toEqual([["/api/games/15", { action: "nudge" }]]);
    expect(screen.getByText("Reminded 2 members.")).toBeTruthy();
  });

  it("offers no second reminder: the host sees when it went, in the venue's time", async () => {
    mine.hosting = [game({ id: 15, rollCall: { ...rollCall, nudgedAt: "2026-11-21 04:00:00" }, players: [p(3, "Devi", "invited")] })];
    render(<GamesPage manageOnly />);
    await settle();
    const card = screen.getByTestId("hosted-15");
    expect(within(card).queryByTestId("roll-call-nudge")).toBeNull();
    // 04:00 UTC is noon in Kuala Lumpur.
    expect(within(card).getByTestId("roll-call-nudged").textContent).toBe("Reminded at 2026-11-21 12:00 PM");
  });

  it("puts how many are in and the places left in the WhatsApp post, never a name", async () => {
    mine.hosting = [game({ id: 15, spots: 8, joined: 6, held: 1, rollCall, players: [p(1, "Bala", "accepted"), p(3, "Devi", "invited")] })];
    render(<GamesPage manageOnly />);
    await settle();
    const text = textOf(within(screen.getByTestId("hosted-15")).getByTestId("roll-call-share"));
    expect(text).toContain("6 in, 1 place left");
    expect(text).not.toContain("Bala");
    expect(text).not.toContain("Devi");
  });
});

describe("calling off one date", () => {
  it("asks first, saying how many are told and that paid shares are refunded; Cancel leaves it", async () => {
    mine.hosting = [
      game({
        id: 15,
        joined: 2,
        players: [p(1, "Bala", "accepted", true), p(2, "Chong", "accepted"), p(3, "Devi", "invited"), p(4, "Eng", "waitlisted")],
      }),
    ];
    routes["POST /api/games/15"] = { body: { game: game({ id: 15, status: "cancelled" }) } };
    render(<GamesPage manageOnly />);
    await settle();
    const tools = screen.getByTestId("host-tools-15");
    await act(async () => fireEvent.click(within(tools).getByRole("button", { name: "Call it off" })));
    const ask = screen.getByTestId("cancel-ask-15");
    // Bala, Chong and Eng hear; Devi's invitation is only withdrawn. One share was paid.
    expect(ask.textContent).toContain("Call off this game?");
    expect(ask.textContent).toContain("3 players will be told.");
    expect(ask.textContent).toContain("1 share already paid is refunded by the venue.");
    expect(posts()).toHaveLength(0);
    await act(async () => fireEvent.click(within(ask).getByRole("button", { name: "Cancel" })));
    expect(screen.queryByTestId("cancel-ask-15")).toBeNull();
    expect(posts()).toHaveLength(0);
    await act(async () => fireEvent.click(within(tools).getByRole("button", { name: "Call it off" })));
    await act(async () => fireEvent.click(within(screen.getByTestId("cancel-ask-15")).getByRole("button", { name: "Call it off" })));
    await settle();
    expect(posts().map((c) => [c.url, c.body])).toEqual([["/api/games/15", { action: "cancel" }]]);
  });

  it("says nobody is told where nobody has joined", async () => {
    mine.hosting = [game({ id: 15, players: [] })];
    render(<GamesPage manageOnly />);
    await settle();
    await act(async () => fireEvent.click(within(screen.getByTestId("host-tools-15")).getByRole("button", { name: "Call it off" })));
    expect(screen.getByTestId("cancel-ask-15").textContent).toContain("Nobody has joined or asked yet, so nobody is told.");
  });
});

describe("the week at a glance", () => {
  it("shows each weekly game's next date in full, later dates one line each that open on a tap, and past ones out of the way", async () => {
    const players = [p(1, "Bala", "accepted", true), p(2, "Chong", "accepted"), p(3, "Devi", "accepted", true), p(4, "Eng", "invited")];
    mine.hosting = [
      game({ id: 30, seriesId: 4, date: addDays(todayISO(), -6), joined: 3, players }),
      game({ id: 31, seriesId: 4, date: day, joined: 3, players }),
      game({ id: 32, seriesId: 4, date: addDays(day, 7), joined: 1, players: [p(5, "Fahmi", "accepted")] }),
      game({ id: 33, seriesId: 4, date: addDays(day, 14), status: "cancelled" }),
      game({ id: 40, date: addDays(day, 1), joined: 0, share: 0 }),
    ];
    render(<GamesPage manageOnly />);
    await settle();
    // The next date in full: in (the host included, as the card's line counts them, B290), paid, still to pay (one unpaid at RM5).
    expect(screen.getByTestId("glance-31").textContent).toBe("4 in, host included · 2 paid their share · RM5.00 still to pay the venue");
    expect(within(screen.getByTestId("hosted-31")).getByTestId("host-tools-31")).toBeTruthy();
    // A one-off game is its own next date; free, it says only who is in.
    expect(screen.getByTestId("glance-40").textContent).toBe("1 in, host included");
    // Later dates, one line each.
    expect(screen.queryByTestId("hosted-32")).toBeNull();
    expect(screen.getByTestId("hosted-line-32").textContent).toContain("2 of 9 players, host included");
    expect(screen.getByTestId("hosted-line-33").textContent).toContain("Called off");
    await act(async () => fireEvent.click(screen.getByTestId("hosted-line-32")));
    expect(within(screen.getByTestId("hosted-32")).getByTestId("glance-32").textContent).toBe("2 in, host included · 0 paid their share · RM5.00 still to pay the venue");
    // The past, on asking.
    expect(screen.queryByTestId("hosted-30")).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Show 1 past game" })));
    expect(screen.getByTestId("hosted-30")).toBeTruthy();
  });

  it("opens a later date the address picks out", async () => {
    window.history.replaceState(null, "", "/games/mine?game=32");
    mine.hosting = [game({ id: 31, seriesId: 4, date: day }), game({ id: 32, seriesId: 4, date: addDays(day, 7) })];
    render(<GamesPage manageOnly />);
    await settle();
    expect(screen.getByTestId("hosted-32")).toBeTruthy();
    expect(screen.queryByTestId("hosted-line-32")).toBeNull();
  });
});

describe("changing a game", () => {
  it("sends places, share, level and note, for this and later dates of a weekly game", async () => {
    mine.hosting = [game({ id: 31, seriesId: 4, spots: 8, share: 5, note: "Bring water" })];
    routes["POST /api/games/31"] = { body: { game: game({ id: 31 }), later: { changed: 2, skipped: [{ date: addDays(day, 14), reason: "Somebody has paid their share, or is paying it: the share stays as it is." }] } } };
    render(<GamesPage manageOnly />);
    await settle();
    await act(async () => fireEvent.click(within(screen.getByTestId("host-tools-31")).getByRole("button", { name: "Change details" })));
    const form = screen.getByTestId("edit-game-31");
    fireEvent.change(within(form).getByLabelText("Players wanted"), { target: { value: "6" } });
    fireEvent.change(within(form).getByLabelText(/Each player pays/), { target: { value: "6.5" } });
    fireEvent.change(within(form).getByLabelText("Level"), { target: { value: "intermediate" } });
    fireEvent.change(within(form).getByLabelText("Note for players (optional)"), { target: { value: "Court 3" } });
    fireEvent.click(within(form).getByLabelText("This and later dates"));
    await act(async () => fireEvent.submit(form));
    await settle();
    expect(posts().map((c) => [c.url, c.body])).toEqual([
      ["/api/games/31", { action: "edit", spots: 6, share: 6.5, level: "intermediate", note: "Court 3", later: true }],
    ]);
    const said = within(screen.getByTestId("edit-game-31")).getByRole("status").textContent!;
    expect(said).toContain("Saved, here and on 2 later dates.");
    expect(said).toContain("Left as it was on");
  });

  it("keeps the share as it is once somebody has paid, and says a refusal in the form", async () => {
    mine.hosting = [game({ id: 31, players: [p(1, "Bala", "accepted", true)], joined: 1 })];
    routes["POST /api/games/31"] = {
      status: 409,
      body: { error: "1 player is in or holds a place already: no fewer places than that.", code: "GAME_EDIT_FEWER", vars: { n: 1 } },
    };
    render(<GamesPage manageOnly />);
    await settle();
    await act(async () => fireEvent.click(within(screen.getByTestId("host-tools-31")).getByRole("button", { name: "Change details" })));
    const form = screen.getByTestId("edit-game-31");
    expect((within(form).getByLabelText(/Each player pays/) as HTMLInputElement).disabled).toBe(true);
    expect(form.textContent).toContain("Somebody has paid their share, so the share stays as it is.");
    // A one-off game has no later dates to choose.
    expect(within(form).queryByLabelText("This and later dates")).toBeNull();
    await act(async () => fireEvent.submit(form));
    await settle();
    expect(within(form).getByRole("alert").textContent).toBe("1 player is in or holds a place already: no fewer places than that.");
  });
});

describe("a weekly game carried on", () => {
  it("offers booking the next weeks, and carries it on into the weekly booking that fits", async () => {
    const link = "/venue/1?sport=badminton&date=2026-12-08&court=3&start=1200&minutes=120&weeks=8";
    routes["/api/games/series"] = {
      body: {
        series: [{ id: 4, title: "Tuesday nights", group: null, games: [game({ seriesId: 4 })], next: { date: "2026-12-08", weeks: 8, link, from: null }, carryOn: null }],
        weeklyBookings: [],
      },
    };
    render(<GamesPage manageOnly />);
    await settle();
    const weekly = screen.getByTestId("weekly-games");
    expect(within(weekly).getByRole("link", { name: "Book the next 8 weeks" }).getAttribute("href")).toBe(link);
    expect(within(weekly).queryByRole("button", { name: "Carry it on" })).toBeNull();
  });

  it("carries it on with the booking that fits chosen first", async () => {
    routes["/api/games/series"] = {
      body: {
        series: [{ id: 4, title: "Tuesday nights", group: null, games: [], next: { date: "2026-12-08", weeks: 8, link: "/venue/1", from: null }, carryOn: "MS-NEXT1" }],
        weeklyBookings: [
          { code: "MS-OTHER", seriesCode: "SR-B", date: "2026-12-03", dates: 4, venueName: "Arena PJ", courtName: "Court 1", startHour: 9 },
          { code: "MS-NEXT1", seriesCode: "SR-C", date: "2026-12-08", dates: 8, venueName: "Arena PJ", courtName: "Court 3", startHour: 20 },
        ],
      },
    };
    routes["POST /api/games/series/4"] = { body: { series: {}, skipped: [] } };
    render(<GamesPage manageOnly />);
    await settle();
    const weekly = screen.getByTestId("weekly-games");
    // Run out: no dates left, and the booking already made is what is offered, not another.
    expect(weekly.textContent).toContain("No dates left.");
    expect(within(weekly).queryByRole("link", { name: "Book the next 8 weeks" })).toBeNull();
    expect((within(weekly).getByTestId("carry-on-booking-4") as HTMLSelectElement).value).toBe("MS-NEXT1");
    await act(async () => fireEvent.click(within(weekly).getByRole("button", { name: "Carry it on" })));
    await settle();
    expect(posts().map((c) => [c.url, c.body])).toEqual([["/api/games/series/4", { action: "carryOn", bookingCode: "MS-NEXT1" }]]);
    expect(screen.getByText("Carried on: each new date has its game, with the same settings and group.")).toBeTruthy();
  });

  it("says when the next weeks can be booked, while they are too far ahead", async () => {
    routes["/api/games/series"] = {
      body: {
        series: [{ id: 4, title: null, group: null, games: [game({ seriesId: 4 })], next: { date: "2026-12-22", weeks: 8, link: null, from: "2026-12-08" }, carryOn: null }],
        weeklyBookings: [],
      },
    };
    render(<GamesPage manageOnly />);
    await settle();
    expect(screen.getByTestId("carry-on-4").textContent).toMatch(/^The next weeks, from .+, can be booked from .+\.$/);
  });
});

describe("the focused personal games workspace", () => {
  it("shows just the selected owned game and no discovery or other games", async () => {
    window.history.replaceState(null, "", "/games/mine?game=32");
    mine.hosting = [game({ id: 31 }), game({ id: 32 })];
    mine.playing = [game({ id: 40 })];
    render(<GamesPage manageOnly />);
    await settle();
    expect(screen.getByTestId("my-games-page")).toBeTruthy();
    expect(screen.getByTestId("hosted-32")).toBeTruthy();
    expect(screen.queryByTestId("hosted-31")).toBeNull();
    expect(screen.queryByTestId("playing-40")).toBeNull();
    expect(calls.some((c) => c.url.startsWith("/api/games?") || c.url === "/api/my/levels" || c.url === "/api/games/series")).toBe(false);
  });

  it("does not look up a game outside the player's own list", async () => {
    window.history.replaceState(null, "", "/games/mine?game=99&link=private-token");
    mine.hosting = [game({ id: 31 })];
    render(<GamesPage manageOnly />);
    await settle();
    expect(screen.getByTestId("my-games-empty")).toBeTruthy();
    expect(screen.queryByTestId("hosted-31")).toBeNull();
    expect(calls.some((c) => c.url.startsWith("/api/games/99"))).toBe(false);
  });

  it("returns to the intended personal game after sign-in", async () => {
    window.history.replaceState(null, "", "/games/mine?game=32");
    routes["/api/my/games"] = { status: 401, body: {} };
    render(<GamesPage manageOnly />);
    await settle();
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe(`/login?next=${encodeURIComponent("/games/mine?game=32")}`);
    expect(calls.some((c) => c.url === "/api/games/series")).toBe(false);
  });
});

describe("focused game recruitment", () => {
  it("counts held places separately and keeps invitation and management options secondary", async () => {
    window.history.replaceState(null, "", "/games/mine?game=31");
    mine.hosting = [game({ id: 31, spots: 4, joined: 1, held: 1, players: [p(1, "Bala", "accepted"), p(2, "Devi", "requested")] })];
    render(<GamesPage manageOnly />);
    await settle();
    const summary = screen.getByTestId("recruitment-summary");
    expect(summary.textContent).toContain("2 spots left");
    expect(summary.textContent).toContain("1 held");
    expect(summary.textContent).toContain("1 awaiting approval");
    expect(screen.getByTestId("recruit-invite-options").hasAttribute("open")).toBe(false);
    expect(screen.getByTestId("recruit-management-options").hasAttribute("open")).toBe(false);
    expect(posts()).toHaveLength(0);
  });

  it("creates a link only on request, shares the true remaining places and clears it after confirmed withdrawal", async () => {
    window.history.replaceState(null, "", "/games/mine?game=31");
    mine.hosting = [game({ id: 31, spots: 4, joined: 1, held: 1 })];
    routes["POST /api/games/31"] = (init) => JSON.parse(String(init?.body)).action === "link"
      ? { body: { url: "https://example.test/games?game=31&link=abc", code: "ABCD", expiresAt: "2026-12-19T12:00:00Z" } }
      : { body: { revoked: 1 } };
    render(<GamesPage manageOnly />);
    await settle();
    expect(posts()).toHaveLength(0);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Make a link" })));
    expect(textOf(screen.getByTestId("game-link-share"))).toContain("Places left: 2");
    const management = screen.getByTestId("recruit-management-options");
    management.setAttribute("open", "");
    await act(async () => fireEvent.click(within(management).getByRole("button", { name: "Withdraw links" })));
    expect(posts()).toHaveLength(1);
    await act(async () => fireEvent.click(within(management).getAllByRole("button", { name: "Withdraw links" })[1]));
    expect(posts()).toHaveLength(2);
    expect(screen.queryByTestId("game-link")).toBeNull();
  });

  it("copies the link, its code and the whole message, each saying Copied: for a chat that is not WhatsApp", async () => {
    window.history.replaceState(null, "", "/games/mine?game=31");
    mine.hosting = [game({ id: 31, spots: 4, joined: 1 })];
    routes["POST /api/games/31"] = { body: { url: "https://example.test/games?game=31&link=abc", code: "ABCD", expiresAt: "2026-12-19T12:00:00Z" } };
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    try {
      render(<GamesPage manageOnly />);
      await settle();
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Make a link" })));
      const share = within(screen.getByTestId("recruit-share"));
      await act(async () => fireEvent.click(share.getByRole("button", { name: "Copy link" })));
      expect(writeText).toHaveBeenLastCalledWith("https://example.test/games?game=31&link=abc");
      expect(share.getByTestId("game-link-copy").textContent).toContain("Copied");
      await act(async () => fireEvent.click(share.getByRole("button", { name: "Copy code" })));
      expect(writeText).toHaveBeenLastCalledWith("ABCD");
      await act(async () => fireEvent.click(share.getByRole("button", { name: "Copy message" })));
      const sent = new URL(share.getByTestId("game-link-share").getAttribute("href")!).searchParams.get("text");
      expect(writeText).toHaveBeenLastCalledWith(sent);
      expect(sent).toContain("ABCD");
    } finally {
      Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    }
  });

  it("retains an email on a refused invitation instead of pretending it was sent", async () => {
    window.history.replaceState(null, "", "/games/mine?game=31");
    mine.hosting = [game({ id: 31 })];
    routes["POST /api/games/31"] = { status: 409, body: { error: "Invitation refused." } };
    render(<GamesPage manageOnly />);
    await settle();
    const options = screen.getByTestId("recruit-invite-options");
    options.setAttribute("open", "");
    const field = within(options).getByPlaceholderText("Invite by email") as HTMLInputElement;
    // Somebody else's address: named for a screen reader, and not filled in with the host's own.
    expect(within(options).getByLabelText("Invite by email")).toBe(field);
    expect(field.getAttribute("autocomplete")).toBe("off");
    fireEvent.change(field, { target: { value: "friend@example.test" } });
    await act(async () => fireEvent.submit(field.closest("form")!));
    expect(field.value).toBe("friend@example.test");
    expect(screen.getByRole("alert").textContent).toContain("Invitation refused.");
  });
});

describe("personal games partial failure", () => {
  it("keeps valid personal games visible if weekly management fails and allows retry", async () => {
    mine.hosting = [game({ id: 31 })];
    routes["/api/games/series"] = { status: 503, body: {} };
    render(<GamesPage manageOnly />);
    await settle();
    expect(screen.getByTestId("hosted-31")).toBeTruthy();
    expect(screen.getByTestId("weekly-load-error")).toBeTruthy();
    routes["/api/games/series"] = { body: { series: [], weeklyBookings: [] } };
    await act(async () => fireEvent.click(within(screen.getByTestId("weekly-load-error")).getByRole("button")));
    await settle();
    expect(screen.queryByTestId("weekly-load-error")).toBeNull();
    expect(screen.getByTestId("hosted-31")).toBeTruthy();
  });
});
