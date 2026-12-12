import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { readListQuery, tournamentFilter } from "../src/lib/competition-filters";
import { tournamentStatus, venueToday } from "../src/lib/competition-status";
import { getDb } from "../src/lib/db";
import { translator } from "../src/lib/i18n";
import { createLadder, publicLadderPlaces, publicLadders, type PublicLadderFilter } from "../src/lib/ladders";
import { createLeague, publicLeagueAreas, publicLeagues, type PublicLeagueFilter } from "../src/lib/leagues";
import { region } from "../src/lib/region";
import { createCourt, createVenue } from "../src/lib/store";
import { createTeamLeague, publicTeamLeagueAreas, publicTeamLeagues, type PublicTeamLeagueFilter } from "../src/lib/team-leagues";
import { addDays, todayISO } from "../src/lib/time";
import { createTournament, publicTournamentAreas, publicTournaments, type PublicTournamentFilter, type TournamentInput } from "../src/lib/tournaments";
import { setVenueZone, venueDaySql } from "../src/lib/zones";
import { TournamentCard } from "../src/components/competitions/TournamentCard";
import { GET as tournamentsApi } from "../src/app/api/tournaments/route";
import { GET as leaguesApi } from "../src/app/api/leagues/route";
import { GET as teamLeaguesApi } from "../src/app/api/team-leagues/route";
import { GET as laddersApi } from "../src/app/api/ladders/route";

/**
 * The competition lists' filters (docs/features/tournaments.md#finding-competitions): each applied in its list's own query,
 * before its limit, so a match past the first page is found; the list API reads the same parameters as the page; and the
 * date-derived filters and statuses count from the day at the competition's venue, in its own time zone, not the
 * install's (B116), the card saying what the filter found.
 */

vi.setConfig({ testTimeout: 60_000 });

const t = translator("en");
const today = todayISO();
// A venue on UTC, beside the install's Kuala Lumpur: two zones a day apart for eight hours of every day.
const zones = region().timeZones;
let ownerId: number;
const venue = { kl: 0, utc: 0 };
const courts = { kl: [] as number[], utc: [] as number[] };
let n = 0;

