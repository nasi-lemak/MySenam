// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

const state = vi.hoisted(() => ({
  jar: {} as Record<string, string>,
  offered: ["badminton", "pickleball", "tennis", "futsal", "squash"] as string[],
  history: [] as { kind?: string; sport: string; times: number; latest: string }[],
  games: [] as unknown[],
  gamesAsked: [] as unknown[],
  tournaments: [] as unknown[],
  tournamentSports: [] as string[],
  tournamentsAsked: [] as unknown[],
  leagues: [] as unknown[],
  leagueSports: [] as string[],
  teamLeagues: [] as unknown[],
  teamLeagueSports: [] as string[],
  ladders: [] as unknown[],
  ladderSports: [] as string[],
  dashboard: { items: [] as unknown[], more: false, waiting: [] as unknown[], competitions: [] as unknown[], hasMatches: false },
  dashboardAsked: [] as number[],
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (state.jar[name] === undefined ? undefined : { name, value: state.jar[name] }) }),
  headers: async () => new Headers(),
}));
vi.mock("../../src/lib/locale", async () => {
  const { translator } = await import("../../src/lib/i18n");
  return { serverT: async () => translator("en"), currentSiteName: async () => "MySenam" };
});
vi.mock("../../src/lib/storefront", () => ({ currentStorefront: async () => null, shows: () => true }));
vi.mock("../../src/lib/seo", () => ({ siteOrigin: async () => "https://book.example.my" }));
vi.mock("../../src/lib/auth", () => ({ SESSION_COOKIE: "ms_session", getUserByToken: async (token: string) => (token === "good" ? { id: 5, name: "Aina" } : null) }));
vi.mock("../../src/lib/store", () => ({ sportsOfferedAt: async () => state.offered }));
// The person's recent play (lib/sport-preference.ts `recentPlaySports`) is its one query: answered here.
vi.mock("../../src/lib/db", () => ({ getDb: () => ({ prepare: () => ({ all: async () => state.history, get: async () => undefined }), close: async () => {} }) }));
// The games read in the database (B121): counted by sport, and read for the sport shown (or each sport's soonest).
vi.mock("../../src/lib/games", () => ({
  findGames: async (f: { sport?: string }) => (state.gamesAsked.push(f), (state.games as { sport: string }[]).filter((g) => !f.sport || g.sport === f.sport)),
  openGameCounts: async () => ({
    sports: Object.fromEntries([...new Set((state.games as { sport: string }[]).map((g) => g.sport))].map((s) => [s, (state.games as { sport: string }[]).filter((g) => g.sport === s).length])),
    days: {},
  }),
}));
vi.mock("../../src/lib/tournaments", () => ({
  publicTournaments: async (f: unknown) => (state.tournamentsAsked.push(f), state.tournaments),
  publicTournamentSports: async () => state.tournamentSports,
}));
vi.mock("../../src/lib/leagues", () => ({ publicLeagues: async () => state.leagues, publicLeagueSports: async () => state.leagueSports }));
vi.mock("../../src/lib/team-leagues", () => ({ publicTeamLeagues: async () => state.teamLeagues, publicTeamLeagueSports: async () => state.teamLeagueSports }));
vi.mock("../../src/lib/ladders", () => ({ publicLadders: async () => state.ladders, publicLadderSports: async () => state.ladderSports }));
vi.mock("../../src/lib/play-dashboard", () => ({ playDashboard: async (id: number) => (state.dashboardAsked.push(id), state.dashboard) }));
vi.mock("../../src/components/Opponents", () => ({
  OpponentFinder: ({ sharedId }: { sharedId: number | null }) => <section data-testid="opponent-finder" data-shared={sharedId ?? ""} />,
}));

import PlayPage, { generateMetadata } from "../../src/app/play/page";
import GamesServerPage from "../../src/app/games/page";
import { LanguageProvider } from "../../src/components/Language";
import { gamesPreview, orderSports, playHref, readPlayMode } from "../../src/components/play/play-hub";
import type { OpenGame } from "../../src/lib/games";
import { shortDate } from "../../src/lib/region";
import { addDays, todayISO } from "../../src/lib/time";
import { DEFAULT_RULES } from "../../src/lib/tournament-rules";

