// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";

import GamesPage from "../../src/app/games/GamesClient";
import type { GamePlayer, OpenGame } from "../../src/lib/games";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * Organising a game on a phone, from the journey walk of 19 December 2026 (docs/roadmap/known-limitations.md, B286–B292):
 * stopping taking players asks first and can be undone, a link lasts what the host chooses and says until when in the
 * venue's time, the hosting form starts from the booking and the format, the game is passed on from the screen that
 * opens it, the host's card says its money and counts plainly, opening a weekly game with a group says what will happen,
 * and a player's own card keeps the game in view and offers the way back in.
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
  routes["GET /api/groups?mine=1"] = { body: { groups: [] } };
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
const posts = (path?: string) => calls.filter((c) => c.method === "POST" && (!path || c.url === path));
const day = addDays(todayISO(), 3);
const textOf = (el: HTMLElement) => new URL(el.getAttribute("href")!).searchParams.get("text")!;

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
    joined: 0,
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

const p = (id: number, name: string, status: GamePlayer["status"], paid = false): GamePlayer =>
  ({ id, userId: 100 + id, name, level: null, status, paid, noShow: false, expiresAt: null, invited: false, toConfirm: false }) as GamePlayer;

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

describe("stopping taking players (B286)", () => {
  it("asks first; Not now leaves the game taking players", async () => {
    mine.hosting = [game({ id: 15, yours: true, players: [] })];
    routes["POST /api/games/15"] = { body: { game: game({ id: 15, status: "closed" }) } };
    render(<GamesPage manageOnly />);
    await settle();
    await act(async () => fireEvent.click(within(screen.getByTestId("hosted-15")).getByRole("button", { name: "Stop taking players" })));
    const dialog = screen.getByRole("dialog", { name: "Stop taking players?" });
    expect(dialog.textContent).toContain("you can take players again until it starts");
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Not now" })));
    expect(posts()).toEqual([]);
  });

  it("offers Take players again on a stopped game, and keeps calling it off and its other tools", async () => {
    mine.hosting = [game({ id: 15, yours: true, status: "closed", players: [p(1, "Bala", "accepted")], joined: 1 })];
    routes["POST /api/games/15"] = { body: { game: game({ id: 15 }) } };
    render(<GamesPage manageOnly />);
    await settle();
    const card = screen.getByTestId("hosted-15");
    expect(card.textContent).toContain("Not taking players");
    const tools = within(card).getByTestId("host-tools-15");
    expect(within(tools).getByRole("button", { name: "Call it off" })).toBeTruthy();
    expect(within(tools).getByRole("button", { name: "Change details" })).toBeTruthy();
    expect(within(tools).getByRole("button", { name: "Withdraw links" })).toBeTruthy();
    // Nothing the server refuses on a stopped game: no new link, no invitations.
    expect(within(tools).queryByRole("button", { name: "Make a link" })).toBeNull();
    expect(within(tools).queryByTestId("recruit-invite-options")).toBeNull();
    await act(async () => fireEvent.click(within(card).getByRole("button", { name: "Take players again" })));
    expect(posts("/api/games/15").map((c) => c.body)).toEqual([{ action: "reopen" }]);
    expect(screen.getByText("Taking players again.")).toBeTruthy();
  });
});

describe("how long a link lasts, and until when it says (B287)", () => {
  it("lasts until the game starts unless the host chooses shorter, said in the venue's time and the reader's words", async () => {
    mine.hosting = [game({ id: 31, yours: true, date: addDays(todayISO(), 10), players: [] })];
    routes["POST /api/games/31"] = { body: { url: "https://example.test/games?game=31&link=abc", code: "ABCD", expiresAt: "2026-12-29 12:00:00" } };
    render(<GamesPage manageOnly />);
    await settle();
    const tools = screen.getByTestId("host-tools-31");
    const lasts = within(tools).getByLabelText("Link works") as HTMLSelectElement;
    expect([...lasts.options].map((o) => o.textContent)).toEqual(["Until the game starts", "For a day", "For 3 days", "For 7 days"]);
    await act(async () => fireEvent.click(within(tools).getByRole("button", { name: "Make a link" })));
    expect(posts("/api/games/31")[0].body).toEqual({ action: "link", hours: 336 });
    // 12:00 UTC is 8:00 PM in Kuala Lumpur, on the day written in words, never as stored.
    const until = screen.getByTestId("game-link-until").textContent!;
    expect(until).toBe("Anyone with this link can ask to join until Tue, 29 Dec, 8:00 PM:");
    expect(until).not.toMatch(/\d{4}-\d{2}-\d{2}|12:00/);
    fireEvent.change(lasts, { target: { value: "24" } });
    await act(async () => fireEvent.click(within(tools).getByRole("button", { name: "Make a link" })));
    expect(posts("/api/games/31")[1].body).toEqual({ action: "link", hours: 24 });
  });

  it("offers no choice longer than the time left before the game", async () => {
    mine.hosting = [game({ id: 32, yours: true, date: addDays(todayISO(), 2), players: [] })];
    render(<GamesPage manageOnly />);
    await settle();
    const options = [...(within(screen.getByTestId("host-tools-32")).getByLabelText("Link works") as HTMLSelectElement).options].map((o) => o.textContent);
    expect(options).not.toContain("For 3 days");
    expect(options[0]).toBe("Until the game starts");
  });
});