function ok<V>(r: { ok: true; value: V } | { ok: false; error: string }): V {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

const sql = (text: string, ...params: (string | number)[]) => getDb().prepare(text).run(...params);

async function tournament(at: "kl" | "utc", startsIn: number, over: Partial<TournamentInput> = {}) {
  const day = addDays(today, startsIn);
  return ok(
    await createTournament(
      { venueId: venue[at], name: `Filter Cup ${++n}`, sport: "badminton", format: "knockout", teamSize: 1, level: null, entryFee: 15, maxEntries: 8, startsOn: day, endsOn: day, startHour: 9, endHour: 12, courtIds: courts[at], ...over },
      ownerId
    )
  ).id;
}

const ids = {
  fillers: [] as number[],
  doubles: 0,
  women: 0,
  advanced: 0,
  beginner: 0,
  free: 0,
  full: 0,
  soon: 0,
  later: 0,
  cheras: 0,
};

const both = () => ({ venueIds: [venue.kl, venue.utc] });
const tourIds = async (f: PublicTournamentFilter) => (await publicTournaments({ ...both(), ...f })).map((x) => x.id);

beforeAll(async () => {
  zones.push("UTC");
  await ensureBootstrapAdmin();
  ownerId = (await listAdmins())[0].id;
  for (const [key, name, area, phone] of [
    ["kl", "Filter Arena", "Bangsar", "0312345681"],
    ["utc", "Filter Hall", "Cheras", "0312345682"],
  ] as const) {
    const v = await createVenue({ name, area, address: "1 Jalan Ujian", phone, openHour: 7, closeHour: 23 });
    if (!v.ok) throw new Error("venue");
    venue[key] = v.venue.id;
    for (const court of ["Court A", "Court B"]) {
      const c = await createCourt({ venueId: v.venue.id, name: court, sport: "badminton", offPeakRate: 10, peakRate: 12 });
      if (!c.ok) throw new Error(c.error);
      courts[key].push(c.court.id);
    }
  }
  expect(await setVenueZone(venue.utc, "UTC")).toMatchObject({ ok: true });

  // Three plain ones first, so every other is past the first page of a list of one or two.
  for (const d of [10, 11, 12]) ids.fillers.push(await tournament("kl", d));
  ids.doubles = await tournament("kl", 20, { teamSize: 2 });
  ids.women = await tournament("kl", 21);
  sql("UPDATE tournaments SET category = 'women' WHERE id = ?", ids.women);
  ids.advanced = await tournament("kl", 22, { level: "advanced" });
  ids.beginner = await tournament("kl", 23, { level: "beginner" });
  ids.free = await tournament("kl", 24, { entryFee: 0 });
  ids.full = await tournament("kl", 25, { maxEntries: 2 });
  for (const name of ["Full One", "Full Two"]) sql("INSERT INTO tournament_entries (tournament_id, name, status) VALUES (?, ?, 'entered')", ids.full, name);
  // Entries close within three days at the venue (decision D1), and in five.
  ids.soon = await tournament("kl", 26, { entriesCloseOn: addDays(today, 5) });
  sql("UPDATE tournaments SET entries_close_on = ? WHERE id = ?", addDays(today, 2), ids.soon);
  ids.later = await tournament("kl", 27, { entriesCloseOn: addDays(today, 5) });
  ids.cheras = await tournament("utc", 28);
});

afterAll(() => {
  zones.splice(zones.indexOf("UTC"), 1);
});

afterEach(() => vi.useRealTimers());

describe("the tournaments list's filters, in its query before its limit", () => {
  it("finds a match past the first page: the list of one is the first match, not the first tournament", async () => {
    expect(await tourIds({ limit: 1 })).toEqual([ids.fillers[0]]);
    expect(await tourIds({ category: "women", limit: 1 })).toEqual([ids.women]);
    expect(await tourIds({ entryKind: "pair", limit: 1 })).toEqual([ids.doubles]);
    expect(await tourIds({ maxFee: 0, limit: 1 })).toEqual([ids.free]);
    expect(await tourIds({ area: "Cheras", limit: 1 })).toEqual([ids.cheras]);
    expect(await tourIds({ closingSoon: true, limit: 1 })).toEqual([ids.soon]);
  });

  it("narrows by area, and offers the areas the list has for the sport", async () => {
    expect(await tourIds({ area: "Cheras" })).toEqual([ids.cheras]);
    expect(await tourIds({ area: "Bangsar" })).not.toContain(ids.cheras);
    expect(await tourIds({ area: "Nowhere" })).toEqual([]);
    expect(await publicTournamentAreas(both())).toEqual(["Bangsar", "Cheras"]);
    expect(await publicTournamentAreas({ ...both(), sport: "tennis" })).toEqual([]);
  });

  it("narrows by the days it is played on: its days and the span overlap, either end open", async () => {
    expect(await tourIds({ from: addDays(today, 20), to: addDays(today, 21) })).toEqual([ids.doubles, ids.women]);
    expect(await tourIds({ from: addDays(today, 27) })).toEqual([ids.later, ids.cheras]);
    expect(await tourIds({ to: addDays(today, 11) })).toEqual(ids.fillers.slice(0, 2));
  });

  it("narrows by category, level (one set to no level is for every level), and an entry fee of at most an amount", async () => {
    expect(await tourIds({ category: "women" })).toEqual([ids.women]);
    const advanced = await tourIds({ level: "advanced" });
    expect(advanced).toContain(ids.advanced);
    expect(advanced).toContain(ids.fillers[0]);
    expect(advanced).not.toContain(ids.beginner);
    expect(await tourIds({ maxFee: 0 })).toEqual([ids.free]);
    expect(await tourIds({ maxFee: 10 })).toEqual([ids.free]);
    expect((await tourIds({ maxFee: 15 })).length).toBe((await tourIds({})).length);
  });

  it("narrows to entries open, closing soon, or with a place left: a full one takes entries onto its waiting list only", async () => {
    const open = await tourIds({ open: true });
    expect(open).toContain(ids.full);
    expect(await tourIds({ placesLeft: true })).not.toContain(ids.full);
    expect((await tourIds({ placesLeft: true })).length).toBe(open.length - 1);
    expect(await tourIds({ closingSoon: true })).toEqual([ids.soon]);
    sql("UPDATE tournaments SET status = 'closed' WHERE id = ?", ids.soon);
    expect(await tourIds({ closingSoon: true })).toEqual([]);
    expect(await tourIds({ open: true })).not.toContain(ids.soon);
    sql("UPDATE tournaments SET status = 'open' WHERE id = ?", ids.soon);
  });

  it("is what the page and the API read from the address, a value not understood left out", async () => {
    const chosen = readListQuery("tournaments", new URLSearchParams("area=Bangsar&category=women&fee=nonsense&level=heroic&format=trios&entries=soon&places=left"));
    expect(chosen).toEqual({ area: "Bangsar", category: "women", entries: "soon", places: "left" });
    expect(tournamentFilter(chosen)).toMatchObject({ area: "Bangsar", category: "women", closingSoon: true, placesLeft: true, maxFee: undefined, level: undefined });
    const res = await tournamentsApi(new NextRequest(`http://localhost/api/tournaments?sport=badminton&category=women&area=Bangsar`));
    expect(((await res.json()).tournaments as { id: number }[]).map((x) => x.id)).toEqual([ids.women]);
    expect((await tournamentsApi(new NextRequest("http://localhost/api/tournaments?sport=nonsense"))).status).toBe(400);
  });
});

describe("status from the venue's own day (B116)", () => {
  // The last day for entries, forty days on: at 17:00 UTC it is already the next day in Kuala Lumpur, still that day on UTC.
  const deadline = addDays(today, 40);
  const atDeadline = new Date(`${deadline}T17:00:00Z`);
  let kl = 0;
  let utc = 0;

  beforeAll(async () => {
    kl = await tournament("kl", 43, { entriesCloseOn: deadline });
    utc = await tournament("utc", 43, { entriesCloseOn: deadline });
  });

  it("works out each venue's day for the list's query: one date while the zones agree, each venue's own when they do not", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${deadline}T04:00:00Z`));
    expect(await venueDaySql("t.venue_id")).toEqual({ sql: "?", params: [deadline] });
    vi.setSystemTime(atDeadline);
    const split = await venueDaySql("t.venue_id", 3);
    expect(split.sql).toMatch(/^\(CASE WHEN t\.venue_id IN \([\d,]+\) THEN \? WHEN t\.venue_id IN \([\d,]+\) THEN \? ELSE \? END\)$/);
    expect(new Set(split.params)).toEqual(new Set([addDays(deadline, 3), addDays(deadline, 4)]));
  });

  it("on the last day for entries in UTC, after midnight in Kuala Lumpur: open at the UTC venue, closed at the other, in the list, its filters and its cards", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(atDeadline);
    // The server's own clock and the install's day are not the venue's.
    expect(todayISO("UTC")).toBe(deadline);
    expect(todayISO()).toBe(addDays(deadline, 1));
    const open = await tourIds({ open: true });
    expect(open).toContain(utc);
    expect(open).not.toContain(kl);
    expect(await tourIds({ closingSoon: true })).toContain(utc);
    expect(await tourIds({ placesLeft: true })).not.toContain(kl);
    // The cards of the same list say the same.
    const listed = await publicTournaments({ ...both(), from: addDays(today, 43), to: addDays(today, 43) });
    const card = (id: number) => renderToStaticMarkup(<TournamentCard t={t} tournament={listed.find((x) => x.id === id)!} />);
    expect(card(utc)).toContain('data-state="closing_soon"');
    expect(card(utc)).toContain("Entries close today");
    expect(card(kl)).toContain('data-state="closed"');
    expect(card(kl)).not.toMatch(/Entries close(?!d)/);
    expect(venueToday(listed.find((x) => x.id === utc)!)).toBe(deadline);
    expect(tournamentStatus(listed.find((x) => x.id === kl)!, venueToday(listed.find((x) => x.id === kl)!)).state).toBe("closed");
  });

  it("earlier on the last day it is that day at both, and both are open; the next day at both, both are closed", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${deadline}T10:00:00Z`));
    expect(await tourIds({ open: true })).toEqual(expect.arrayContaining([kl, utc]));
    vi.setSystemTime(new Date(`${addDays(deadline, 1)}T10:00:00Z`));
    const open = await tourIds({ open: true });
    expect(open).not.toContain(kl);
    expect(open).not.toContain(utc);
  });
});

