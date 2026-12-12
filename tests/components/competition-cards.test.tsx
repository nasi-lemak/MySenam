// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

const lists = vi.hoisted(() => ({
  tournaments: [] as unknown[],
  tournamentSports: [] as string[],
  leagues: [] as unknown[],
  leagueSports: [] as string[],
  teamLeagues: [] as unknown[],
  teamLeagueSports: [] as string[],
  ladders: [] as unknown[],
  ladderSports: [] as string[],
  areas: [] as string[],
  venues: [] as { id: number; name: string }[],
  asked: [] as unknown[],
}));

vi.mock("../../src/lib/locale", async () => {
  const { translator } = await import("../../src/lib/i18n");
  return { serverT: async () => translator("en"), currentSiteName: async () => "MySenam" };
});
vi.mock("../../src/lib/storefront", () => ({ currentStorefront: async () => null, shows: () => true }));
vi.mock("../../src/lib/seo", () => ({ siteOrigin: async () => "https://book.example.my" }));
vi.mock("../../src/lib/tournaments", () => ({
  publicTournaments: async (f: unknown) => (lists.asked.push(f), lists.tournaments),
  publicTournamentSports: async () => lists.tournamentSports,
  publicTournamentAreas: async () => lists.areas,
}));
vi.mock("../../src/lib/leagues", () => ({
  publicLeagues: async (f: unknown) => (lists.asked.push(f), lists.leagues),
  publicLeagueSports: async () => lists.leagueSports,
  publicLeagueAreas: async () => lists.areas,
}));
vi.mock("../../src/lib/team-leagues", () => ({
  publicTeamLeagues: async (f: unknown) => (lists.asked.push(f), lists.teamLeagues),
  publicTeamLeagueSports: async () => lists.teamLeagueSports,
  publicTeamLeagueAreas: async () => lists.areas,
}));
vi.mock("../../src/lib/ladders", () => ({
  publicLadders: async (f: unknown) => (lists.asked.push(f), lists.ladders),
  publicLadderSports: async () => lists.ladderSports,
  publicLadderPlaces: async () => ({ areas: lists.areas, venues: lists.venues }),
}));

import { translator } from "../../src/lib/i18n";
import { addDays, todayISO } from "../../src/lib/time";
import { DEFAULT_RULES } from "../../src/lib/tournament-rules";
import { TournamentCard, type TournamentCardData } from "../../src/components/competitions/TournamentCard";
import { LeagueCard, type LeagueCardData } from "../../src/components/competitions/LeagueCard";
import { TeamLeagueCard, type TeamLeagueCardData } from "../../src/components/competitions/TeamLeagueCard";
import { LadderCard, type LadderCardData } from "../../src/components/competitions/LadderCard";
import { CompeteNav } from "../../src/components/competitions/CompeteNav";
import TournamentsPage from "../../src/app/tournaments/page";
import LeaguesPage from "../../src/app/leagues/page";
import TeamLeaguesPage from "../../src/app/team-leagues/page";
import LaddersPage from "../../src/app/ladders/page";

/**
 * The competition cards and list pages (docs/features/tournaments.md#finding-competitions): each card leads with what its
 * decision needs, dates in the visitor's language, the status in words, places where there is a limit, a fee only where the
 * kind has one, no count of nobody; the four lists linked to each other; sport chips; empty states that say which empty.
 */

afterEach(() => {
  cleanup();
  lists.asked = [];
  lists.areas = [];
  lists.venues = [];
});

const t = translator("en");
const today = "2026-12-06";
const ISO = /\d{4}-\d{2}-\d{2}/;

const tournament = (over: Partial<TournamentCardData> = {}): TournamentCardData => ({
  id: 7,
  name: "Year-End Open",
  sport: "badminton",
  venueName: "Arena Damansara",
  area: "Damansara",
  timeZone: "Asia/Kuala_Lumpur",
  format: "knockout",
  teamSize: 1,
  entryKind: "player",
  category: "open",
  level: "intermediate",
  entryFee: 25,
  maxEntries: 16,
  entered: 4,
  waitlisted: 0,
  startsOn: "2026-12-19",
  endsOn: "2026-12-20",
  startMin: 540,
  endMin: 1260,
  entriesCloseOn: "2026-12-15",
  ageRange: null,
  membersOnly: false,
  status: "open",
  rules: DEFAULT_RULES,
  ...over,
});

