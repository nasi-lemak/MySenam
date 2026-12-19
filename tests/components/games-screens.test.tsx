// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import GamesPage from "../../src/app/games/GamesClient";
import GroupsPage from "../../src/app/games/groups/page";
import GroupPage from "../../src/app/games/groups/[id]/page";
import PreferencesPage from "../../src/app/games/preferences/page";
import type { OpenGame } from "../../src/lib/games";
import type { Group } from "../../src/lib/groups";
import type { PlayerProfile } from "../../src/lib/player-profiles";
import { addDays, todayISO } from "../../src/lib/time";

/**
 * The matchmaking screens (ADR 0016): `/games` (open games to find and join,
 * your own games to run, a booking to open), the groups list and one group,
 * and the playing preferences. What each sends is checked, and what each
 * shows or withholds for who is looking: signed out, a player, the host, the
 * organiser; the opt-ins to being found and invited for declared adults only.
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
  routes["/api/sports"] = { body: { sports: ["badminton", "pickleball"] } };
});
afterEach(() => {
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

const settle = () => act(async () => {});
/** A page's params as Next passes them, already settled, so React's use() reads them at once. */
const resolved = <V,>(value: V) => Object.assign(Promise.resolve(value), { status: "fulfilled", value });
const posts = (path?: string) => calls.filter((c) => c.method !== "GET" && (!path || c.url === path));

const day = addDays(todayISO(), 3);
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
    adultsOnly: true,
    seriesId: null,
    share: 12.5,
    autoAccept: false,
    note: "Doubles, friendly",
    status: "open",
    payOnline: false,
    ...over,
  } as OpenGame;
}

