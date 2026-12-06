import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { registerUser } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { createTournament, enter, publicTournaments, publicTournamentSports, tournamentById, type TournamentInput } from "../src/lib/tournaments";
import { createLeague, leagueById, publicLeagues, publicLeagueSports } from "../src/lib/leagues";
import { createTeamLeague, publicTeamLeagues, publicTeamLeagueSports, teamLeagueById } from "../src/lib/team-leagues";
import { createLadder, ladderById, publicLadders, publicLadderSports } from "../src/lib/ladders";
import { generateMetadata as tournamentMeta } from "../src/app/tournaments/[id]/layout";
import { generateMetadata as liveMeta } from "../src/app/tournaments/[id]/live/layout";
import { generateMetadata as leagueMeta } from "../src/app/leagues/[id]/layout";
import { generateMetadata as teamLeagueMeta } from "../src/app/team-leagues/[id]/layout";
import { generateMetadata as ladderMeta } from "../src/app/ladders/[id]/layout";

/**
 * The public competition lists (docs/features/tournaments.md#finding-competitions): one venue rule for all four (B111: the
 * team leagues' list skipped it), a `limit`, the per-row queries batched with the same results, the sport chips from one
 * query, the tournaments' format and "entries open" filters, and each detail page's metadata.
 */

vi.setConfig({ testTimeout: 60_000 });

const today = todayISO();
let ownerId: number;
let venueId: number;
let courts: number[];
let n = 0;
const ids = { tournament: 0, doubles: 0, closedEntries: 0, league: 0, league2: 0, teamLeague: 0, teamLeague2: 0, ladder: 0, ladder2: 0 };

function ok<V>(r: { ok: true; value: V } | { ok: false; error: string }): V {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

async function tournament(over: Partial<TournamentInput> = {}) {
  const day = addDays(today, 10 + n++);
  return ok(
    await createTournament(
      { venueId, name: `List Cup ${n}`, sport: "badminton", format: "knockout", teamSize: 1, level: null, entryFee: 15, maxEntries: 8, startsOn: day, endsOn: day, startHour: 9, endHour: 12, courtIds: courts, ...over },
      ownerId
    )
  );
}

/** Every public list, as ids, for the venue under test. */
async function listed(filter: { venueIds?: number[] } = {}) {
  const mine = <X extends { id: number; venueId: number }>(xs: X[]) => xs.filter((x) => x.venueId === venueId).map((x) => x.id).sort((a, b) => a - b);
  return {
    tournaments: mine(await publicTournaments(filter)),
    leagues: mine(await publicLeagues(filter)),
    teamLeagues: mine(await publicTeamLeagues(filter)),
    ladders: mine(await publicLadders(filter)),
  };
}

const setVenue = (sql: string) => getDb().prepare(`UPDATE venues SET ${sql} WHERE id = ?`).run(venueId);
const RESET = "published_at = datetime('now'), suspended_at = NULL, closed_marked_at = NULL, closed_at = NULL, access = 'public', access_listed = 1";

beforeAll(async () => {
  await ensureBootstrapAdmin();
  ownerId = (await listAdmins())[0].id;
  const v = await createVenue({ name: "List Arena", area: "Cheras", address: "1 Jalan Ujian", phone: "0312345670", openHour: 7, closeHour: 23 });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  courts = [];
  for (const name of ["Court A", "Court B"]) {
    const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 10, peakRate: 12 });
    if (!c.ok) throw new Error(c.error);
    courts.push(c.court.id);
  }
  // A league and a ladder of other sports, for the sport chips.
  for (const sport of ["tennis", "squash"] as const) {
    const c = await createCourt({ venueId, name: `${sport} court`, sport, offPeakRate: 10, peakRate: 12 });
    if (!c.ok) throw new Error(c.error);
  }
  ids.tournament = (await tournament()).id;
  ids.doubles = (await tournament({ teamSize: 2 })).id;
  ids.closedEntries = (await tournament({ entriesCloseOn: addDays(today, 5) })).id;
  // Its last day for entries passed, the scheduler not yet run.
  await getDb().prepare("UPDATE tournaments SET entries_close_on = ? WHERE id = ?").run(addDays(today, -1), ids.closedEntries);
  const league = async (sport: "badminton" | "tennis") => {
    const made = await createLeague({ venueId, name: `List League ${++n}`, sport, teamSize: 1, level: null, fee: 20, startsOn: addDays(today, 2) }, ownerId);
    if (!made.ok) throw new Error(made.error);
    return made.value.id;
  };
  ids.league = await league("badminton");
  ids.league2 = await league("tennis");
  const teamLeague = async (courtIds: number[], startsIn: number) =>
    ok(await createTeamLeague({ venueId, name: `List Team League ${++n}`, sport: "badminton", startsOn: addDays(today, startsIn), endsOn: addDays(today, startsIn + 60), courtIds }, ownerId)).id;
  ids.teamLeague = await teamLeague(courts, 100);
  ids.teamLeague2 = await teamLeague([courts[0]], 200);
  ids.ladder = ok(await createLadder({ venueId, name: `List Ladder ${++n}`, sport: "badminton", teamSize: 1, level: null }, ownerId)).id;
  ids.ladder2 = ok(await createLadder({ venueId, name: `List Ladder ${++n}`, sport: "squash", teamSize: 1, level: "intermediate" }, ownerId)).id;
  // A ladder naming courts for its holds: the batched read must keep each ladder's own.
  await getDb().prepare("INSERT INTO ladder_courts (ladder_id, court_id) VALUES (?, ?), (?, ?)").run(ids.ladder, courts[1], ids.ladder, courts[0]);
});