const league: LeagueCardData = {
  id: 3,
  name: "Monday Box League",
  sport: "badminton",
  venueName: "Arena Damansara",
  area: "Damansara",
  timeZone: "Asia/Kuala_Lumpur",
  teamSize: 1,
  who: "anyone",
  level: null,
  boxSize: 4,
  moves: 1,
  seasonDays: 28,
  fee: 30,
  status: "running",
  players: 0,
  current: { id: 1, number: 2, startsOn: "2026-12-01", endsOn: "2026-12-28", status: "running" },
};

const teamLeague: TeamLeagueCardData = {
  id: 4,
  name: "Futsal Nights",
  sport: "futsal",
  venueName: "Kick Arena",
  area: "Cheras",
  timeZone: "Asia/Kuala_Lumpur",
  legs: 2,
  category: "women",
  ageRange: { min: 16, max: null },
  membersOnly: true,
  level: null,
  startsOn: "2027-01-10",
  endsOn: "2027-04-10",
  maxTeams: 8,
  teams: 3,
  entriesCloseOn: "2026-12-08",
  rosterMin: 5,
  rosterMax: 10,
  status: "forming",
};

const ladder: LadderCardData = {
  id: 9,
  name: "Squash Ladder",
  sport: "squash",
  venueName: "Court House",
  area: "Bangsar",
  timeZone: "Asia/Kuala_Lumpur",
  kind: "players",
  teamSize: 1,
  audience: "juniors",
  who: "anyone",
  level: null,
  players: 1,
  settings: { reach: 3, respondDays: 3, playDays: 14, cooldownDays: 14, inactiveDays: 30, inactiveDrop: 1, freezeMaxDays: 60, declineIs: "free", remindDays: null },
  season: { id: 1, number: 1, startedOn: "2026-11-02" },
  status: "open",
};

describe("a tournament card", () => {
  it("leads with the last day for entries, then the days and hours, in words, never as ISO dates", () => {
    render(<TournamentCard t={t} tournament={tournament()} today={today} />);
    const card = screen.getByTestId("tournament-card");
    expect(card.getAttribute("href")).toBe("/tournaments/7");
    expect(card.textContent).toContain("Entries close Tue, 15 Dec");
    expect(card.textContent).toContain("19 Dec – 20 Dec");
    expect(card.textContent).not.toMatch(ISO);
    expect(within(card).getByTestId("competition-status").textContent).toBe("Entries open");
    expect(card.textContent).toContain("12 places left");
    expect(card.textContent).toContain("Singles");
    expect(card.textContent).toContain("Knockout");
    expect(card.textContent).toContain("Entry RM25");
    expect(within(card).getByRole("heading", { level: 2 }).textContent).toContain("Year-End Open");
  });

  it("says entries close soon within three days, and today on the day", () => {
    render(<TournamentCard t={t} tournament={tournament({ entriesCloseOn: "2026-12-08" })} today={today} />);
    expect(screen.getByTestId("competition-status").textContent).toBe("Entries close soon");
    cleanup();
    render(<TournamentCard t={t} tournament={tournament({ entriesCloseOn: today })} today={today} />);
    expect(screen.getByTestId("tournament-card").textContent).toContain("Entries close today");
  });

  it("full, offers the waiting list; before the first entry says the places, not 0 of 16", () => {
    render(<TournamentCard t={t} tournament={tournament({ entered: 16, waitlisted: 2 })} today={today} />);
    expect(screen.getByTestId("competition-status").textContent).toBe("Full: waiting list open");
    expect(screen.getByTestId("tournament-card").textContent).toContain("2 waiting");
    cleanup();
    render(<TournamentCard t={t} tournament={tournament({ entered: 0 })} today={today} />);
    const text = screen.getByTestId("tournament-card").textContent!;
    expect(text).toContain("16 places");
    expect(text).not.toMatch(/\b0 of\b|\b0 entered/);
  });

  it("shows who may enter where it is limited: category, ages, members only", () => {
    render(<TournamentCard t={t} tournament={tournament({ category: "women", ageRange: { min: 12, max: 17 }, membersOnly: true, entryKind: "pair", teamSize: 2, entryFee: 0 })} today={today} />);
    const text = screen.getByTestId("tournament-card").textContent!;
    for (const s of ["Women's", "Ages 12 to 17", "Members only", "Doubles", "Free entry"]) expect(text).toContain(s);
  });

  it("drawn and on its days, is in progress; the year is written when it is not this year's", () => {
    render(<TournamentCard t={t} tournament={tournament({ status: "drawn", startsOn: "2027-01-02", endsOn: "2027-01-03" })} today="2027-01-02" />);
    expect(screen.getByTestId("competition-status").textContent).toBe("In progress");
    cleanup();
    render(<TournamentCard t={t} tournament={tournament({ startsOn: "2027-01-09", endsOn: "2027-01-09", entriesCloseOn: null })} today={today} />);
    expect(screen.getByTestId("tournament-card").textContent).toContain("2027");
  });
});