/**
 * The Play hub (docs/features/matchmaking.md#play-the-hub): a short welcome with Find a game and Host a game; the four
 * activities and their sports as addresses; the sport it opens on decided on the server (the address, then the
 * person's own recent play, then the sport last chosen by hand, then all); Your play only for somebody signed in with
 * something in it; a few real listings with their full list a link away, or an empty state that says which empty; the
 * invitation code; the community; never a count. And /games opening on the same default.
 */

const today = todayISO();

function game(id: number, sport: string, date: string): OpenGame {
  return {
    id,
    bookingId: 70 + id,
    bookingCode: `MS-${id}`,
    hostId: 9,
    hostName: "Aina",
    hostLevel: "intermediate",
    venueId: 1,
    venueName: "Arena PJ",
    area: "Petaling Jaya",
    timeZone: "Asia/Kuala_Lumpur",
    courtName: "Court 2",
    sport,
    date,
    startHour: 20,
    endHour: 22,
    level: null,
    who: "anyone",
    spots: 3,
    joined: 1,
    held: 0,
    waiting: 0,
    visibility: "public",
    waitlist: false,
    intensity: "casual",
    adultsOnly: false,
    seriesId: null,
    share: 12.5,
    autoAccept: true,
    note: null,
    status: "open",
    payOnline: true,
  } as OpenGame;
}

const tournament = (id: number, sport = "badminton") => ({
  id,
  name: `Open ${id}`,
  sport,
  venueName: "Arena Damansara",
  area: "Damansara",
  format: "knockout",
  teamSize: 1,
  entryKind: "player",
  category: "open",
  level: null,
  entryFee: 25,
  maxEntries: 16,
  entered: 4,
  waitlisted: 0,
  startsOn: addDays(today, 20),
  endsOn: addDays(today, 21),
  startMin: 540,
  endMin: 1260,
  entriesCloseOn: addDays(today, 15),
  ageRange: null,
  membersOnly: false,
  status: "open",
  rules: DEFAULT_RULES,
});

const league = {
  id: 3,
  name: "Monday Box League",
  sport: "badminton",
  venueName: "Arena Damansara",
  area: "Damansara",
  teamSize: 1,
  who: "anyone",
  level: null,
  boxSize: 4,
  moves: 1,
  seasonDays: 28,
  fee: 30,
  status: "running",
  players: 0,
  current: { id: 1, number: 2, startsOn: today, endsOn: addDays(today, 27), status: "running" },
};

beforeEach(() => {
  state.jar = {};
  state.history = [];
  state.games = [];
  state.gamesAsked = [];
  state.tournaments = [];
  state.tournamentSports = [];
  state.tournamentsAsked = [];
  state.leagues = [];
  state.leagueSports = [];
  state.teamLeagues = [];
  state.teamLeagueSports = [];
  state.ladders = [];
  state.ladderSports = [];
  state.dashboard = { items: [], more: false, waiting: [], competitions: [], hasMatches: false };
  state.dashboardAsked = [];
  document.cookie = "ms_play_sport=; path=/; max-age=0";
});
afterEach(() => cleanup());

async function open(params: Record<string, string> = {}) {
  render(<LanguageProvider locale="en">{await PlayPage({ searchParams: Promise.resolve(params) })}</LanguageProvider>);
}

const chips = () => within(screen.getByTestId("play-sport-chips")).getAllByRole("link");
const chipOn = () => chips().filter((a) => a.getAttribute("aria-current") === "true").map((a) => a.textContent?.trim());
const modeLinks = () => within(screen.getByTestId("play-modes")).getAllByRole("link");