describe("the hosting form's starting points (B288)", () => {
  beforeEach(() => {
    routes["/api/my/bookings"] = { body: { bookings: [booking()] } };
    routes["/api/games/hostable"] = { body: { codes: ["MS-NEW1"] } };
    routes["POST /api/games"] = { body: { game: game({ id: 42 }) } };
  });

  it("sets Players wanted from the format chosen, and keeps the format and level in view, out of More", async () => {
    render(<GamesPage hostOnly />);
    await settle();
    const more = screen.getByTestId("host-more-options");
    expect(within(more).queryByLabelText("Format")).toBeNull();
    expect(within(more).queryByLabelText("Level")).toBeNull();
    const wanted = screen.getByLabelText("Players wanted") as HTMLInputElement;
    expect(wanted.value).toBe("1");
    fireEvent.change(screen.getByLabelText("Format"), { target: { value: "doubles" } });
    expect(wanted.value).toBe("3");
    fireEvent.change(screen.getByLabelText("Format"), { target: { value: "singles" } });
    expect(wanted.value).toBe("1");
    // A format with no number of its own leaves the host's number as it is.
    fireEvent.change(wanted, { target: { value: "5" } });
    fireEvent.change(screen.getByLabelText("Format"), { target: { value: "rotation" } });
    expect(wanted.value).toBe("5");
    fireEvent.change(screen.getByLabelText("Format"), { target: { value: "mixed_doubles" } });
    fireEvent.change(screen.getByLabelText("Level"), { target: { value: "beginner" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Find players" })));
    expect(posts("/api/games")[0].body).toMatchObject({ spots: 3, format: "mixed_doubles", level: "beginner" });
  });

  it("starts on Every week when the booking is a weekly one, and This date only opens one game", async () => {
    routes["/api/my/bookings"] = { body: { bookings: [booking({ seriesCode: "SR-ABC" })] } };
    routes["POST /api/games/series"] = { body: { series: { games: [game({ id: 50 })] }, skipped: [] } };
    render(<GamesPage hostOnly />);
    await settle();
    const weekly = screen.getByTestId("host-weekly");
    expect(screen.getByTestId("host-more-options").contains(weekly)).toBe(false);
    expect((within(weekly).getByLabelText("Every week (this booking repeats weekly)") as HTMLInputElement).checked).toBe(true);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Find players" })));
    expect(posts("/api/games/series")).toHaveLength(1);
    expect(posts("/api/games")).toHaveLength(0);
  });

  it("opens one game on a weekly booking when This date only is chosen", async () => {
    routes["/api/my/bookings"] = { body: { bookings: [booking({ seriesCode: "SR-ABC" })] } };
    render(<GamesPage hostOnly />);
    await settle();
    fireEvent.click(within(screen.getByTestId("host-weekly")).getByLabelText("This date only"));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Find players" })));
    expect(posts("/api/games")).toHaveLength(1);
    expect(posts("/api/games/series")).toHaveLength(0);
  });
});

describe("passing the game on as it opens (B289)", () => {
  beforeEach(() => {
    routes["/api/my/bookings"] = { body: { bookings: [booking()] } };
    routes["/api/games/hostable"] = { body: { codes: ["MS-NEW1"] } };
  });

  it("offers Share on WhatsApp and Copy on Your game is open: a public game by its own address, saying what it is", async () => {
    routes["POST /api/games"] = { body: { game: game({ id: 42, title: "Friday smash", level: "intermediate", intensity: "casual", share: 10, spots: 3, joined: 0 }) } };
    render(<GamesPage hostOnly />);
    await settle();
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Find players" })));
    expect(screen.getByText("Your game is open. Players can find it now.")).toBeTruthy();
    const share = screen.getByTestId("host-share-now");
    const text = textOf(within(share).getByTestId("host-share-whatsapp"));
    expect(text.split("\n")[0]).toBe("Friday smash");
    expect(text).toMatch(/^Badminton at Arena PJ, \w{3}, \d{1,2} \w{3}, 8:00 PM–10:00 PM\.$/m);
    expect(text).toContain("Level: Intermediate · Casual.");
    expect(text).toContain("RM10.00 each, paid to the venue.");
    expect(text).toContain(`Places left: 3. Ask to join: ${window.location.origin}/games?game=42`);
    // The game's own address, and nothing else: no link token, no booking code.
    expect(text).not.toContain("link=");
    expect(text).not.toContain("MS-HOST1");
    expect(within(share).getByRole("button", { name: "Copy link" })).toBeTruthy();
    expect(within(share).getByRole("button", { name: "Copy message" })).toBeTruthy();
    // Nothing was made for it.
    expect(posts().map((c) => c.url)).toEqual(["/api/games"]);
  });

  it("makes a private game's link only when asked, from the same screen", async () => {
    routes["POST /api/games"] = { body: { game: game({ id: 43, visibility: "private", share: 0 }) } };
    routes["POST /api/games/43"] = { body: { url: "https://example.test/games?game=43&link=tok", code: "K7Q4-MXR2", expiresAt: "2026-12-22 12:00:00" } };
    render(<GamesPage hostOnly />);
    await settle();
    fireEvent.change(screen.getByLabelText("Who can find it"), { target: { value: "private" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Find players" })));
    const share = screen.getByTestId("host-share-now");
    expect(within(share).queryByTestId("game-link-share")).toBeNull();
    await act(async () => fireEvent.click(within(share).getByRole("button", { name: "Make a link" })));
    expect(posts("/api/games/43").map((c) => c.body)).toEqual([{ action: "link" }]);
    const text = textOf(within(share).getByTestId("game-link-share"));
    expect(text).toContain("Free to join.");
    expect(text).toContain("Ask to join: https://example.test/games?game=43&link=tok");
    expect(text).toContain("K7Q4-MXR2");
  });
});

describe("the host's card in plain words (B290)", () => {
  it("puts who asked, with Accept and Decline, above the folded money, and counts players as the card's line does", async () => {
    mine.hosting = [
      game({
        id: 15,
        yours: true,
        joined: 0,
        players: [p(1, "Bala", "requested")],
        financialExposure: { bookingTotal: 40, covered: 0, outstanding: 40, unpaidAccepted: 0, possibleAcceptedContribution: 0, outstandingIfAcceptedPay: 40, refundablePlayerShares: 0 },
      }),
    ];
    render(<GamesPage manageOnly />);
    await settle();
    const card = screen.getByTestId("hosted-15");
    expect(card.textContent).toContain("1 of 4 players, host included");
    expect(within(card).getByTestId("glance-15").textContent).toBe("1 in, host included · 0 paid their share");
    const accept = within(card).getByRole("button", { name: "Accept" });
    const money = within(card).getByTestId("host-financial-summary");
    expect(accept.compareDocumentPosition(money) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(money.hasAttribute("open")).toBe(false);
  });

  it("says in everyday words what leaving does with money, meaning the same", async () => {
    mine.playing = [game({ id: 19, share: 5, payOnline: true, mine: { playerId: 9, status: "accepted", paid: true, expiresAt: null } })];
    routes["POST /api/games/19"] = (init?: RequestInit) =>
      JSON.parse(String(init?.body)).action === "leavePreview" ? { body: { quote: { refundAmount: 5, pendingPayment: true, version: "v-19" } } } : { body: {} };
    render(<GamesPage manageOnly />);
    await settle();
    await act(async () => fireEvent.click(within(screen.getByTestId("playing-19")).getByRole("button", { name: "Leave" })));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("If you leave now, the venue refunds the RM5.00 you paid online for your share. The refund comes from the venue and is not instant.");
    expect(dialog.textContent).toContain("A payment of yours is still going through.");
    expect(dialog.textContent).toContain("ask the venue about it");
    expect(dialog.textContent).not.toMatch(/additional|checkout|preview/i);
  });

  it("says nothing is waiting to be refunded where nothing was paid online", async () => {
    mine.playing = [game({ id: 20, share: 5, mine: { playerId: 9, status: "accepted", paid: false, expiresAt: null } })];
    routes["POST /api/games/20"] = (init?: RequestInit) =>
      JSON.parse(String(init?.body)).action === "leavePreview" ? { body: { quote: { refundAmount: 0, pendingPayment: false, version: "v-20" } } } : { body: {} };
    render(<GamesPage manageOnly />);
    await settle();
    await act(async () => fireEvent.click(within(screen.getByTestId("playing-20")).getByRole("button", { name: "Leave" })));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Nothing you paid online is waiting to be refunded.");
  });
});

describe("what opening a weekly game with a group says (B291)", () => {
  beforeEach(() => {
    routes["GET /api/groups?mine=1"] = { body: { groups: [{ id: 7, name: "Tuesday Smashers", status: "active", mine: { memberId: 4, role: "member", status: "member" } }] } };
    routes["/api/games/hostable"] = { body: { codes: ["MS-NEW1"] } };
  });

  for (const [days, said] of [
    [10, "Weekly game set up: a game on each date of the booking. Your group is invited to each date 6 days before it, and each member answers in or out."],
    [3, "Weekly game set up: a game on each date of the booking. Your group is invited to each date 6 days before it; the first date is that near, so its invitations have gone now."],
  ] as const) {
    it(`says the group is invited ${days > 6 ? "6 days before each date" : "now, the first date being near"}, not that it is invited already`, async () => {
      const first = addDays(todayISO(), days);
      routes["/api/my/bookings"] = { body: { bookings: [booking({ date: first, seriesCode: "SR-ABC" })] } };
      routes["POST /api/games/series"] = { body: { series: { games: [game({ id: 51, date: first }), game({ id: 52, date: addDays(first, 7) })] }, skipped: [] } };
      render(<GamesPage hostOnly />);
      await settle();
      fireEvent.change(screen.getByLabelText("Invite a group each week"), { target: { value: "7" } });
      await act(async () => fireEvent.click(screen.getByRole("button", { name: "Find players" })));
      expect(posts("/api/games/series")[0].body).toMatchObject({ groupId: 7 });
      expect(screen.getByText(said)).toBeTruthy();
      expect(screen.queryByText(/your group is invited, and each will answer/)).toBeNull();
    });
  }
});

describe("a player's own card (B292)", () => {
  it("keeps the game's summary in view after asking to join it, with no second way in", async () => {
    window.history.replaceState(null, "", "/games?game=12");
    routes["/api/games/12"] = () => ({ body: { game: game({ id: 12 }) } });
    routes["POST /api/games/12"] = () => {
      mine = { ...mine, playing: [game({ id: 12, mine: { playerId: 9, status: "requested", paid: false, expiresAt: null } })] };
      return { body: { game: mine.playing[0] } };
    };
    render(<GamesPage />);
    await settle();
    await act(async () => fireEvent.click(within(screen.getByTestId("shared-game")).getByRole("button", { name: "Ask to join" })));
    await settle();
    const summary = screen.getByTestId("shared-game");
    expect(within(summary).getByTestId("game-summary").textContent).toContain("Arena PJ");
    expect(within(summary).queryByRole("button", { name: "Ask to join" })).toBeNull();
    expect(within(screen.getByTestId("playing-12")).getByText(/Asked: waiting for Aina/)).toBeTruthy();
  });

  it("is headed by the game, not Manage game", async () => {
    window.history.replaceState(null, "", "/games/mine?game=17");
    mine.playing = [game({ id: 17, mine: { playerId: 9, status: "accepted", paid: false, expiresAt: null } })];
    render(<GamesPage manageOnly />);
    await settle();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Badminton at Arena PJ");
    expect(screen.queryByText("Manage game")).toBeNull();
  });

  it("after withdrawing, offers Ask to join again where the game still takes players, not that it is not theirs", async () => {
    window.history.replaceState(null, "", "/games/mine?game=17");
    mine.playing = [game({ id: 17, mine: { playerId: 9, status: "requested", paid: false, expiresAt: null } })];
    routes["POST /api/games/17"] = () => {
      mine = { ...mine, playing: [] };
      return { body: { game: null } };
    };
    render(<GamesPage manageOnly />);
    await settle();
    await act(async () => fireEvent.click(within(screen.getByTestId("playing-17")).getByRole("button", { name: "Withdraw" })));
    const dialog = screen.getByRole("dialog", { name: "Withdraw your request?" });
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Withdraw" })));
    await settle();
    const left = screen.getByTestId("my-games-left");
    expect(left.textContent).toContain("You're not in this game now.");
    expect(left.textContent).not.toContain("This game is not in your games.");
    expect(within(left).getByRole("link", { name: "Ask to join again" }).getAttribute("href")).toBe("/games?game=17");
    // Nothing looked up for it: the way back is the game's own public page.
    expect(calls.some((c) => c.method === "GET" && c.url.startsWith("/api/games/17"))).toBe(false);
  });

  it("offers no way back into a private game", async () => {
    window.history.replaceState(null, "", "/games/mine?game=18");
    mine.playing = [game({ id: 18, visibility: "private", mine: { playerId: 9, status: "accepted", paid: false, expiresAt: null } })];
    routes["POST /api/games/18"] = (init?: RequestInit) => {
      if (JSON.parse(String(init?.body)).action === "leavePreview") return { body: { quote: { refundAmount: 0, pendingPayment: false, version: "v" } } };
      mine = { ...mine, playing: [] };
      return { body: {} };
    };
    render(<GamesPage manageOnly />);
    await settle();
    await act(async () => fireEvent.click(within(screen.getByTestId("playing-18")).getByRole("button", { name: "Leave" })));
    const dialog = await screen.findByRole("dialog");
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Confirm leaving" })));
    await settle();
    const left = screen.getByTestId("my-games-left");
    expect(within(left).queryByTestId("ask-again")).toBeNull();
  });
});