describe("the /games page, signed out", () => {
  beforeEach(() => {
    routes["/api/games"] = { body: { games: [game()], signedIn: false } };
  });

  it("lists open games with their share, places left and host, and asks to sign in to join", async () => {
    render(<GamesPage />);
    await settle();
    const card = screen.getByTestId("game-12");
    expect(within(card).getByText("Arena PJ")).toBeTruthy();
    expect(within(card).getByText("RM12.50 each")).toBeTruthy();
    expect(within(card).getByText("2 spots left")).toBeTruthy();
    expect(within(card).getByText("18+")).toBeTruthy();
    expect(within(card).getByText(/Hosted by Aina/)).toBeTruthy();
    expect(within(card).getByText("“Doubles, friendly”")).toBeTruthy();
    expect(within(card).getByRole("link", { name: "Sign in to join" }).getAttribute("href")).toBe("/login?next=%2Fgames%3Fgame%3D12"); // back to this game once signed in
    // Nothing of an account is asked for or offered.
    expect(calls.some((c) => c.url.startsWith("/api/my/"))).toBe(false);
    expect(screen.queryByText("Playing preferences")).toBeNull();
    expect(screen.queryByText("Need players? Open one of your bookings")).toBeNull();
  });

  it("asks again with the filters chosen", async () => {
    render(<GamesPage />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: /Pickleball/ }));
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Beginner" }));
    await settle();
    expect(calls.filter((c) => c.url.startsWith("/api/games?")).map((c) => c.url).at(-1)).toBe("/api/games?sport=pickleball&level=beginner");
  });

  it("puts the share and the way to join on one row at the card's foot, the button at the right; the links wrap whole", async () => {
    render(<GamesPage />);
    await settle();
    const row = screen.getByTestId("game-action-12").parentElement!;
    expect(row.className).toContain("justify-between");
    expect(row.textContent).toContain("RM12.50 each");
    expect(row.lastElementChild).toBe(screen.getByTestId("game-action-12"));
    screen.getByTestId("game-discovery-more").setAttribute("open", "");
    for (const name of ["Groups", "My teams"]) expect(screen.getByRole("link", { name }).className).toContain("whitespace-nowrap");
    expect(screen.getByRole("link", { name: "Groups" }).parentElement!.className).toContain("flex-wrap");
  });

  it("folds the level and who may join under More filters on a phone, saying how many are on (docs/features/matchmaking.md#hosting-and-joining)", async () => {
    render(<GamesPage />);
    await settle();
    const toggle = screen.getByRole("button", { name: "More filters" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    // Hidden below the small breakpoint only: a wider screen shows them as before.
    const folded = screen.getByRole("button", { name: "Beginner" }).closest("div.space-y-3")!;
    expect(folded.className).toContain("hidden sm:block");
    fireEvent.click(toggle);
    expect(folded.className).not.toContain("hidden");
    fireEvent.click(screen.getByRole("button", { name: "Beginner" }));
    await settle();
    expect(screen.getByRole("button", { name: "Fewer filters" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fewer filters" }));
    expect(screen.getByRole("button", { name: "More filters (1 on)" })).toBeTruthy();
  });

  it("keeps the price, the places free and the venue under More filters, in the address and the query, and back again (docs/features/matchmaking.md#finding-open-games)", async () => {
    routes["/api/games"] = { body: { games: [game()], signedIn: false, venues: [{ id: 1, name: "Arena PJ", n: 1 }, { id: 4, name: "Court Hub", n: 2 }] } };
    render(<GamesPage />);
    await settle();
    expect(screen.queryByTestId("games-narrower")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More filters" }));
    const narrower = screen.getByTestId("games-narrower");
    expect(within(narrower).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Any price", "Free to join", "Up to RM10", "Up to RM20", "Up to RM30",
      "Any number of places", "At least 1", "At least 2", "At least 3", "At least 4",
      "Any venue", "Arena PJ", "Court Hub",
    ]);
    fireEvent.change(within(narrower).getByLabelText("Price per player"), { target: { value: "0" } });
    await settle();
    fireEvent.change(within(narrower).getByLabelText("Places free"), { target: { value: "2" } });
    await settle();
    fireEvent.change(within(narrower).getByLabelText("Venue"), { target: { value: "4" } });
    await settle();
    expect(calls.filter((c) => c.url.startsWith("/api/games?")).map((c) => c.url).at(-1)).toBe("/api/games?venue=4&price=0&places=2");
    expect(window.location.search).toBe("?venue=4&price=0&places=2");
    fireEvent.click(screen.getByRole("button", { name: "Fewer filters" }));
    expect(screen.getByRole("button", { name: "More filters (3 on)" })).toBeTruthy();
    // Back to the address before the last choice: the venue undone, the rest kept.
    window.history.replaceState(null, "", "/games?price=0&places=2");
    await act(async () => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(calls.filter((c) => c.url.startsWith("/api/games?")).map((c) => c.url).at(-1)).toBe("/api/games?price=0&places=2");
  });

  it("opens a shared search with its narrower choices in view, and says so when nothing matches", async () => {
    window.history.replaceState(null, "", "/games?price=5&venue=9");
    routes["/api/games"] = { body: { games: [], signedIn: false, venues: [] } };
    render(<GamesPage />);
    await settle();
    expect(calls.find((c) => c.url.startsWith("/api/games?"))?.url).toBe("/api/games?venue=9&price=5");
    const narrower = screen.getByTestId("games-narrower");
    expect((within(narrower).getByLabelText("Price per player") as HTMLSelectElement).selectedOptions[0].textContent).toBe("Up to RM5");
    expect((within(narrower).getByLabelText("Venue") as HTMLSelectElement).selectedOptions[0].textContent).toBe("The venue chosen");
    expect(screen.getByText(/No open games match these choices/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Any price" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Any venue" }));
    await settle();
    expect(calls.filter((c) => c.url.startsWith("/api/games?")).map((c) => c.url).at(-1)).toBe("/api/games?price=5");
  });

  it("says what the level chosen means, in the words of the sport chosen (docs/features/matchmaking.md#what-each-level-means)", async () => {
    render(<GamesPage />);
    await settle();
    expect(screen.queryByTestId("level-hint")).toBeNull();
    expect(screen.getByRole("button", { name: "Beginner" }).getAttribute("title")).toBe("First time, or still learning the basics");
    fireEvent.click(screen.getByRole("button", { name: "Beginner" }));
    await settle();
    expect(screen.getByTestId("level-hint").textContent).toBe("First time, or still learning the basics");
    fireEvent.click(screen.getByRole("button", { name: /Pickleball/ }));
    await settle();
    expect(screen.getByTestId("level-hint").textContent).toBe("First time, or still learning to rally and keep score");
    expect(screen.getByRole("button", { name: "Competitive" }).getAttribute("title")).toBe("Plays in leagues or tournaments");
  });

  it("shows a private game shared by a link on top, the sign-in coming back to that link", async () => {
    window.history.replaceState(null, "", "/games?game=44&link=abc123");
    routes["/api/games/44"] = { body: { game: game({ id: 44, visibility: "private", venueName: "Hall Cheras" }) } };
    render(<GamesPage />);
    await settle();
    const shared = screen.getByTestId("shared-game");
    expect(within(shared).getByRole("link", { name: "Hall Cheras" })).toBeTruthy();
    expect(calls.some((c) => c.url === "/api/games/44?link=abc123")).toBe(true);
    expect(within(shared).getByRole("link", { name: "Sign in to join" }).getAttribute("href")).toBe(`/login?next=${encodeURIComponent("/games?game=44&link=abc123")}`);
  });
});

describe("the /games page, signed in", () => {
  let mine: { hosting: OpenGame[]; playing: OpenGame[]; noShows: number; maxNoShows: number };
  let games: OpenGame[];
  beforeEach(() => {
    games = [
      game(),
      game({ id: 13, autoAccept: true, venueName: "Court Hub" }),
      game({ id: 14, joined: 3, venueName: "Full House" }),
      game({ id: 15, yours: true, venueName: "My Hall" }),
      game({ id: 16, mine: { playerId: 9, status: "requested", paid: false, expiresAt: null }, venueName: "Asked Arena" }),
    ];
    mine = { hosting: [], playing: [], noShows: 0, maxNoShows: 3 };
    routes["/api/games"] = () => ({ body: { games, signedIn: true } });
    routes["/api/my/games"] = () => ({ body: mine });
    routes["/api/my/levels"] = { body: { levels: {} } };
    routes["/api/games/series"] = { body: { series: [] } };
    routes["/api/games/recommended"] = { status: 404, body: {} };
    routes["/api/my/bookings"] = { body: { bookings: [] } };
  });

  it("offers each game what fits it: ask, join at once, the waiting list, nothing on your own, withdrawing a request", async () => {
    render(<GamesPage />);
    await settle();
    const label = (id: number) => within(screen.getByTestId(`game-${id}`)).getAllByRole("button").map((b) => b.textContent);
    // Two places free in a public game: joining with a friend is offered beside it (docs/features/matchmaking.md#joining-with-a-friend).
    expect(label(12)).toEqual(["Ask to join", "Ask to join with a friend"]);
    expect(label(13)).toEqual(["Join", "Join with a friend"]);
    expect(label(14)).toEqual(["Join the waiting list"]);
    expect(within(screen.getByTestId("game-15")).getByRole("link", { name: /Your game/ }).getAttribute("href")).toBe("/games/mine?game=15");
    expect(within(screen.getByTestId("game-16")).getByText(/Asked: waiting for Aina/)).toBeTruthy();
    expect(label(16)).toEqual(["Withdraw"]);
    screen.getByTestId("game-discovery-more").setAttribute("open", "");
    expect(screen.getByRole("link", { name: "Playing preferences" })).toBeTruthy();
  });

  it("asks before letting an offered place go, leaving the waiting list or withdrawing a request; No thanks to an invitation is one tap", async () => {
    games = [
      game({ id: 21, mine: { playerId: 9, status: "offered", paid: false, expiresAt: null }, venueName: "Offered Hall" }),
      game({ id: 22, mine: { playerId: 9, status: "waitlisted", paid: false, expiresAt: null }, venueName: "Queue Hall" }),
      game({ id: 23, mine: { playerId: 9, status: "invited", paid: false, expiresAt: null }, venueName: "Invite Hall" }),
      game({ id: 16, mine: { playerId: 9, status: "requested", paid: false, expiresAt: null }, venueName: "Asked Arena" }),
    ];
    for (const id of [21, 22, 23, 16]) routes[`POST /api/games/${id}`] = { body: { ok: true } };
    render(<GamesPage />);
    await settle();
    // Let it go: asked, and Not now leaves the place held.
    await act(async () => void fireEvent.click(within(screen.getByTestId("game-21")).getByRole("button", { name: "Let it go" })));
    let dialog = screen.getByRole("dialog", { name: "Let this place go?" });
    expect(dialog.textContent).toContain("It goes to the next person waiting");
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Not now" })));
    expect(posts("/api/games/21")).toEqual([]);
    await act(async () => void fireEvent.click(within(screen.getByTestId("game-21")).getByRole("button", { name: "Let it go" })));
    dialog = screen.getByRole("dialog", { name: "Let this place go?" });
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Let it go" })));
    expect(posts("/api/games/21").map((c) => c.body)).toEqual([{ action: "leave" }]);
    // Leaving the waiting list: asked first.
    await act(async () => void fireEvent.click(within(screen.getByTestId("game-22")).getByRole("button", { name: "Withdraw" })));
    dialog = screen.getByRole("dialog", { name: "Leave the waiting list?" });
    expect(posts("/api/games/22")).toEqual([]);
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Withdraw" })));
    expect(posts("/api/games/22").map((c) => c.body)).toEqual([{ action: "leave" }]);
    // Withdrawing a request to the host: asked first, naming the host.
    await act(async () => void fireEvent.click(within(screen.getByTestId("game-16")).getByRole("button", { name: "Withdraw" })));
    dialog = screen.getByRole("dialog", { name: "Withdraw your request?" });
    expect(dialog.textContent).toContain("Aina will no longer see it");
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Not now" })));
    expect(posts("/api/games/16")).toEqual([]);
    // No thanks to an invitation: at once.
    await act(async () => void fireEvent.click(within(screen.getByTestId("game-23")).getByRole("button", { name: "No thanks" })));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(posts("/api/games/23").map((c) => c.body)).toEqual([{ action: "leave" }]);
  });

  it("on My games, asks before letting an offered place go, as the list does", async () => {
    mine.playing = [game({ id: 24, mine: { playerId: 9, status: "offered", paid: false, expiresAt: null } })];
    routes["POST /api/games/24"] = { body: { ok: true } };
    render(<GamesPage manageOnly />);
    await settle();
    await act(async () => void fireEvent.click(within(screen.getByTestId("playing-24")).getByRole("button", { name: "Let it go" })));
    const dialog = screen.getByRole("dialog", { name: "Let this place go?" });
    expect(posts("/api/games/24")).toEqual([]);
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Let it go" })));
    expect(posts("/api/games/24").map((c) => c.body)).toEqual([{ action: "leave" }]);
  });

  it("joins with a friend: two places, the share each, the friend confirming their own; only where two places are free in a public game", async () => {
    games = [game({ id: 13, autoAccept: true }), game({ id: 17, joined: 2, venueName: "One Left" }), game({ id: 18, visibility: "private", venueName: "Private" })];
    routes["POST /api/games/13"] = { body: { game: game({ id: 13 }) } };
    render(<GamesPage />);
    await settle();
    expect(within(screen.getByTestId("game-17")).queryByTestId("pair-open-17")).toBeNull();
    expect(within(screen.getByTestId("game-18")).queryByTestId("pair-open-18")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Join with a friend" }));
    const form = screen.getByTestId("pair-13");
    expect(form.textContent).toContain("Two places · RM12.50 per person · Your friend must confirm their own participation");
    expect(form.textContent).toContain("for 24 hours at most");
    fireEvent.change(within(form).getByLabelText("Your friend's email"), { target: { value: "kawan@players.my" } });
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Join and invite my friend" }));
    });
    expect(posts("/api/games/13")[0].body).toEqual({ action: "joinWithFriend", email: "kawan@players.my" });
    expect(screen.getByText("You're in, and your friend's place is kept: we have emailed them.")).toBeTruthy();
  });

  it("says a free game is free to join with a friend, and shows the requester where their friend stands, with a way to withdraw", async () => {
    games = [game({ id: 13, share: 0 })];
    mine.playing = [
      game({
        id: 19,
        venueName: "Pair Hall",
        mine: { playerId: 40, status: "accepted", paid: false, expiresAt: null, friend: { invitationId: 77, state: "kept", expiresAt: "2026-12-20 10:00:00" } },
      }),
    ];
    routes["POST /api/games/19"] = { body: { withdrawn: true } };
    render(<GamesPage />);
    await settle();
    fireEvent.click(screen.getByRole("button", { name: "Ask to join with a friend" }));
    expect(screen.getByTestId("pair-13").textContent).toContain("Two places · Free to join ·");
    cleanup();
    render(<GamesPage manageOnly />);
    await settle();
    const line = screen.getByTestId("friend-19");
    expect(line.textContent).toContain("Your friend's place is kept until");
    fireEvent.click(within(line).getByRole("button", { name: "Withdraw my friend's invitation" }));
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Withdraw invitation" }));
    });
    expect(posts("/api/games/19")[0].body).toEqual({ action: "withdrawInvitation", invitationId: 77 });
  });

  it("shows recorded booking finances and distinguishes possible player contributions", async () => {
    mine.hosting = [game({
      id: 15, yours: true, financialExposure: {
        bookingTotal: 100, covered: 40, outstanding: 60, unpaidAccepted: 2,
        possibleAcceptedContribution: 25, outstandingIfAcceptedPay: 35, refundablePlayerShares: 20,
      },
    })];
    render(<GamesPage manageOnly />);
    await settle();
    // In everyday words (B290): what is left to pay in its folded line, the rest on opening it, meaning what it meant.
    const box = screen.getByTestId("host-financial-summary");
    expect(box.tagName).toBe("DETAILS");
    expect(box.hasAttribute("open")).toBe(false);
    expect(box.querySelector("summary")!.textContent).toBe("Paying for the court · RM60 left to pay");
    const finance = within(box);
    expect(finance.getByText("Still to pay")).toBeTruthy();
    expect(finance.getByText("If the 2 players in the game who haven't paid yet pay their shares")).toBeTruthy();
    expect(finance.getByText("Then left for you to pay")).toBeTruthy();
    expect(finance.getByText("Shares paid online, refunded by the venue if those players leave")).toBeTruthy();
    expect(finance.getByText(/Places nobody pays for stay part of your booking/)).toBeTruthy();
    expect(finance.getByText(/MySenam holds no money, and nothing here is promised/)).toBeTruthy();
    expect(box.textContent).not.toMatch(/payout|guaranteed settlement|recorded booking balance/);
  });

  it("shows the host two who asked together as one request, and a friend's place kept by email", async () => {
    mine.hosting = [
      game({
        id: 15,
        yours: true,
        players: [
          { id: 101, userId: 21, name: "Bala", level: null, status: "requested", paid: false, noShow: false, expiresAt: null, invited: false, toConfirm: false },
          { id: 103, userId: 23, name: "Devi", level: null, status: "requested", paid: false, noShow: false, expiresAt: null, invited: true, toConfirm: false, pairOf: 101 },
          { id: 104, userId: 24, name: "Ezra", level: null, status: "accepted", paid: false, noShow: false, expiresAt: null, invited: false, toConfirm: false },
        ],
        emailInvites: [{ id: 6, expiresAt: "2026-12-01 10:00:00", pairOf: 104 }],
      }),
    ];
    render(<GamesPage manageOnly />);
    await settle();
    const hosted = screen.getByTestId("hosted-15");
    expect(within(hosted).getByText(/Bala · with a friend · wants to join/)).toBeTruthy();
    expect(within(hosted).getByText(/Devi · with Bala · wants to join/)).toBeTruthy();
    expect(within(hosted).getByTestId("email-invite").textContent).toContain("Ezra's friend, invited by email");
  });

  it("asks to join, then reads the games again; a refusal is shown", async () => {
    routes["POST /api/games/12"] = { body: { ok: true } };
    routes["POST /api/games/13"] = { status: 403, body: { error: "This game is for players who say they are 18 or over.", code: "ADULTS_ONLY" } };
    render(<GamesPage />);
    await settle();
    await act(async () => {
      fireEvent.click(within(screen.getByTestId("game-12")).getByRole("button", { name: "Ask to join" }));
    });
    expect(posts("/api/games/12")[0].body).toEqual({ action: "join" });
    expect(calls.filter((c) => c.url.startsWith("/api/games?")).length).toBe(2);
    await act(async () => {
      fireEvent.click(within(screen.getByTestId("game-13")).getByRole("button", { name: "Join" }));
    });
    expect(screen.getByText("This game is for players who say they are 18 or over.")).toBeTruthy();
  });

  it("loads saved recruitment targets and sends a save rather than closing", async () => {
    window.history.replaceState(null, "", "/games/mine?game=15");
    mine.hosting = [game({ id: 15, yours: true, recruitmentTargets: { minimumPlayers: 3, minimumPaid: 1 } })];
    routes["POST /api/games/15"] = { body: { targets: { minimumPlayers: 3, minimumPaid: 1 } } };
    render(<GamesPage manageOnly />);
    await settle();
    const recruitment = screen.getByTestId("recruitment-summary");
    recruitment.querySelector("details")!.setAttribute("open", "");
    expect(within(recruitment).getByText(/Saved targets: 3 players/)).toBeTruthy();
    await act(async () => { fireEvent.click(within(recruitment).getByRole("button", { name: "Save targets" })); });
    expect(posts("/api/games/15")[0].body).toEqual({ action: "saveRecruitmentTargets", minimumPlayers: 3, minimumPaid: 1 });
  });

  it("lets the host accept or decline who asked, and stop taking players", async () => {
    mine.hosting = [
      game({
        id: 15,
        yours: true,
        players: [
          { id: 101, userId: 21, name: "Bala", level: "beginner", status: "requested", paid: false, noShow: false, expiresAt: null, invited: false, toConfirm: false },
          { id: 102, userId: 22, name: "Chen", level: null, status: "accepted", paid: true, noShow: false, expiresAt: null, invited: false, toConfirm: false },
        ],
        emailInvites: [{ id: 5, expiresAt: "2026-12-01 10:00:00" }],
      }),
    ];
    routes["POST /api/games/15/players/101"] = { body: { ok: true } };
    routes["POST /api/games/15"] = { body: { ok: true } };
    render(<GamesPage manageOnly />);
    await settle();
    const hosted = screen.getByTestId("hosted-15");
    expect(within(hosted).getByText(/2 of 4 players, host included/)).toBeTruthy();
    expect(within(hosted).getByText(/Bala \(Beginner\) · wants to join/)).toBeTruthy();
    expect(within(hosted).getByText(/Chen · joined, share paid/)).toBeTruthy();
    // Somebody invited by email: nothing about who until they accept; the one thing to do is withdraw it (tests/components/invitation-withdrawals.test.tsx).
    const emailed = within(hosted).getByTestId("email-invite");
    expect(emailed.textContent).toBe("Invited by email, not yet acceptedWithdraw invitation");
    expect(within(emailed).getAllByRole("button").map((b) => b.textContent)).toEqual(["Withdraw invitation"]);
    const bala = within(hosted).getByText(/Bala/).closest("li")!;
    await act(async () => {
      fireEvent.click(within(bala).getByRole("button", { name: "Accept" }));
    });
    expect(posts("/api/games/15/players/101")[0].body).toEqual({ action: "accept" });
    // Stopping asks first (B286); confirmed, it is sent.
    await act(async () => {
      fireEvent.click(within(screen.getByTestId("hosted-15")).getByRole("button", { name: "Stop taking players" }));
    });
    const dialog = screen.getByRole("dialog", { name: "Stop taking players?" });
    await act(async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Stop taking players" })));
    expect(posts("/api/games/15")[0].body).toEqual({ action: "close" });
  });

  it("offers nothing the server would refuse on a game that has started: no answers, no stopping, folded with the past (staging walk, B228)", async () => {
    const yesterday = addDays(todayISO(), -1);
    const requested = { id: 101, userId: 21, name: "Nadia", level: "beginner" as const, status: "requested" as const, paid: false, noShow: false, expiresAt: null, invited: false, toConfirm: false };
    mine.hosting = [game({ id: 15, yours: true, date: yesterday, players: [requested] }), game({ id: 16, yours: true, venueName: "Still To Come", players: [{ ...requested, id: 102 }] })];
    mine.playing = [
      game({ id: 17, date: yesterday, venueName: "Played Hall", mine: { playerId: 9, status: "requested", paid: false, expiresAt: null } }),
      game({ id: 18, venueName: "Coming Hall", mine: { playerId: 10, status: "requested", paid: false, expiresAt: null } }),
    ];
    render(<GamesPage manageOnly />);
    await settle();
    // Still to come: the request is answered as before; the game that has started is out of the way, not listed as waiting.
    expect(within(screen.getByTestId("hosted-16")).getByRole("button", { name: "Accept" })).toBeTruthy();
    expect(within(screen.getByTestId("playing-18")).getByText(/Asked: waiting for Aina/)).toBeTruthy();
    expect(screen.queryByTestId("hosted-15")).toBeNull();
    expect(screen.queryByTestId("playing-17")).toBeNull();
    expect(screen.getByTestId("past-games").textContent).toBe("Show 2 past games");
    await act(async () => fireEvent.click(screen.getByTestId("past-games")));
    const hosted = screen.getByTestId("hosted-15");
    expect(within(hosted).getByTestId("started-15").textContent).toBe("This game has started");
    expect(within(hosted).queryByRole("button", { name: "Accept" })).toBeNull();
    expect(within(hosted).queryByRole("button", { name: "Decline" })).toBeNull();
    expect(within(hosted).queryByRole("button", { name: "Stop taking players" })).toBeNull();
    expect(within(hosted).getByText(/Nadia \(Beginner\) · The game started before this was answered/)).toBeTruthy();
    const played = screen.getByTestId("playing-17");
    expect(played.textContent).toContain("This game has started");
    expect(played.textContent).not.toMatch(/Asked: waiting/);
    expect(within(played).queryByRole("button", { name: "Withdraw" })).toBeNull();
    expect(posts()).toEqual([]);
  });

  it("reviews current online share refund terms and pays only after explicit confirmation", async () => {
    mine.playing = [game({ id: 17, payOnline: true, mine: { playerId: 9, status: "accepted", paid: false, expiresAt: null } })];
    const version = "a".repeat(64);
    routes["POST /api/games/17"] = init => {
      const body = JSON.parse(String(init?.body));
      return body.action === "shareTerms" ? { body: { terms: {
        version, policy: "full-refund-before-start-v1", share: 15, venueName: "Arena PJ",
        courtName: "Court 2", date: day, startHour: 20, endHour: 22, timeZone: "Asia/Kuala_Lumpur", currency: "MYR",
      } } } : { body: { ok: true } };
    };
    render(<GamesPage manageOnly />);
    await settle();
    const pay = () => within(screen.getByTestId("playing-17")).getByRole("button", { name: /Pay my/ });
    await act(async () => fireEvent.click(pay()));
    const dialog = screen.getByRole("dialog", { name: "Review payment and refund terms" });
    expect(dialog.textContent).toContain("RM15.00");
    expect(dialog.textContent).toContain("If you leave before the game starts");
    expect(posts("/api/games/17").map(c => c.body)).toEqual([{ action: "shareTerms" }]);
    await act(async () => fireEvent.click(within(dialog).getByRole("button", { name: "Not now" })));
    expect(posts("/api/games/17")).toHaveLength(1);
    await act(async () => fireEvent.click(pay()));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Agree and continue to payment" })));
    expect(posts("/api/games/17").map(c => c.body)).toEqual([
      { action: "shareTerms" }, { action: "shareTerms" }, { action: "pay", termsVersion: version, confirmed: true },
    ]);
  });

  it("tells a player in a game with no online payment to pay their share at the venue", async () => {
    mine.playing = [game({ id: 17, mine: { playerId: 9, status: "accepted", paid: false, expiresAt: null } })];
    render(<GamesPage manageOnly />);
    await settle();
    const playing = screen.getByTestId("playing-17");
    expect(within(playing).getByText("Pay your RM12.50 share at the venue")).toBeTruthy();
    expect(within(playing).queryByRole("button", { name: /Pay my/ })).toBeNull();
  });

  it("shows payment pending, a deadline and a payment action for an unpaid held place", async () => {
    mine.playing = [game({ id: 17, payOnline: true, mine: { playerId: 9, status: "accepted", paid: false, expiresAt: null, paymentDeadline: new Date(Date.now() + 25 * 60_000).toISOString() } })];
    render(<GamesPage manageOnly />);
    await settle();
    const playing = screen.getByTestId("playing-17");
    expect(playing.textContent).toContain("Payment pending");
    expect(playing.textContent).toContain("Payment due by");
    expect(playing.textContent).toMatch(/min remaining/);
    expect(within(playing).getByRole("button", { name: /Pay my/ })).toBeTruthy();
  });

  it("hides the payment action after the deadline but does not assert that the place has been released", async () => {
    mine.playing = [game({ id: 17, payOnline: true, mine: { playerId: 9, status: "accepted", paid: false, expiresAt: null, paymentDeadline: new Date(Date.now() - 60_000).toISOString() } })];
    render(<GamesPage manageOnly />);
    await settle();
    const playing = screen.getByTestId("playing-17");
    expect(playing.textContent).toContain("Payment deadline passed; the place may be released.");
    expect(within(playing).queryByRole("button", { name: /Pay my/ })).toBeNull();
    expect(posts()).toEqual([]);
  });

  it("does not display an obsolete deadline on a paid court or a paid share", async () => {
    const deadline = new Date(Date.now() - 60_000).toISOString();
    mine.playing = [
      game({ id: 17, courtPaid: true, payOnline: true, mine: { playerId: 9, status: "accepted", paid: false, expiresAt: null, paymentDeadline: deadline } }),
      game({ id: 18, payOnline: true, mine: { playerId: 10, status: "accepted", paid: true, expiresAt: null, paymentDeadline: deadline } }),
    ];
    render(<GamesPage manageOnly />);
    await settle();
    expect(screen.getByTestId("playing-17").textContent).toContain("Court paid: no share to pay");
    expect(screen.getByTestId("playing-18").textContent).toContain("Share paid");
    expect(screen.queryByTestId("share-payment-deadline")).toBeNull();
  });

  it("says shares are closed on a game whose court is paid in full, and offers no payment, nor the host to pay (B113)", async () => {
    mine.playing = [game({ id: 17, courtPaid: true, payOnline: true, mine: { playerId: 9, status: "accepted", paid: false, expiresAt: null } })];
    mine.hosting = [game({ id: 15, yours: true, courtPaid: true, joined: 2, players: [] })];
    render(<GamesPage manageOnly />);
    await settle();
    const playing = screen.getByTestId("playing-17");
    expect(within(playing).getByTestId("court-paid-17").textContent).toBe("Court paid: no share to pay");
    expect(within(playing).queryByRole("button", { name: /Pay my/ })).toBeNull();
    expect(playing.textContent).not.toMatch(/pay the host|with the host/i);
    expect(screen.getByTestId("glance-15").textContent).toBe("3 in, host included · court paid, no shares to pay");
  });

  it("opens one of the player's upcoming bookings, suggesting a share that splits the court evenly", async () => {
    routes["/api/my/bookings"] = {
      body: {
        bookings: [
          { code: "MS-OPEN1", date: day, startHour: 19, endHour: 21, status: "confirmed", totalPrice: 50, classId: null, courtName: "Court 1", venueName: "Arena PJ", venueTimeZone: "Asia/Kuala_Lumpur", sport: "badminton" },
          { code: "MS-GONE", date: day, startHour: 9, endHour: 10, status: "cancelled", totalPrice: 20, classId: null, courtName: "Court 1", venueName: "Arena PJ", sport: "badminton" },
          { code: "MS-CLASS", date: day, startHour: 9, endHour: 10, status: "confirmed", totalPrice: 20, classId: 4, courtName: "Hall", venueName: "Arena PJ", sport: "badminton" },
          { code: "MS-PAST", date: addDays(todayISO(), -2), startHour: 9, endHour: 10, status: "confirmed", totalPrice: 20, classId: null, courtName: "Court 1", venueName: "Arena PJ", sport: "badminton" },
        ],
      },
    };
    routes["/api/games/hostable"] = { body: { codes: ["MS-OPEN1"] } };
    routes["POST /api/games"] = { body: { ok: true } };
    render(<GamesPage hostOnly />);
    await settle();
    const booking = screen.getByLabelText("Booking") as HTMLSelectElement;
    expect([...booking.options].map((o) => o.value)).toEqual(["MS-OPEN1"]);
    fireEvent.change(screen.getByLabelText("Players wanted"), { target: { value: "3" } });
    // RM50 among four players, to the 50 sen: RM12.50 each.
    expect((screen.getByLabelText("Each player pays (RM)") as HTMLInputElement).placeholder).toBe("12.5");
    fireEvent.click(screen.getByLabelText("Adults only (18+, as players say)"));
    fireEvent.change(screen.getByLabelText("Who can find it"), { target: { value: "private" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Find players" }));
    });
    expect(posts("/api/games")[0].body).toEqual({
      bookingCode: "MS-OPEN1",
      spots: 3,
      level: null,
      share: 12.5,
      autoAccept: false,
      note: "",
      who: "anyone",
      visibility: "private",
      waitlist: true,
      intensity: "any",
      adultsOnly: true,
    });
    expect(screen.getByText("Your private game is open. Invite the people you want to play with.")).toBeTruthy();
  });

  it("names the note for players by a label that stays while it is typed, and sends it", async () => {
    routes["/api/my/bookings"] = {
      body: { bookings: [{ code: "MS-OPEN1", date: day, startHour: 19, endHour: 21, status: "confirmed", totalPrice: 50, classId: null, courtName: "Court 1", venueName: "Arena PJ", venueTimeZone: "Asia/Kuala_Lumpur", sport: "badminton" }] },
    };
    routes["/api/games/hostable"] = { body: { codes: ["MS-OPEN1"] } };
    routes["POST /api/games"] = { body: { ok: true } };
    render(<GamesPage hostOnly />);
    await settle();
    const note = within(screen.getByTestId("host-more-options")).getByLabelText("Note for players (optional)") as HTMLInputElement;
    expect(note.placeholder).toBe("");
    fireEvent.change(note, { target: { value: "Bring a spare racket" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Find players" }));
    });
    expect(posts("/api/games")[0].body).toMatchObject({ bookingCode: "MS-OPEN1", note: "Bring a spare racket" });
  });

  it("looks for as many as a team sport's game takes, and says what the level wanted means for it", async () => {
    routes["/api/my/bookings"] = {
      body: {
        bookings: [
          { code: "MS-PITCH", date: day, startHour: 19, endHour: 21, status: "confirmed", totalPrice: 220, classId: null, courtName: "Pitch 1", venueName: "Arena PJ", venueTimeZone: "Asia/Kuala_Lumpur", sport: "football", mostSpots: 21 },
        ],
      },
    };
    routes["/api/games/hostable"] = { body: { codes: ["MS-PITCH"] } };
    render(<GamesPage hostOnly />);
    await settle();
    expect((screen.getByLabelText("Players wanted") as HTMLInputElement).max).toBe("21");
    fireEvent.change(screen.getByLabelText("Level"), { target: { value: "advanced" } });
    await settle();
    const hints = screen.getAllByTestId("level-hint").map((h) => h.textContent);
    expect(hints).toContain("Plays regularly, with good fitness and teamwork");
  });

  it("says so, never refuses, when the game's level is far from the player's own; Join anyway joins (docs/features/matchmaking.md#hosting-and-joining)", async () => {
    routes["/api/my/levels"] = { body: { levels: { badminton: "beginner" } } };
    games = [game({ id: 13, autoAccept: true, level: "advanced" }), game({ id: 18, autoAccept: true, level: "intermediate", venueName: "Near Level" })];
    routes["POST /api/games/13"] = { body: { ok: true } };
    routes["POST /api/games/18"] = { body: { ok: true } };
    render(<GamesPage />);
    await settle();
    // One step apart: joined at once, nothing said.
    await act(async () => fireEvent.click(within(screen.getByTestId("game-18")).getByRole("button", { name: "Join" })));
    expect(posts("/api/games/18")).toHaveLength(1);
    expect(screen.queryByTestId("level-gap-18")).toBeNull();
    // Two steps apart: a notice first, then the player's own choice.
    await act(async () => fireEvent.click(within(screen.getByTestId("game-13")).getByRole("button", { name: "Join" })));
    expect(posts("/api/games/13")).toHaveLength(0);
    const notice = screen.getByTestId("level-gap-13");
    expect(notice.textContent).toContain("This game is for Advanced players; you said Beginner.");
    fireEvent.click(within(notice).getByRole("button", { name: "Not now" }));
    expect(screen.queryByTestId("level-gap-13")).toBeNull();
    await act(async () => fireEvent.click(within(screen.getByTestId("game-13")).getByRole("button", { name: "Join" })));
    await act(async () => fireEvent.click(within(screen.getByTestId("level-gap-13")).getByRole("button", { name: "Join anyway" })));
    expect(posts("/api/games/13")[0].body).toMatchObject({ action: "join" });
  });

  it("with no booking that can take a game, says why for each and leads to booking a court to host, the sport carried (PLY-03)", async () => {
    routes["/api/my/bookings"] = {
      body: {
        bookings: [
          { code: "MS-SPLIT", date: day, startHour: 19, endHour: 21, status: "confirmed", totalPrice: 50, classId: null, courtName: "Court 1", venueName: "Arena PJ", venueId: 3, venueTimeZone: "Asia/Kuala_Lumpur", sport: "badminton" },
        ],
      },
    };
    routes["/api/games/hostable"] = { body: { codes: [], notHostable: [{ code: "MS-SPLIT", error: "This booking is split with friends, so a game cannot be opened on it." }] } };
    render(<GamesPage hostOnly />);
    await settle();
    const why = screen.getByTestId("not-hostable");
    expect(why.textContent).toContain("Arena PJ, Court 1");
    expect(why.textContent).toContain("This booking is split with friends, so a game cannot be opened on it.");
    expect(why.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    const book = screen.getByTestId("book-to-host");
    expect(book.textContent).toBe("Book a Badminton court to host");
    expect(book.getAttribute("href")).toBe("/venue/3?sport=badminton&host=1");
    expect(book.className).toContain("min-h-11");
  });

  it("with no bookings at all, leads to the search for a court, carrying the wish to host through it (B127)", async () => {
    routes["/api/games/hostable"] = { body: { codes: [], notHostable: [] } };
    render(<GamesPage hostOnly />);
    await settle();
    expect(screen.queryByTestId("not-hostable")).toBeNull();
    expect(screen.getByTestId("book-to-host").getAttribute("href")).toBe("/search?host=1");
  });

  it("keeps Block and Report out of the way under More, and answers a host's new time with big buttons and a deadline (PLY-08)", async () => {
    const expiresAt = new Date(Date.now() + 6 * 3600_000).toISOString();
    mine.playing = [
      game({
        id: 19,
        mine: { playerId: 9, status: "accepted", paid: false, expiresAt: null, toConfirm: true },
        move: { id: 3, kind: "proposal", status: "pending", from: { date: day, startMin: 1200, endMin: 1320, courtName: "Court 2" }, to: { date: day, startMin: 1260, endMin: 1380, courtName: "Court 2" }, reason: null, expiresAt, waitingFor: 1 },
      }),
    ];
    render(<GamesPage manageOnly />);
    await settle();
    const card = screen.getByTestId("playing-19");
    const more = within(card).getByTestId("safety-more");
    expect(more.tagName).toBe("DETAILS");
    expect(more.hasAttribute("open")).toBe(false);
    expect(within(more).getByText("More")).toBeTruthy();
    expect(within(more).getByRole("button", { name: "Block" })).toBeTruthy();
    const asked = within(card).getByTestId("move-asked-19");
    expect(asked.textContent).toMatch(/Answer by /);
    expect(asked.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    for (const b of within(asked).getAllByRole("button")) expect(b.className).toContain("min-h-11");
  });

  it("leaving from a host's new-time notice reviews a paid share first, as the ordinary Leave does", async () => {
    mine.playing = [
      game({
        id: 19, share: 5, payOnline: true,
        mine: { playerId: 9, status: "accepted", paid: true, expiresAt: null, toConfirm: true },
        move: { id: 3, kind: "proposal", status: "pending", from: { date: day, startMin: 1200, endMin: 1320, courtName: "Court 2" }, to: { date: day, startMin: 1260, endMin: 1380, courtName: "Court 2" }, reason: null, expiresAt: null, waitingFor: 1 },
      }),
    ];
    routes["POST /api/games/19"] = (init?: RequestInit) =>
      JSON.parse(String(init?.body)).action === "leavePreview"
        ? { body: { quote: { refundAmount: 5, pendingPayment: false, version: "v-19" } } }
        : { body: { game: null } };
    render(<GamesPage manageOnly />);
    await settle();
    const asked = within(screen.getByTestId("playing-19")).getByTestId("move-asked-19");
    await act(async () => {
      fireEvent.click(within(asked).getByRole("button", { name: "Leave the game" }));
    });
    // Nothing is released before the player has seen what the venue owes back.
    expect(posts("/api/games/19").map((c) => c.body)).toEqual([{ action: "leavePreview" }]);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("5.00");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Confirm leaving" }));
    });
    expect(posts("/api/games/19").map((c) => c.body)).toEqual([{ action: "leavePreview" }, { action: "leave", leaveVersion: "v-19" }]);
  });
});

function group(over: Partial<Group> = {}): Group {
  return {
    id: 7,
    name: "Tuesday Smashers",
    sport: "badminton",
    area: "Subang",
    description: "Doubles every Tuesday night",
    privacy: "public",
    capacity: 12,
    members: 4,
    organiserId: 5,
    organiserName: "Aina",
    status: "active",
    ...over,
  } as Group;
}

describe("the groups list", () => {
  it("lists groups with their members, and offers starting one only when signed in", async () => {
    routes["/api/groups"] = { body: { groups: [group(), group({ id: 8, name: "Secret Club", privacy: "private", mine: { memberId: 3, role: "organiser", status: "member" } })], signedIn: false } };
    render(<GroupsPage />);
    await settle();
    expect(screen.getByRole("link", { name: /Tuesday Smashers/ }).getAttribute("href")).toBe("/games/groups/7");
    const rows = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(rows[0]).toContain("Badminton · Subang · 4 members");
    expect(rows[0]).not.toContain("Private");
    expect(rows[1]).toContain("Badminton · Subang · 4 members · Private · Organiser");
    expect(screen.queryByRole("button", { name: "Start a group" })).toBeNull();
  });

  it("starts a group, private when asked, with the activity chosen; a refusal is shown", async () => {
    routes["GET /api/groups"] = { body: { groups: [], signedIn: true } };
    routes["POST /api/groups"] = { status: 400, body: { error: "A group holds 2 to 60 people." } };
    render(<GroupsPage />);
    await settle();
    expect(screen.getByText("No groups yet.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Pickle Pals" } });
    fireEvent.change(within(screen.getByTestId("group-create")).getByLabelText("Sport"), { target: { value: "badminton" } });
    fireEvent.change(screen.getByLabelText("Up to how many people"), { target: { value: "8" } });
    fireEvent.click(screen.getByLabelText("Invite only (not listed)"));
    await act(async () => {
      fireEvent.submit(screen.getByRole("button", { name: "Start a group" }).closest("form")!);
    });
    expect(posts("/api/groups")[0].body).toEqual({ name: "Pickle Pals", sport: "badminton", area: "", description: "", capacity: 8, privacy: "private" });
    expect(screen.getByText("A group holds 2 to 60 people.")).toBeTruthy();
  });
});

describe("one group", () => {
  const open = async (g: Group | null, signedIn = true) => {
    routes["GET /api/groups/7"] = g ? { body: { group: g, signedIn } } : { status: 404, body: {} };
    render(<GroupPage params={resolved({ id: "7" })} />);
    await settle();
    await settle();
  };

  it("lets anybody share a public group on WhatsApp, for others to ask to join; never a private or closed one", async () => {
    await open(group(), false);
    const text = new URL(screen.getByTestId("group-share").getAttribute("href")!).searchParams.get("text")!;
    expect(text).toBe(`Tuesday Smashers: Badminton, Subang. Ask to join: ${window.location.origin}/games/groups/7`);
    cleanup();
    await open(group({ privacy: "private", mine: { memberId: 30, role: "member", status: "member" } }));
    expect(screen.queryByTestId("group-share")).toBeNull();
    cleanup();
    await open(group({ status: "closed" }));
    expect(screen.queryByTestId("group-share")).toBeNull();
  });

  it("asks a visitor to sign in, coming back to the group", async () => {
    await open(group(), false);
    expect(screen.getByText(/Organiser: Aina/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Sign in to join" }).getAttribute("href")).toBe("/login?next=/games/groups/7");
  });

  it("lets a player ask to join, and then shows they are waiting for the organiser", async () => {
    let asked = false;
    routes["GET /api/groups/7"] = () => ({ body: { group: group(asked ? { mine: { memberId: 30, role: "member", status: "requested" } } : {}), signedIn: true } });
    routes["POST /api/groups/7"] = () => {
      asked = true;
      return { body: { ok: true } };
    };
    render(<GroupPage params={resolved({ id: "7" })} />);
    await settle();
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Ask to join" }));
    });
    expect(posts("/api/groups/7")[0].body).toEqual({ action: "join" });
    expect(screen.getByText("Asked: waiting for the organiser")).toBeTruthy();
  });

  it("lets somebody invited say yes or no", async () => {
    routes["POST /api/groups/7"] = { body: { ok: true } };
    await open(group({ mine: { memberId: 30, role: "member", status: "invited" } }));
    expect(screen.getByText(/You are invited/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "No thanks" }));
    });
    expect(posts("/api/groups/7")[0].body).toEqual({ action: "leave" });
  });

  it("shows the organiser who asks and who is in, to accept, decline or remove; invites by email; closes the group", async () => {
    routes["POST /api/groups/7/members/31"] = { body: { ok: true } };
    routes["POST /api/groups/7/members/32"] = { body: { ok: true } };
    routes["POST /api/groups/7"] = { body: { ok: true } };
    await open(
      group({
        mine: { memberId: 30, role: "organiser", status: "member" },
        roster: [
          { memberId: 30, userId: 5, name: "Aina", role: "organiser", status: "member" },
          { memberId: 31, userId: 6, name: "Bala", role: "member", status: "requested" },
          { memberId: 32, userId: 7, name: "Chen", role: "member", status: "member" },
        ],
        emailInvites: [{ id: 9, expiresAt: "2026-12-01 10:00:00" }],
      })
    );
    const roster = screen.getByTestId("roster");
    expect(within(roster).getByTestId("email-invite").textContent).toBe("Invited by email, not yet acceptedWithdraw invitation");
    const row = (name: string) => within(roster).getByText(new RegExp(`^${name} ·`)).closest("li")!;
    expect(within(row("Aina")).queryAllByRole("button")).toHaveLength(0);
    expect(within(row("Bala")).getByText(/Wants to join/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(within(row("Bala")).getByRole("button", { name: "Accept" }));
    });
    await act(async () => {
      fireEvent.click(within(row("Chen")).getByRole("button", { name: "Remove" }));
    });
    expect(posts("/api/groups/7/members/31")[0].body).toEqual({ action: "accept" });
    expect(posts("/api/groups/7/members/32")[0].body).toEqual({ action: "remove" });
    // Somebody else's address: not filled in with the organiser's own.
    expect(screen.getByLabelText("Invite by email").getAttribute("autocomplete")).toBe("off");
    fireEvent.change(screen.getByPlaceholderText("Invite by email"), { target: { value: "dina@example.my" } });
    await act(async () => {
      fireEvent.submit(screen.getByPlaceholderText("Invite by email").closest("form")!);
    });
    expect(posts("/api/groups/7")[0].body).toEqual({ action: "invite", email: "dina@example.my" });
    // One answer for every address: whether they could be invited is not given away.
    expect(screen.getByText("Invitation sent, if they can be invited.")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Close the group" }));
    });
    expect(posts("/api/groups/7")[1].body).toEqual({ action: "close" });
  });

  it("a member who is not the organiser sees no one's requests and can only leave", async () => {
    await open(
      group({
        mine: { memberId: 32, role: "member", status: "member" },
        roster: [
          { memberId: 30, userId: 5, name: "Aina", role: "organiser", status: "member" },
          { memberId: 32, userId: 7, name: "Chen", role: "member", status: "member" },
        ],
      })
    );
    expect(screen.getByRole("button", { name: "Leave" })).toBeTruthy();
    for (const name of ["Accept", "Remove", "Close the group"]) expect(screen.queryByRole("button", { name })).toBeNull();
    expect(screen.queryByPlaceholderText("Invite by email")).toBeNull();
  });

  it("says nothing more of a group that is not there or not to be seen", async () => {
    await open(null);
    expect(screen.getByText("No groups yet.")).toBeTruthy();
  });
});