describe("the other cards", () => {
  it("a box league: the season's commitment, joining for the next season while one is played, no count of nobody, its fee", () => {
    render(<LeagueCard t={t} league={league} today={today} />);
    const text = screen.getByTestId("league-card").textContent!;
    expect(screen.getByTestId("competition-status").textContent).toBe("Season under way");
    for (const s of ["4-week seasons", "3 matches a season", "Season 2 · Ends 28 Dec", "Join now to play from the next season", "Top 1 up, bottom 1 down", "RM30 a season"]) expect(text).toContain(s);
    expect(text).not.toMatch(/\b0 players/);
    expect(text).not.toMatch(ISO);
  });

  it("a team league: roster and fixtures first, the last day for entries, places left, who may play, and no fee at all", () => {
    render(<TeamLeagueCard t={t} league={teamLeague} today={today} />);
    const text = screen.getByTestId("team-league-card").textContent!;
    expect(screen.getByTestId("competition-status").textContent).toBe("Entries close soon");
    for (const s of ["Rosters of 5 to 10", "Home and away", "Entries close Tue, 8 Dec", "5 places left", "Women's", "Ages 16 and over", "Members only"]) expect(text).toContain(s);
    expect(text).not.toMatch(/RM\d|\bfree\b|\bfee\b/i);
    expect(text).not.toMatch(ISO);
  });

  it("a ladder: the challenge rules, juniors marked, the season, one player in the singular, and no fee", () => {
    render(<LadderCard t={t} ladder={ladder} today={today} />);
    const text = screen.getByTestId("ladder-card").textContent!;
    expect(screen.getByTestId("competition-status").textContent).toBe("Taking players");
    for (const s of ["Challenge up to 3 places above", "Answer within 3 days, play within 14", "The same two meet again after 14 days", "For juniors", "Season 1 · Began 2 Nov", "1 player"]) expect(text).toContain(s);
    expect(text).not.toContain("1 players");
    expect(text).not.toMatch(/RM\d|\bfee\b/i);
  });
});