describe("the box leagues list's filters", () => {
  const leagueIds = { fillers: [] as number[], doubles: 0, beginner: 0, running: 0, cheras: 0 };
  const list = async (f: PublicLeagueFilter) => (await publicLeagues({ ...both(), ...f })).map((x) => x.id);

  beforeAll(async () => {
    const league = async (at: "kl" | "utc", name: string, startsIn: number, over: { teamSize?: 1 | 2; level?: "beginner" | null } = {}) =>
      ok(await createLeague({ venueId: venue[at], name, sport: "badminton", teamSize: over.teamSize ?? 1, level: over.level ?? null, fee: 20, startsOn: addDays(today, startsIn) }, ownerId)).id;
    // Listed by name: the fillers come first.
    for (const x of ["A League 1", "A League 2"]) leagueIds.fillers.push(await league("kl", x, 2));
    leagueIds.doubles = await league("kl", "B Doubles", 2, { teamSize: 2 });
    leagueIds.beginner = await league("kl", "C Beginners", 2, { level: "beginner" });
    leagueIds.running = await league("kl", "D Running", 60);
    sql("UPDATE league_seasons SET status = 'running' WHERE league_id = ?", leagueIds.running);
    leagueIds.cheras = await league("utc", "E Cheras", 2);
  });

  it("narrows by area, singles or doubles, level and the season's days, past the first page", async () => {
    expect(await list({ limit: 1 })).toEqual([leagueIds.fillers[0]]);
    expect(await list({ area: "Cheras", limit: 1 })).toEqual([leagueIds.cheras]);
    expect(await list({ teamSize: 2, limit: 1 })).toEqual([leagueIds.doubles]);
    expect(await list({ level: "beginner" })).toContain(leagueIds.beginner);
    expect(await list({ level: "advanced" })).not.toContain(leagueIds.beginner);
    expect(await list({ from: addDays(today, 59), limit: 1 })).toEqual([leagueIds.running]);
    expect(await list({ to: addDays(today, 10) })).not.toContain(leagueIds.running);
    expect(await publicLeagueAreas(both())).toEqual(["Bangsar", "Cheras"]);
  });

  it("narrows to joining before a season starts: none being played", async () => {
    const forming = await list({ forming: true });
    expect(forming).not.toContain(leagueIds.running);
    expect(forming).toContain(leagueIds.doubles);
    const res = await leaguesApi(new NextRequest("http://localhost/api/leagues?entries=open&format=doubles"));
    expect(((await res.json()).leagues as { id: number }[]).map((x) => x.id)).toEqual([leagueIds.doubles]);
  });
});