describe("every public competition list follows the one venue rule", () => {
  it("lists them all at a public venue, and on a storefront naming it", async () => {
    const all = await listed();
    expect(all.tournaments).toEqual([ids.tournament, ids.doubles, ids.closedEntries].sort((a, b) => a - b));
    expect(all.leagues).toEqual([ids.league, ids.league2]);
    expect(all.teamLeagues).toEqual([ids.teamLeague, ids.teamLeague2]);
    expect(all.ladders).toEqual([ids.ladder, ids.ladder2]);
    expect(await listed({ venueIds: [venueId] })).toEqual(all);
  });

  it("B111: lists none of them at a private, unpublished, suspended or closed venue, team leagues included", async () => {
    const none = { tournaments: [], leagues: [], teamLeagues: [], ladders: [] };
    for (const state of ["access = 'private'", "published_at = NULL", "suspended_at = datetime('now')", "closed_marked_at = datetime('now')", "closed_at = datetime('now')"]) {
      await setVenue(state);
      expect(await listed(), state).toEqual(none);
      // A storefront names its own venues, and still lists nothing at one of these.
      expect(await listed({ venueIds: [venueId] }), state).toEqual(none);
      await setVenue(RESET);
    }
    // Members only and kept out of lists: not in the public lists; on its own storefront, listed.
    await setVenue("access = 'members', access_listed = 0");
    expect(await listed()).toEqual(none);
    expect((await listed({ venueIds: [venueId] })).teamLeagues).toEqual([ids.teamLeague, ids.teamLeague2]);
    await setVenue(RESET);
  });

  it("B111: a storefront with no venues lists nothing, team leagues included", async () => {
    expect(await publicTeamLeagues({ venueIds: [] })).toEqual([]);
    expect(await publicTournaments({ venueIds: [] })).toEqual([]);
    expect(await publicLeagues({ venueIds: [] })).toEqual([]);
    expect(await publicLadders({ venueIds: [] })).toEqual([]);
    expect(await publicTeamLeagueSports({ venueIds: [] })).toEqual([]);
  });
});

describe("a bounded list, read in a fixed number of queries, with the same results", () => {
  it("takes a limit, the first of the full list in its order; without one it is unchanged", async () => {
    const scope = { venueIds: [venueId] };
    for (const [list, all] of [
      [await publicTournaments({ ...scope, limit: 2 }), await publicTournaments(scope)],
      [await publicLeagues({ ...scope, limit: 1 }), await publicLeagues(scope)],
      [await publicTeamLeagues({ ...scope, limit: 1 }), await publicTeamLeagues(scope)],
      [await publicLadders({ ...scope, limit: 1 }), await publicLadders(scope)],
    ] as { id: number }[][][]) {
      expect(list.map((x) => x.id)).toEqual(all.slice(0, list.length).map((x) => x.id));
      expect(list.length).toBeLessThan(all.length);
    }
  });

  it("gives each competition exactly what reading it alone gives: seasons, courts, nights and counts kept to their own", async () => {
    const scope = { venueIds: [venueId] };
    const leagues = await publicLeagues(scope);
    expect(leagues).toEqual(await Promise.all(leagues.map((x) => leagueById(x.id))));
    expect(leagues.every((x) => x.current?.number === 1)).toBe(true);
    const ladders = await publicLadders(scope);
    expect(ladders).toEqual(await Promise.all(ladders.map((x) => ladderById(x.id))));
    expect(ladders.find((x) => x.id === ids.ladder)!.courtTime.courtIds).toEqual([...courts].sort((a, b) => a - b));
    expect(ladders.find((x) => x.id === ids.ladder2)!.courtTime.courtIds).toEqual([]);
    const teamLeagues = await publicTeamLeagues(scope);
    expect(teamLeagues).toEqual(await Promise.all(teamLeagues.map((x) => teamLeagueById(x.id))));
    expect(teamLeagues.find((x) => x.id === ids.teamLeague2)!.courts.map((c) => c.id)).toEqual([courts[0]]);
    expect(teamLeagues[0].area).toBe("Cheras");
    const tournaments = await publicTournaments(scope);
    expect(tournaments).toEqual(await Promise.all(tournaments.map((x) => tournamentById(x.id))));
  });

  it("reads the box leagues, ladders and team leagues in the same few queries however many there are", async () => {
    const db = getDb();
    const spy = vi.spyOn(db, "prepare");
    try {
      for (const [read, most] of [
        [() => publicLeagues(), 2],
        [() => publicLadders(), 3],
        [() => publicTeamLeagues(), 4],
      ] as [() => Promise<unknown[]>, number][]) {
        spy.mockClear();
        const rows = await read();
        expect(rows.length).toBeGreaterThan(1);
        expect(spy.mock.calls.length).toBeLessThanOrEqual(most);
      }
    } finally {
      spy.mockRestore();
    }
  });

  it("gives the sport chips from one query: every sport the list has, whatever sport is chosen", async () => {
    const scope = { venueIds: [venueId] };
    expect(await publicLeagueSports(scope)).toEqual(["badminton", "tennis"]);
    expect(await publicLadderSports(scope)).toEqual(["badminton", "squash"]);
    expect(await publicTeamLeagueSports(scope)).toEqual(["badminton"]);
    expect(await publicTournamentSports(scope)).toEqual(["badminton"]);
    const everywhere = new Set((await publicLadders()).map((x) => x.sport));
    expect(new Set(await publicLadderSports())).toEqual(everywhere);
  });
});