describe("the four lists, linked to each other", () => {
  it("names the current one for a screen reader, and keeps the sport chosen", () => {
    render(<CompeteNav t={t} current="team-leagues" sport="futsal" />);
    const nav = screen.getByRole("navigation", { name: "Competitions" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual(["Tournaments", "Box leagues", "Team leagues", "Ladders"]);
    expect(links.map((a) => a.getAttribute("aria-current"))).toEqual([null, null, "page", null]);
    expect(links[3].getAttribute("href")).toBe("/ladders?sport=futsal");
  });
});

describe("the list pages", () => {
  it("tournaments: sport chips keeping every other filter, the area and dates in view, the rest behind More filters, all asked of the list", async () => {
    lists.tournaments = [tournament()];
    lists.tournamentSports = ["badminton", "tennis"];
    lists.areas = ["Cheras", "Damansara"];
    render(
      await TournamentsPage({
        searchParams: Promise.resolve({ sport: "badminton", format: "doubles", entries: "open", area: "Cheras", from: "2026-12-01", to: "2026-12-31", level: "advanced", fee: "50", category: "mixed", places: "left" }),
      })
    );
    expect(lists.asked[0]).toMatchObject({
      sport: "badminton",
      entryKind: "pair",
      open: true,
      closingSoon: false,
      area: "Cheras",
      from: "2026-12-01",
      to: "2026-12-31",
      level: "advanced",
      maxFee: 50,
      category: "mixed",
      placesLeft: true,
    });
    expect(screen.getAllByTestId("tournament-card")).toHaveLength(1);
    const sports = within(screen.getByTestId("sport-chips")).getAllByRole("link");
    const rest = "area=Cheras&from=2026-12-01&to=2026-12-31&entries=open&format=doubles&category=mixed&level=advanced&fee=50&places=left";
    expect(sports.map((a) => a.getAttribute("href"))).toEqual([`/tournaments?${rest}`, `/tournaments?sport=badminton&${rest}`, `/tournaments?sport=tennis&${rest}`]);
    expect(sports[1].getAttribute("aria-current")).toBe("true");
    // One form, at the list's own address: a search is a link.
    const form = screen.getByTestId("list-filters") as HTMLFormElement;
    expect(form.getAttribute("method")).toBe("get");
    expect(form.getAttribute("action")).toBe("/tournaments");
    const value = (name: string) => (form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement).value;
    expect([value("sport"), value("area"), value("from"), value("to")]).toEqual(["badminton", "Cheras", "2026-12-01", "2026-12-31"]);
    expect([value("entries"), value("format"), value("category"), value("level"), value("fee"), value("places")]).toEqual(["open", "doubles", "mixed", "advanced", "50", "left"]);
    // The rarer choices are behind More filters, open while any is on, saying how many.
    const more = screen.getByTestId("more-filters") as HTMLDetailsElement;
    expect(more.open).toBe(true);
    expect(more.querySelector("summary")!.textContent).toBe("More filters (6 on)");
    for (const name of ["area", "from", "to"]) expect(more.contains(form.elements.namedItem(name) as Element)).toBe(false);
    expect(screen.getByLabelText("Entry fee")).toBeTruthy();
    expect([...(screen.getByLabelText("Entry fee") as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(["Any", "Free entry", "Up to RM20", "Up to RM50", "Up to RM100"]);
    expect(within(form).getByRole("link", { name: "Clear filters" }).getAttribute("href")).toBe("/tournaments?sport=badminton");
    expect(screen.getByRole("navigation", { name: "Competitions" })).toBeTruthy();
  });

  it("tournaments: with no filter on, More filters is closed and nothing offers to clear", async () => {
    lists.tournaments = [tournament()];
    lists.tournamentSports = ["badminton"];
    lists.areas = ["Cheras", "Damansara"];
    render(await TournamentsPage({ searchParams: Promise.resolve({}) }));
    const more = screen.getByTestId("more-filters") as HTMLDetailsElement;
    expect(more.open).toBe(false);
    expect(more.querySelector("summary")!.textContent).toBe("More filters");
    expect(screen.getByLabelText("Area")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Clear filters" })).toBeNull();
    expect(lists.asked[0]).toMatchObject({ open: false, closingSoon: false, placesLeft: false, area: undefined, from: undefined, maxFee: undefined });
  });

  it("tournaments: entries closing soon and free entry are asked as such; dates that end before they begin lose their end", async () => {
    lists.tournaments = [];
    lists.tournamentSports = ["badminton"];
    render(await TournamentsPage({ searchParams: Promise.resolve({ entries: "soon", fee: "free", from: "2026-12-20", to: "2026-12-01" }) }));
    expect(lists.asked[0]).toMatchObject({ open: false, closingSoon: true, maxFee: 0, from: "2026-12-20", to: undefined });
  });

  it("box leagues, team leagues and ladders ask their own filters of their lists, and only those", async () => {
    lists.leagues = [league];
    lists.leagueSports = ["badminton"];
    render(await LeaguesPage({ searchParams: Promise.resolve({ area: "Damansara", from: "2026-12-01", format: "doubles", level: "beginner", entries: "open", fee: "10", legs: "2" }) }));
    expect(lists.asked.at(-1)).toEqual({ sport: undefined, area: "Damansara", from: "2026-12-01", to: undefined, teamSize: 2, level: "beginner", forming: true, venueIds: undefined });
    expect([...(screen.getByLabelText("Entries") as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(["All", "Join before the season starts"]);
    cleanup();
    lists.teamLeagues = [teamLeague];
    lists.teamLeagueSports = ["futsal"];
    render(await TeamLeaguesPage({ searchParams: Promise.resolve({ area: "Cheras", legs: "1", level: "competitive", entries: "open", members: "no", from: "2026-12-01" }) }));
    expect(lists.asked.at(-1)).toEqual({ sport: undefined, area: "Cheras", legs: 1, level: "competitive", open: true, notMembersOnly: true, venueIds: undefined });
    // A league of teams has no dates to choose by.
    expect((screen.getByTestId("list-filters") as HTMLFormElement).elements.namedItem("from")).toBeNull();
    cleanup();
    lists.ladders = [ladder];
    lists.ladderSports = ["squash"];
    lists.venues = [
      { id: 4, name: "Court House" },
      { id: 5, name: "Squash Hub" },
    ];
    render(await LaddersPage({ searchParams: Promise.resolve({ venue: "5", audience: "juniors", who: "women", format: "doubles" }) }));
    expect(lists.asked.at(-1)).toEqual({ sport: undefined, area: undefined, venueId: 5, audience: "juniors", who: "women", venueIds: undefined });
    expect((screen.getByLabelText("Venue") as HTMLSelectElement).value).toBe("5");
    expect(screen.getByTestId("ladder-card")).toBeTruthy();
  });

  it("tournaments: an unknown filter value is ignored, not passed on", async () => {
    lists.tournaments = [];
    lists.tournamentSports = [];
    render(await TournamentsPage({ searchParams: Promise.resolve({ sport: "nonsense", format: "trios", entries: "maybe" }) }));
    expect(lists.asked[0]).toMatchObject({ sport: undefined, entryKind: undefined, open: false });
  });

  it("empty with nothing listed at all: says venues run them, offers games and venues, never to create one", async () => {
    lists.tournaments = [];
    lists.tournamentSports = [];
    render(await TournamentsPage({ searchParams: Promise.resolve({}) }));
    const empty = screen.getByTestId("empty-state");
    expect(empty.textContent).toContain("No tournaments are coming up yet.");
    expect(within(empty).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/games", "/search"]);
    expect(empty.textContent).not.toMatch(/create|organise|host/i);
    expect(screen.queryByTestId("sport-chips")).toBeNull();
  });

  it("empty for the sport chosen while other sports have some: says so, with all sports, a game and a venue of that sport", async () => {
    lists.leagues = [];
    lists.leagueSports = ["badminton"];
    render(await LeaguesPage({ searchParams: Promise.resolve({ sport: "tennis" }) }));
    const empty = screen.getByTestId("empty-state");
    expect(empty.textContent).toContain("No Tennis box leagues taking players.");
    expect(empty.textContent).toContain("Other sports have some");
    expect(within(empty).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/leagues", "/games?sport=tennis", "/search?sport=tennis"]);
    // The sport asked for stays a chip, so it can be undone.
    expect(within(screen.getByTestId("sport-chips")).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/leagues", "/leagues?sport=badminton", "/leagues?sport=tennis"]);
  });

  it("empty for the other filters: offers to clear them", async () => {
    lists.tournaments = [];
    lists.tournamentSports = ["badminton"];
    render(await TournamentsPage({ searchParams: Promise.resolve({ entries: "open" }) }));
    const empty = screen.getByTestId("empty-state");
    expect(empty.textContent).toContain("No tournaments match these filters.");
    expect(within(empty).getAllByRole("link")[0].getAttribute("href")).toBe("/tournaments");
  });

  it("team leagues have sport chips and the four lists too; ladders list their cards", async () => {
    lists.teamLeagues = [teamLeague];
    lists.teamLeagueSports = ["badminton", "futsal"];
    render(await TeamLeaguesPage({ searchParams: Promise.resolve({}) }));
    expect(within(screen.getByTestId("sport-chips")).getAllByRole("link")).toHaveLength(3);
    expect(screen.getByTestId("team-league-card")).toBeTruthy();
    expect(within(screen.getByTestId("compete-nav")).getByText("Team leagues").getAttribute("aria-current")).toBe("page");
    cleanup();
    lists.ladders = [ladder];
    lists.ladderSports = ["squash"];
    render(await LaddersPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByTestId("ladder-card")).toBeTruthy();
    // One sport and none chosen: nothing to choose between.
    expect(screen.queryByTestId("sport-chips")).toBeNull();
  });
});

describe("dates near the year's turn", () => {
  it("are written with their year only when it is not this year's", () => {
    const now = todayISO();
    render(<TournamentCard t={t} tournament={tournament({ startsOn: addDays(now, 1), endsOn: addDays(now, 1), entriesCloseOn: null })} today={now} />);
    expect(screen.getByTestId("tournament-card").textContent).not.toMatch(ISO);
  });
});