describe("the team leagues list's filters", () => {
  const tl = { plain: 0, home: 0, members: 0, full: 0, closed: 0, cheras: 0, advanced: 0 };
  const list = async (f: PublicTeamLeagueFilter) => (await publicTeamLeagues({ ...both(), ...f })).map((x) => x.id);

  beforeAll(async () => {
    let at = 100;
    const make = async (where: "kl" | "utc", change?: string, ...params: (string | number)[]) => {
      const startsOn = addDays(today, (at += 30));
      const id = ok(await createTeamLeague({ venueId: venue[where], name: `Filter Teams ${++n}`, sport: "badminton", startsOn, endsOn: addDays(startsOn, 20), courtIds: courts[where] }, ownerId)).id;
      if (change) sql(`UPDATE team_leagues SET ${change} WHERE id = ?`, ...params, id);
      return id;
    };
    // Listed newest first: the plain one is made last.
    tl.home = await make("kl", "legs = 2");
    tl.members = await make("kl", "members_only = true");
    tl.full = await make("kl", "max_teams = 2");
    for (const name of ["Team One", "Team Two"]) sql("INSERT INTO team_league_teams (league_id, name, status) VALUES (?, ?, 'entered')", tl.full, name);
    tl.closed = await make("kl", "entries_close_on = ?", addDays(today, -1));
    tl.advanced = await make("kl", "level = 'advanced'");
    tl.cheras = await make("utc");
    tl.plain = await make("kl");
  });

  it("narrows by area, fixtures once or home and away, level, open to everyone, past the first page", async () => {
    expect(await list({ limit: 1 })).toEqual([tl.plain]);
    expect(await list({ legs: 2, limit: 1 })).toEqual([tl.home]);
    expect(await list({ area: "Cheras", limit: 1 })).toEqual([tl.cheras]);
    expect(await list({ level: "beginner" })).not.toContain(tl.advanced);
    expect(await list({ level: "advanced" })).toContain(tl.advanced);
    expect(await list({ notMembersOnly: true })).not.toContain(tl.members);
    expect(await publicTeamLeagueAreas(both())).toEqual(["Bangsar", "Cheras"]);
  });

  it("narrows to taking teams: forming, its last day for entries not passed at the venue, and a place left", async () => {
    const open = await list({ open: true });
    expect(open).toContain(tl.plain);
    expect(open).not.toContain(tl.full);
    expect(open).not.toContain(tl.closed);
    sql("UPDATE team_leagues SET status = 'scheduled' WHERE id = ?", tl.home);
    expect(await list({ open: true })).not.toContain(tl.home);
    const res = await teamLeaguesApi(new NextRequest("http://localhost/api/team-leagues?entries=open&legs=2"));
    expect((await res.json()).leagues).toEqual([]);
    sql("UPDATE team_leagues SET status = 'forming' WHERE id = ?", tl.home);
  });
});