describe("the tournaments list's filters", () => {
  it("narrows by singles, doubles or teams", async () => {
    const scope = { venueIds: [venueId] };
    expect((await publicTournaments({ ...scope, entryKind: "pair" })).map((x) => x.id)).toEqual([ids.doubles]);
    expect((await publicTournaments({ ...scope, entryKind: "player" })).map((x) => x.id).sort()).toEqual([ids.tournament, ids.closedEntries].sort());
    expect(await publicTournaments({ ...scope, entryKind: "team" })).toEqual([]);
  });

  it("with entries open, leaves out one whose last day for entries has passed (display only: entering checks again)", async () => {
    const open = (await publicTournaments({ venueIds: [venueId], open: true })).map((x) => x.id);
    expect(open).toContain(ids.tournament);
    expect(open).not.toContain(ids.closedEntries);
    await getDb().prepare("UPDATE tournaments SET status = 'closed' WHERE id = ?").run(ids.doubles);
    expect((await publicTournaments({ venueIds: [venueId], open: true })).map((x) => x.id)).not.toContain(ids.doubles);
    await getDb().prepare("UPDATE tournaments SET status = 'open' WHERE id = ?").run(ids.doubles);
  });
});

describe("a competition page's metadata (decision D3)", () => {
  const params = (id: number | string) => ({ params: Promise.resolve({ id: String(id) }) });

  it("names the competition, describes it from public fields and gives its canonical address, no entrant and no structured data", async () => {
    const made = await registerUser({ name: "Zulaikha Entrant", email: "zulaikha@lists.test", phone: "0139900001", password: "a long enough password" });
    if (!made.ok) throw new Error(made.error);
    ok(await enter(made.user, ids.tournament));
    const meta = await tournamentMeta(params(ids.tournament));
    const name = (await tournamentById(ids.tournament))!.name;
    expect(meta.title).toContain(name);
    expect(meta.description).toContain("List Arena");
    expect(meta.description).toContain("Cheras");
    expect(meta.description).not.toMatch(/\d{4}-\d{2}-\d{2}/);
    expect(meta.alternates?.canonical).toBe(`https://book.example.my/tournaments/${ids.tournament}`);
    expect(meta.robots).toBeUndefined();
    expect(JSON.stringify(meta)).not.toContain("Zulaikha");
    expect(JSON.stringify(meta)).not.toContain("ld+json");
    expect((await liveMeta(params(ids.tournament))).alternates?.canonical).toBe(`https://book.example.my/tournaments/${ids.tournament}/live`);
    for (const [read, id, path] of [
      [leagueMeta, ids.league, "leagues"],
      [teamLeagueMeta, ids.teamLeague, "team-leagues"],
      [ladderMeta, ids.ladder, "ladders"],
    ] as const) {
      const m = await read(params(id));
      expect(m.alternates?.canonical).toBe(`https://book.example.my/${path}/${id}`);
      expect(typeof m.title === "string" && m.title.includes("List")).toBe(true);
      expect(m.description).toContain("List Arena");
    }
  });

  it("names nothing and is not indexed where the visitor would find nothing: unknown, called off, a private venue", async () => {
    const hidden = { robots: { index: false, follow: false } };
    expect(await tournamentMeta(params(999999))).toEqual(hidden);
    expect(await tournamentMeta(params("abc"))).toEqual(hidden);
    await setVenue("access = 'private'");
    for (const m of [await tournamentMeta(params(ids.tournament)), await leagueMeta(params(ids.league)), await teamLeagueMeta(params(ids.teamLeague)), await ladderMeta(params(ids.ladder))])
      expect(m).toEqual(hidden);
    await setVenue(RESET);
    await getDb().prepare("UPDATE tournaments SET status = 'cancelled' WHERE id = ?").run(ids.closedEntries);
    expect(await tournamentMeta(params(ids.closedEntries))).toEqual(hidden);
  });

  it("is named but not indexed at a venue kept out of public lists", async () => {
    await setVenue("access = 'members', access_listed = 0");
    const meta = await leagueMeta(params(ids.league));
    expect(meta.title).toBeTruthy();
    expect(meta.robots).toEqual({ index: false, follow: false });
    await setVenue(RESET);
  });
});