describe("the Play hub's addresses", () => {
  it("reads the activity from the address, games when it names none or something else", () => {
    expect(readPlayMode("ladders")).toBe("ladders");
    expect(readPlayMode(undefined)).toBe("games");
    expect(readPlayMode("bowling")).toBe("games");
    expect(readPlayMode(["leagues"])).toBe("games");
    expect(playHref("tournaments")).toBe("/play?mode=tournaments");
    expect(playHref("games", "pickleball")).toBe("/play?mode=games&sport=pickleball");
    expect(playHref("leagues", null)).toBe("/play?mode=leagues&sport=all");
    expect(orderSports(["tennis", "zorb", "badminton", "tennis"], ["badminton", "pickleball", "tennis"])).toEqual(["badminton", "tennis", "zorb"]);
  });

  it("shows today's games, then the rest of the week's, at most six; and only with none this week, the soonest after", () => {
    const list = [game(1, "badminton", today), game(2, "pickleball", today), ...[1, 2, 3, 4, 5].map((d) => game(10 + d, "badminton", addDays(today, d))), game(30, "badminton", addDays(today, 9))];
    const all = gamesPreview(list, null, today);
    expect(all.today.map((g) => g.id)).toEqual([1, 2]);
    expect(all.week.map((g) => g.id)).toEqual([11, 12, 13, 14]);
    expect(all.later).toEqual([]);
    expect(gamesPreview(list, "pickleball", today)).toEqual({ today: [list[1]], week: [], later: [] });
    const later = gamesPreview([game(40, "tennis", addDays(today, 8)), game(41, "tennis", addDays(today, 12))], "tennis", today);
    expect(later.later.map((g) => g.id)).toEqual([40, 41]);
  });

  it("is one page to a search engine, whatever view", async () => {
    const meta = await generateMetadata();
    expect(meta.title).toBe("Play with others");
    expect(meta.description).toBeTruthy();
    expect(meta.alternates?.canonical).toBe("https://book.example.my/play");
  });
});