describe("the ladders list's filters", () => {
  const ld = { adults: 0, juniors: 0, women: 0, cheras: 0 };
  const list = async (f: PublicLadderFilter) => (await publicLadders({ ...both(), ...f })).map((x) => x.id);

  beforeAll(async () => {
    const ladder = async (where: "kl" | "utc", name: string, over: { audience?: "adults" | "juniors"; who?: "women" } = {}) =>
      ok(await createLadder({ venueId: venue[where], name, sport: "badminton", teamSize: 1, level: null, ...over }, ownerId)).id;
    ld.adults = await ladder("kl", "A Ladder");
    ld.juniors = await ladder("kl", "B Juniors", { audience: "juniors" });
    ld.women = await ladder("kl", "C Women", { who: "women" });
    ld.cheras = await ladder("utc", "D Cheras");
  });

  it("narrows by area, the venue running it, adults or juniors, and who may play, past the first page", async () => {
    expect(await list({ limit: 1 })).toEqual([ld.adults]);
    expect(await list({ audience: "juniors", limit: 1 })).toEqual([ld.juniors]);
    expect(await list({ area: "Cheras", limit: 1 })).toEqual([ld.cheras]);
    expect(await list({ venueId: venue.utc })).toEqual([ld.cheras]);
    // Open to men: every ladder for anyone, never one for women only.
    const men = await list({ who: "men" });
    expect(men).not.toContain(ld.women);
    expect(men).toContain(ld.adults);
    expect(await list({ who: "women" })).toContain(ld.women);
    expect(await publicLadderPlaces({ ...both(), sport: "badminton" })).toEqual({
      areas: ["Bangsar", "Cheras"],
      venues: [
        { id: venue.kl, name: "Filter Arena" },
        { id: venue.utc, name: "Filter Hall" },
      ],
    });
    const res = await laddersApi(new NextRequest(`http://localhost/api/ladders?venue=${venue.kl}&audience=juniors`));
    expect(((await res.json()).ladders as { id: number }[]).map((x) => x.id)).toEqual([ld.juniors]);
  });
});