describe("the playing preferences", () => {
  const PROFILE: PlayerProfile = {
    area: "Subang",
    near: null,
    maxKm: 10,
    days: [2],
    times: ["evening"],
    intensity: "casual",
    maxShare: 15,
    adult: true,
    discoverable: true,
    invitable: true,
    notifyMatches: "digest",
  } as unknown as PlayerProfile;

  beforeEach(() => {
    routes["GET /api/my/profile"] = { body: { profile: PROFILE } };
    routes["GET /api/players/blocks"] = { body: { blocks: [{ userId: 44, name: "Rude Player" }] } };
  });

  it("sends a signed-out visitor to sign in, coming back here", async () => {
    routes["GET /api/my/profile"] = { status: 401, body: {} };
    render(<PreferencesPage />);
    await settle();
    expect(screen.getByRole("link", { name: "Sign in to join" }).getAttribute("href")).toBe("/login?next=/games/preferences");
  });

  it("saves the days, times and limits chosen", async () => {
    routes["PUT /api/my/profile"] = (init) => ({ body: { profile: JSON.parse(String(init!.body)) } });
    render(<PreferencesPage />);
    await settle();
    expect((screen.getByLabelText("Area") as HTMLInputElement).value).toBe("Subang");
    fireEvent.click(screen.getByRole("button", { name: "Morning" }));
    fireEvent.click(screen.getByRole("button", { name: "Evening" }));
    expect(screen.getByRole("button", { name: "Morning" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(screen.getByLabelText("Most you would pay as a share"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Email me suggested games"), { target: { value: "none" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    const sent = posts("/api/my/profile")[0].body as PlayerProfile;
    expect(sent).toMatchObject({ times: ["morning"], maxShare: null, notifyMatches: "none", days: [2], adult: true });
    expect(screen.getByText("Saved.")).toBeTruthy();
  });

  it("offers being found and invited to declared adults only: saying under 18, or not saying, turns both off", async () => {
    routes["PUT /api/my/profile"] = (init) => ({ body: { profile: JSON.parse(String(init!.body)) } });
    render(<PreferencesPage />);
    await settle();
    const found = () => screen.getByLabelText(/Let hosts find me/) as HTMLInputElement;
    const invited = () => screen.getByLabelText("Let any host invite me") as HTMLInputElement;
    expect([found().checked, found().disabled, invited().checked]).toEqual([true, false, true]);
    fireEvent.click(screen.getByLabelText("Under 18"));
    expect([found().checked, found().disabled, invited().checked, invited().disabled]).toEqual([false, true, false, true]);
    expect(screen.getByText(/Your word, not checked\. Players under 18 are never suggested/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    expect(posts("/api/my/profile")[0].body).toMatchObject({ adult: false, discoverable: false, invitable: false });
    fireEvent.click(screen.getByLabelText("Prefer not to say"));
    expect([found().disabled, invited().disabled]).toEqual([true, true]);
  });

  it("says why the server refused, and lists who is blocked, to unblock", async () => {
    routes["PUT /api/my/profile"] = { status: 400, body: { error: "That is not an amount." } };
    routes["DELETE /api/players/blocks"] = { body: { blocks: [] } };
    render(<PreferencesPage />);
    await settle();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
    });
    expect(screen.getByText("That is not an amount.")).toBeTruthy();
    expect(screen.getByText(/Rude Player/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Unblock" }));
    });
    expect(posts("/api/players/blocks")[0]).toMatchObject({ method: "DELETE", body: { userId: 44 } });
    expect(screen.getByText("Nobody.")).toBeTruthy();
  });
});