describe("the Play hub, signed out", () => {
  it("welcomes with Find a game first and Host a game through signing in, then games of every sport, and no count", async () => {
    state.games = [game(1, "pickleball", today), game(2, "badminton", addDays(today, 2)), game(3, "badminton", addDays(today, 3))];
    await open();
    const hero = screen.getByTestId("play-hero");
    expect(within(hero).getByRole("heading", { level: 1 }).textContent).toBe("Good games. Great company.");
    expect(hero.textContent).toContain("You don't need a group to play.");
    const [find, host] = within(hero).getAllByRole("link");
    expect(find.textContent).toBe("Find a game");
    expect(find.getAttribute("href")).toBe("#play-discover");
    expect(host.textContent).toContain("Host a game");
    expect(host.getAttribute("href")).toBe(`/login?next=${encodeURIComponent("/games/host")}`);

    // The activities: links, games current, no sport carried while none was chosen in the address.
    expect(modeLinks().map((a) => [a.textContent, a.getAttribute("href"), a.getAttribute("aria-current")])).toEqual([
      ["Games", "/play?mode=games", "page"],
      ["Tournaments", "/play?mode=tournaments", null],
      ["Leagues", "/play?mode=leagues", null],
      ["Ladders", "/play?mode=ladders", null],
    ]);
    // Sports with games, in the order sports are offered, and All sports, shown.
    expect(chips().map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["All sports", "/play?mode=games&sport=all"],
      ["Badminton", "/play?mode=games&sport=badminton"],
      ["Pickleball", "/play?mode=games&sport=pickleball"],
    ]);
    expect(chipOn()).toEqual(["All sports"]);

    expect(within(screen.getByTestId("play-games-today")).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/games?game=1"]);
    expect(within(screen.getByTestId("play-games-week")).getAllByRole("link")).toHaveLength(2);
    expect(screen.getByRole("link", { name: /See all games/ }).getAttribute("href")).toBe("/games");
    // The sports counted in the database, then each sport's soonest few, bounded (B121).
    expect(state.gamesAsked).toEqual([{ venueIds: undefined, limit: 7, perSport: 3, forUser: undefined }]);

    // Nobody signed in: no Your play, and nothing asked for it.
    expect(screen.queryByTestId("your-play")).toBeNull();
    expect(state.dashboardAsked).toEqual([]);
    // The invitation code, the community (teams through signing in, groups open to all) and the opponent finder.
    expect(within(screen.getByTestId("play-invite-code")).getByLabelText("Have an invitation code?")).toBeTruthy();
    const community = screen.getByTestId("play-community");
    expect(within(community).getByRole("link", { name: /Find a group/ }).getAttribute("href")).toBe("/games/groups");
    expect(within(community).getByRole("link", { name: /Sign in to see your teams/ }).getAttribute("href")).toBe(`/login?next=${encodeURIComponent("/teams")}`);
    // The opponent finder itself follows the community, so no shortcut card repeats it.
    expect(within(community).queryByRole("link", { name: /opponent/i })).toBeNull();
    expect(within(community).getByRole("link", { name: /Doubles tournaments/ }).getAttribute("href")).toBe("/tournaments?format=doubles");
    expect(screen.getByTestId("opponent-finder")).toBeTruthy();
    // The money said once, and never a count.
    expect(document.body.textContent!.match(/books no court/g)).toHaveLength(1);
    expect(document.body.textContent).not.toMatch(/\b\d+ (open now|coming up|taking players)/);
  });

  it("opens a shared request for an opposing team first", async () => {
    await open({ opponent: "12" });
    const finder = screen.getByTestId("opponent-finder");
    expect(finder.getAttribute("data-shared")).toBe("12");
    expect(finder.compareDocumentPosition(screen.getByTestId("play-modes")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByTestId("opponent-finder")).toHaveLength(1);
  });
});

describe("personal plans on Play", () => {
  it("offers no private plan shortcuts to guests or on a shared opponent request", async () => {
    await open();
    expect(screen.queryByTestId("play-plans")).toBeNull();
    cleanup();
    state.jar = { ms_session: "good" };
    await open({ opponent: "12" });
    expect(screen.queryByTestId("play-plans")).toBeNull();
  });

  it("links signed-in players to their group plans and marketplace saved requests", async () => {
    state.jar = { ms_session: "good" };
    vi.stubEnv("MYSENAM_MARKETPLACE", "on");
    try {
      await open();
      const plans = within(screen.getByTestId("play-plans"));
      expect(plans.getByRole("link", { name: "My group plans" }).getAttribute("href")).toBe("/my-plans");
      expect(plans.getByRole("link", { name: "Saved play requests" }).getAttribute("href")).toBe("/make-it-happen#saved");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("keeps group plans but omits marketplace-only saved requests on a single-business install", async () => {
    state.jar = { ms_session: "good" };
    vi.stubEnv("MYSENAM_MARKETPLACE", "off");
    try {
      await open();
      const plans = within(screen.getByTestId("play-plans"));
      expect(plans.getByRole("link", { name: "My group plans" }).getAttribute("href")).toBe("/my-plans");
      expect(plans.queryByRole("link", { name: "Saved play requests" })).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("the sport the hub opens on", () => {
  beforeEach(() => {
    state.games = ["badminton", "pickleball", "tennis"].map((s, i) => game(i + 1, s, today));
  });

  it("is the address's first, carried to the other activities", async () => {
    state.jar = { ms_session: "good", ms_play_sport: "tennis" };
    state.history = [{ sport: "badminton", times: 4, latest: today }];
    await open({ sport: "pickleball" });
    expect(chipOn()).toEqual(["Pickleball"]);
    expect(modeLinks()[1].getAttribute("href")).toBe("/play?mode=tournaments&sport=pickleball");
    expect(screen.getByRole("link", { name: /See all Pickleball games/ }).getAttribute("href")).toBe("/games?sport=pickleball");
    expect(within(screen.getByTestId("play-games")).getAllByRole("link", { name: /Pickleball/ }).length).toBeGreaterThan(0);
    expect(screen.queryByTestId("game-places-1")).toBeNull();
  });

  it("then the person's own recent play, not carried to the other activities", async () => {
    state.jar = { ms_session: "good", ms_play_sport: "tennis" };
    state.history = [{ sport: "badminton", times: 4, latest: today }];
    await open();
    expect(chipOn()).toEqual(["Badminton"]);
    expect(modeLinks()[1].getAttribute("href")).toBe("/play?mode=tournaments");
  });

  it("then the person's own play of the activity shown: the tournaments their entries are in (B122)", async () => {
    state.jar = { ms_session: "good", ms_play_sport: "pickleball" };
    state.tournamentSports = ["badminton", "tennis"];
    state.history = [
      { kind: "games", sport: "badminton", times: 4, latest: today },
      { kind: "tournaments", sport: "tennis", times: 1, latest: today },
    ];
    await open({ mode: "tournaments" });
    expect(chipOn()).toEqual(["Tennis"]);
    cleanup();
    await open();
    expect(chipOn()).toEqual(["Badminton"]);
    cleanup();
    // Nothing on a ladder: their play of every activity together, as before.
    state.ladderSports = ["badminton", "tennis"];
    await open({ mode: "ladders" });
    expect(chipOn()).toEqual(["Badminton"]);
  });

  it("then the sport last chosen by hand", async () => {
    state.jar = { ms_play_sport: "tennis" };
    await open();
    expect(chipOn()).toEqual(["Tennis"]);
    // Played once only: not yet established, so the choice by hand stands.
    cleanup();
    state.jar = { ms_session: "good", ms_play_sport: "tennis" };
    state.history = [{ sport: "badminton", times: 1, latest: today }];
    await open();
    expect(chipOn()).toEqual(["Tennis"]);
  });

  it("then all sports; all chosen in the address or by hand stays all; a sport not offered is passed over", async () => {
    await open();
    expect(chipOn()).toEqual(["All sports"]);
    cleanup();
    state.jar = { ms_play_sport: "all" };
    await open();
    expect(chipOn()).toEqual(["All sports"]);
    cleanup();
    state.jar = { ms_session: "good" };
    state.history = [{ sport: "badminton", times: 4, latest: today }];
    await open({ sport: "all" });
    expect(chipOn()).toEqual(["All sports"]);
    expect(modeLinks()[3].getAttribute("href")).toBe("/play?mode=ladders&sport=all");
    cleanup();
    state.jar = { ms_play_sport: "pickleball" };
    await open({ sport: "curling" });
    expect(chipOn()).toEqual(["Pickleball"]);
  });

  it("is remembered when a chip is chosen by hand, with the one cookie writer", async () => {
    await open();
    const tennis = chips().find((a) => a.textContent === "Tennis")!;
    tennis.addEventListener("click", (e) => e.preventDefault());
    await act(async () => void fireEvent.click(tennis));
    expect(document.cookie).toContain("ms_play_sport=tennis");
  });
});

describe("Your play", () => {
  const item = (n: number, attention: boolean) => ({
    key: `k${n}`,
    kind: attention ? "game_invitation" : "next_game",
    label: attention ? "pdash.gameInvitation" : "pdash.nextGame",
    vars: { venue: `Arena ${n}` },
    link: `/games?game=${n}`,
    date: today,
    startMin: 1200,
    sport: "badminton",
    forName: null,
    attention,
  });

  it("is shown to somebody signed in with something waiting, what needs an answer first, the rest a link away", async () => {
    state.jar = { ms_session: "good" };
    state.dashboard = { items: [item(1, true), item(2, false), item(3, false), item(4, false), item(5, false)], more: false, waiting: [], competitions: [], hasMatches: true };
    await open();
    expect(state.dashboardAsked).toEqual([5]);
    const yours = screen.getByTestId("your-play");
    const links = within(yours).getAllByRole("link");
    expect(links[0].textContent).toContain("You're invited to a game at Arena 1");
    expect(links[0].textContent).toContain("Needs your answer");
    expect(links[0].getAttribute("href")).toBe("/games?game=1");
    expect(within(yours).queryByText(/Arena 5/)).toBeNull();
    const places = within(screen.getByTestId("your-play-places"));
    expect(places.getByText("More in:")).toBeTruthy();
    expect(places.getByRole("link", { name: "My matches" }).getAttribute("href")).toBe("/account#your-matches");
    // When, in words: the start "at" its time, never an ISO date.
    expect(links[0].textContent).toContain("Today at 8:00 PM");
    expect(yours.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    // Signed in, hosting goes straight to the form.
    expect(within(screen.getByTestId("play-hero")).getByRole("link", { name: /Host a game/ }).getAttribute("href")).toBe("/games/host");
  });

  it("is left out when nothing waits", async () => {
    state.jar = { ms_session: "good" };
    await open();
    expect(screen.queryByTestId("your-play")).toBeNull();
  });
});

describe("Your play: competitions, what waits on others, and the way to matches", () => {
  const playItem = (over: Record<string, unknown>) => ({
    vars: { venue: "Arena PJ" },
    link: "/games?game=7",
    date: addDays(today, 2),
    startMin: 1200,
    dueDate: null,
    dueMin: null,
    sport: "badminton",
    forName: null,
    attention: false,
    ...over,
  });

  it("lists each current place with where it stands, folds what waits on others, and links competitions when there are no matches", async () => {
    state.jar = { ms_session: "good" };
    state.dashboard = {
      items: [
        playItem({
          key: "game_move-7",
          kind: "game_move",
          label: "pdash.gameMove",
          attention: true,
          dueDate: addDays(today, 1),
          dueMin: 1140,
          newTime: { date: addDays(today, 2), startMin: 1260 },
        }),
      ],
      more: false,
      waiting: [
        playItem({ key: "game_asked-8", kind: "game_asked", label: "pdash.gameAsked", link: "/games?game=8" }),
        playItem({ key: "share_owed-7", kind: "share_owed", label: "pdash.shareOwedVenue", vars: { venue: "Arena PJ", amount: "6.25" } }),
      ],
      competitions: [
        { key: "tournament-1", kind: "tournament", id: 1, name: "Open 1", venueName: "Arena Damansara", sport: "badminton", forName: null, link: "/tournaments/1", place: { kind: "entered", closes: addDays(today, 14) } },
        { key: "league-4", kind: "league", id: 3, name: "Monday Box League", venueName: "Arena Damansara", sport: "badminton", forName: "Mia", link: "/leagues/3", place: { kind: "season_starts", season: 2, on: addDays(today, 7) } },
        { key: "ladder-9", kind: "ladder", id: 5, name: "Club Ladder", venueName: "Hall", sport: "squash", forName: null, link: "/ladders/5", place: { kind: "ranked", rank: 2, of: 2, canChallenge: 1, frozenUntil: null } },
      ],
      hasMatches: false,
    };
    await open();
    const yours = screen.getByTestId("your-play");
    // The host's new time, said with when it would be and by when to answer.
    const move = within(yours).getAllByRole("link")[0];
    expect(move.textContent).toContain(`New time for your game at Arena PJ: ${shortDate(addDays(today, 2), "en", true)} at 9:00 PM`);
    expect(move.textContent).toContain("Answer by Tomorrow at 7:00 PM");
    expect(move.getAttribute("href")).toBe("/games?game=7");

    const rows = within(screen.getByTestId("your-competitions")).getAllByTestId("your-competition");
    expect(rows.map((r) => r.textContent)).toEqual([
      `Open 1 · Arena DamansaraEntered · entries close ${shortDate(addDays(today, 14), "en", true)}`,
      `Monday Box League · Arena DamansaraSeason 2 starts ${shortDate(addDays(today, 7), "en", true)} · For Mia`,
      "Club Ladder · HallRanked 2 of 2 · you may challenge 1 player above you",
    ]);
    expect(within(rows[0]).getByRole("link").getAttribute("href")).toBe("/tournaments/1");

    // What they wait on others for: folded away, counted, each with its words.
    const waiting = screen.getByTestId("your-play-waiting") as HTMLDetailsElement;
    expect(waiting.open).toBe(false);
    expect(waiting.querySelector("summary")!.textContent).toBe("Waiting on others (2)");
    expect(waiting.textContent).toContain("You asked to join a game at Arena PJ");
    expect(waiting.textContent).toContain("Pay your RM6.25 share at the venue: Arena PJ");

    // No matches yet: My matches would lead to nothing, so their competitions are linked instead.
    const places = within(screen.getByTestId("your-play-places"));
    expect(places.queryByRole("link", { name: "My matches" })).toBeNull();
    expect(places.getByRole("link", { name: "My competitions" }).getAttribute("href")).toBe("#your-competitions");
    expect(yours.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("marks the viewer's own place on a competition's card, never a child's", async () => {
    state.jar = { ms_session: "good" };
    state.tournaments = [tournament(1), tournament(2), tournament(3)];
    state.tournamentSports = ["badminton"];
    state.dashboard = {
      items: [],
      more: false,
      waiting: [],
      competitions: [
        { key: "tournament-11", kind: "tournament", id: 1, name: "Open 1", venueName: "Arena", sport: "badminton", forName: null, link: "/tournaments/1", place: { kind: "entered", closes: addDays(today, 15) } },
        { key: "tournament-12", kind: "tournament", id: 2, name: "Open 2", venueName: "Arena", sport: "badminton", forName: "Mia", link: "/tournaments/2", place: { kind: "entered", closes: addDays(today, 15) } },
      ],
      hasMatches: true,
    };
    await open({ mode: "tournaments" });
    const cards = [...screen.getByTestId("play-tournament-cards").children] as HTMLElement[];
    expect(cards.map((c) => within(c).queryByTestId("my-place-chip")?.textContent ?? null)).toEqual(["You're entered", null, null]);
  });
});

describe("the hub's game cards and empty sport", () => {
  it("say where the viewer stands in a game rather than View game", async () => {
    state.jar = { ms_session: "good" };
    state.games = [
      { ...game(1, "badminton", today), yours: true, mine: null },
      { ...game(2, "badminton", today), yours: false, mine: { playerId: 1, status: "accepted", paid: false, expiresAt: null } },
      { ...game(3, "badminton", today), yours: false, mine: { playerId: 2, status: "requested", paid: false, expiresAt: null } },
      { ...game(4, "badminton", today), yours: false, mine: null },
    ];
    await open({ sport: "badminton" });
    expect([1, 2, 3, 4].map((id) => screen.getByTestId(`game-action-${id}`).textContent?.trim())).toEqual(["Your game", "You're in", "Asked", "Join →"]);
    // One count, the host included, as on every card.
    expect(screen.getByTestId("game-places-1").textContent).toContain("2 of 4 players, host included");
  });

  it("offers to be told when a game of the sport opens, only to somebody signed in", async () => {
    state.games = [game(1, "pickleball", today)];
    await open({ sport: "tennis" });
    expect(screen.queryByTestId("tell-me-when")).toBeNull();
    cleanup();
    state.jar = { ms_session: "good" };
    await open({ sport: "tennis" });
    expect(within(screen.getByTestId("tell-me-when")).getByRole("button").textContent).toBe("Tell me when a Tennis game opens near me");
  });
});

describe("the hub's empty states", () => {
  it("with no games at all: be the first, host one or book a court; no sport chips", async () => {
    await open();
    const empty = within(screen.getByTestId("play-games")).getByTestId("empty-state");
    expect(empty.textContent).toContain("Be the first to get a game going.");
    expect(within(empty).getAllByRole("link").map((a) => a.textContent)).toEqual(["Sign in to host a game", "Book a court"]);
    expect(screen.queryByTestId("play-sport-chips")).toBeNull();
    expect(screen.queryByRole("link", { name: /See all games/ })).toBeNull();
  });

  it("with none of this sport: other sports, all sports and a court for it", async () => {
    state.games = [game(1, "pickleball", today)];
    await open({ sport: "badminton" });
    const empty = within(screen.getByTestId("play-games")).getByTestId("empty-state");
    expect(empty.textContent).toContain("There aren't any open Badminton games right now.");
    expect(within(empty).getByRole("link", { name: "All sports" }).getAttribute("href")).toBe("/play?mode=games&sport=all");
    expect(within(empty).getByRole("link", { name: "Book a court" }).getAttribute("href")).toBe("/search?sport=badminton");
    // The sport shown stays a chip, so it can be undone.
    expect(chipOn()).toEqual(["Badminton"]);
  });

  it("tournaments: those taking entries, at most four; none taking entries points to the full list and to games", async () => {
    state.tournaments = [tournament(1), tournament(2)];
    state.tournamentSports = ["badminton"];
    await open({ mode: "tournaments" });
    expect(state.tournamentsAsked).toEqual([{ venueIds: undefined, sport: undefined, open: true, limit: 4 }]);
    expect(modeLinks()[1].getAttribute("aria-current")).toBe("page");
    expect(within(screen.getByTestId("play-tournament-cards")).getAllByTestId("tournament-card")).toHaveLength(2);
    expect(screen.getByRole("link", { name: /See all tournaments/ }).getAttribute("href")).toBe("/tournaments");
    // A card's name sits one level under its section's heading, not beside it (B123).
    const tourSection = screen.getByTestId("play-tournaments");
    expect(tourSection.querySelector("h2")).not.toBeNull();
    expect(within(screen.getByTestId("play-tournament-cards")).getAllByRole("heading", { level: 3 })).toHaveLength(2);
    expect(within(screen.getByTestId("play-tournament-cards")).queryAllByRole("heading", { level: 2 })).toHaveLength(0);
    cleanup();

    state.tournaments = [];
    state.tournamentSports = [];
    await open({ mode: "tournaments" });
    const empty = within(screen.getByTestId("play-tournaments")).getByTestId("empty-state");
    expect(empty.textContent).toContain("No tournaments are taking entries right now.");
    expect(within(empty).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/tournaments", "/play?mode=games"]);
    // Venues run competitions: nothing offers to create one.
    expect(empty.textContent).not.toMatch(/create|start a tournament|organise a tournament/i);
    cleanup();

    state.tournamentSports = ["tennis"];
    await open({ mode: "tournaments", sport: "badminton" });
    const sportEmpty = within(screen.getByTestId("play-tournaments")).getByTestId("empty-state");
    expect(sportEmpty.textContent).toContain("No Badminton tournaments are taking entries right now.");
    expect(within(sportEmpty).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/play?mode=tournaments&sport=all", "/tournaments?sport=badminton", "/play?mode=games&sport=badminton"]);
  });

  it("leagues: box leagues and team leagues each their own, a kind with none left out; none at all said once", async () => {
    state.leagues = [league];
    state.leagueSports = ["badminton"];
    await open({ mode: "leagues" });
    expect(within(screen.getByTestId("play-box-leagues")).getByRole("link", { name: /See all box leagues/ }).getAttribute("href")).toBe("/leagues");
    expect(screen.queryByTestId("play-team-leagues")).toBeNull();
    // Under the section's h2 and the kind's h3, each league's name is an h4 (B123).
    expect(within(screen.getByTestId("play-box-leagues")).getByRole("heading", { level: 3 })).toBeTruthy();
    expect(within(screen.getByTestId("play-box-leagues")).getAllByRole("heading", { level: 4 })).toHaveLength(1);
    cleanup();

    state.leagues = [];
    state.leagueSports = [];
    await open({ mode: "leagues" });
    expect(within(screen.getByTestId("play-leagues")).getByTestId("empty-state").textContent).toContain("No leagues are taking players yet.");
  });

  it("ladders: the competition lists' own empty state, all sports kept on the hub", async () => {
    state.ladderSports = ["squash"];
    await open({ mode: "ladders", sport: "tennis" });
    const empty = within(screen.getByTestId("play-ladders")).getByTestId("empty-state");
    expect(empty.textContent).toContain("No Tennis ladders open just now.");
    expect(within(empty).getByRole("link", { name: "All sports" }).getAttribute("href")).toBe("/play?mode=ladders&sport=all");
  });
});

describe("/games, opening on the same default", () => {
  it("works the default out on the server when the address names no sport, and leaves an address's sport to the page", async () => {
    state.jar = { ms_play_sport: "tennis" };
    expect((await GamesServerPage({ searchParams: Promise.resolve({}) })).props.defaultSport).toBe("tennis");
    state.jar = { ms_session: "good", ms_play_sport: "tennis" };
    state.history = [{ sport: "badminton", times: 3, latest: today }];
    expect((await GamesServerPage({ searchParams: Promise.resolve({ date: today }) })).props.defaultSport).toBe("badminton");
    expect((await GamesServerPage({ searchParams: Promise.resolve({ sport: "pickleball" }) })).props.defaultSport).toBe("");
    expect((await GamesServerPage({ searchParams: Promise.resolve({ sport: "all" }) })).props.defaultSport).toBe("");
    state.jar = {};
    state.history = [];
    expect((await GamesServerPage({ searchParams: Promise.resolve({}) })).props.defaultSport).toBe("");
  });

  it("opens on the sport of the person's own games, not on a sport they only enter tournaments in (B122)", async () => {
    state.jar = { ms_session: "good" };
    state.history = [
      { kind: "tournaments", sport: "tennis", times: 5, latest: today },
      { kind: "games", sport: "badminton", times: 2, latest: today },
    ];
    expect((await GamesServerPage({ searchParams: Promise.resolve({}) })).props.defaultSport).toBe("badminton");
  });
});
