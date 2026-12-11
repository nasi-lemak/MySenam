import { appendFileSync } from "fs";
import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { accountAgenda } from "../src/lib/agenda-reads";
import { registerUser, type User } from "../src/lib/auth";
import { guardianEntrant, isEntrantRefusal, type Entrant } from "../src/lib/competition-entrants";
import { getDb } from "../src/lib/db";
import { answer, attachBooking, challenge, createLadder, join as joinLadder, joinAs as joinLadderAs } from "../src/lib/ladders";
import { createLeague, join as joinLeague, joinAs as joinLeagueAs, reportResult as reportLeague, startSeason } from "../src/lib/leagues";
import { addManaged } from "../src/lib/managed-people";
import { reportResult as reportTournament } from "../src/lib/match-reports";
import { myMatches, type MyMatch } from "../src/lib/my-matches";
import { acceptInvite, createInvite, revokeGuardianship } from "../src/lib/participants";
import { playDashboard } from "../src/lib/play-dashboard";
import { saveProfile } from "../src/lib/player-profiles";
import { authorise } from "../src/lib/public-name-consents";
import { createBooking, createCourt, createVenue, listUserBookings } from "../src/lib/store";
import { createTeamLeague, enterTeam, generateFixtures, teamLeagueDetail } from "../src/lib/team-leagues";
import { acceptInvitation, createInviteLink, createTeam, teamView } from "../src/lib/teams";
import { addDays, todayISO } from "../src/lib/time";
import { createTournament, enter, enterAs, makeDraw, tournamentDetail, type TournamentInput } from "../src/lib/tournaments";
import { myMatchesByDetail } from "./helpers/my-matches-by-detail";

/**
 * *Your matches* read together (lib/my-matches.ts; B145): the same answer each competition's own detail gives
 * (tests/helpers/my-matches-by-detail.ts, the reading it replaced) for an account with something of every kind open,
 * its own, its children's and a pair's it partners; a child named in full to a guardian who acts for them and nobody
 * else; and each kind of competition read in the same number of queries however many the account plays in.
 *
 * `MY_MATCHES_MEASURE=1` also times *Your matches*, Play and the agenda for accounts in one, ten and fifty competitions
 * of each kind, before (each competition's detail) and now, and gives the table recorded in docs/features/tournaments.md
 * (*What Your matches reads, measured*). It is a lab measurement, not part of the ordinary run.
 */

vi.setConfig({ testTimeout: 600_000 });

const MEASURE = process.env.MY_MATCHES_MEASURE === "1";

let ownerId: number;
let venueId: number;
let courts: number[];
let n = 0;
const today = todayISO();
const accounts: User[] = [];

async function adult(name: string): Promise<User> {
  n++;
  const made = await registerUser({ name, email: `mmr${n}@reads.test`, phone: `01379${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET phone_verified_at = datetime('now'), verified_phone = phone WHERE id = ?").run(made.user.id);
  await saveProfile(made.user.id, { adult: true });
  accounts.push(made.user);
  return made.user;
}

async function child(of: User, name: string): Promise<number> {
  const made = await addManaged(of.id, { displayName: name, relationship: "parent", authority: true }, of.name);
  if (!made.ok) throw new Error(made.error);
  return made.person.id;
}

async function asGuardian(of: User, participantId: number): Promise<Entrant> {
  const e = await guardianEntrant(of, participantId);
  if (isEntrantRefusal(e)) throw new Error(e.error);
  return e;
}

/** A knockout of two, drawn: the one match between `a` and `b` (an account, or a child entered by a guardian). */
async function tournamentOf(a: User | Entrant, b: User | Entrant, opts: { startsIn?: number; resultsBy?: "players" | "staff" } = {}) {
  const day = addDays(today, Math.max(1, opts.startsIn ?? 3));
  const t = await createTournament(
    { venueId, name: `Reads Open ${++n}`, sport: "badminton", format: "knockout", teamSize: 1, level: null, entryFee: 0, maxEntries: 8, startsOn: day, endsOn: day, startHour: 9, endHour: 21, courtIds: courts, resultsBy: opts.resultsBy ?? "staff" } as TournamentInput,
    ownerId
  );
  if (!t.ok) throw new Error(t.error);
  for (const side of [a, b]) {
    const done = "kind" in side ? await enterAs(side, t.value.id) : await enter(side, t.value.id);
    if (!done.ok) throw new Error(done.error);
  }
  expect(await makeDraw(t.value.id, () => 0.3)).toMatchObject({ ok: true });
  // Under way: its matches today, which the players may report.
  if (opts.startsIn === 0) await getDb().prepare("UPDATE tournament_matches SET date = ? WHERE tournament_id = ?").run(today, t.value.id);
  const d = (await tournamentDetail(t.value.id))!;
  return { id: t.value.id, match: d.matches.find((m) => m.a !== null && m.b !== null)!, entries: d.entries };
}

/** A box league of these players (accounts, or children entered by a guardian), its season under way. */
async function leagueOf(players: (User | Entrant)[]) {
  const made = await createLeague({ venueId, name: `Reads Box ${++n}`, sport: "badminton", teamSize: 1, level: null, fee: 0, startsOn: addDays(today, 1) }, ownerId);
  if (!made.ok) throw new Error(made.error);
  const ids: number[] = [];
  for (const p of players) {
    const j = "kind" in p ? await joinLeagueAs(p, made.value.id) : await joinLeague(p, made.value.id);
    if (!j.ok) throw new Error(j.error);
    ids.push(j.value.id);
  }
  const s = await startSeason(made.value.id, { startsOn: today }, today);
  if (!s.ok) throw new Error(s.error);
  return { id: made.value.id, places: ids, matches: s.value.matches };
}

/** A ladder of two, `low` (second) challenging `top`, on an adult or a junior ladder; accepted (at an agreed time unless `noTime`) unless `pending`. */
async function ladderOf(top: User | Entrant, low: User | Entrant, by: { top: User; low: User }, opts: { juniors?: boolean; pending?: boolean; noTime?: boolean } = {}) {
  const l = await createLadder({ venueId, name: `Reads Ladder ${++n}`, sport: "badminton", teamSize: 1, level: null, ...(opts.juniors ? { audience: "juniors" as const } : {}) }, ownerId);
  if (!l.ok) throw new Error(l.error);
  const place = async (p: User | Entrant) => {
    const j = "kind" in p ? await joinLadderAs(p, l.value.id) : await joinLadder(p, l.value.id, { adult: true });
    if (!j.ok) throw new Error(j.error);
    return j.value.playerId;
  };
  const a = await place(top);
  const b = await place(low);
  const c = await challenge(by.low.id, l.value.id, b, a, opts.pending || opts.noTime ? {} : { onDate: addDays(today, 5), minute: 19 * 60 });
  if (!c.ok) throw new Error(c.error);
  // One guardian on both sides (two children of theirs) answers for neither: accepted as the venue would.
  if (!opts.pending && by.top.id === by.low.id) await getDb().prepare("UPDATE ladder_challenges SET status = 'accepted', agreed_on = proposed_on, agreed_min = proposed_min WHERE id = ?").run(c.value.id);
  else if (!opts.pending) {
    const accepted = await answer(by.top.id, c.value.id, { accept: true });
    if (!accepted.ok) throw new Error(accepted.error);
  }
  return { id: l.value.id, challengeId: c.value.id, top: a, low: b };
}

/** A team of `captain` and `members` (an account, or a child put on by `members`' guardian). */
async function teamOf(captain: User, name: string, members: { who: User; participantId?: number }[]) {
  const team = await createTeam(captain.id, { name, sport: "badminton" });
  if (!team.ok) throw new Error(team.error);
  for (const m of members) {
    const link = await createInviteLink(captain.id, team.value.id);
    if (!link.ok) throw new Error(link.error);
    const done = await acceptInvitation(m.who, new URL(link.value.link).searchParams.get("token"), m.participantId ? { participantId: m.participantId } : {});
    if (!done.ok) throw new Error(done.error);
  }
  return { id: team.value.id, captain };
}

/** A league of these two teams with its fixtures: two nights, from `startsIn` days on. */
async function teamLeagueOf(teams: { id: number; captain: User }[], startsIn = 20) {
  const startsOn = addDays(today, startsIn);
  const tl = await createTeamLeague({ venueId, name: `Reads Teams ${++n}`, sport: "badminton", startsOn, endsOn: addDays(startsOn, 100), courtIds: courts }, ownerId);
  if (!tl.ok) throw new Error(tl.error);
  for (const t of teams) {
    const roster = (await teamView(t.id, t.captain.id))!.roster!.map((m) => m.id);
    const entered = await enterTeam(t.captain.id, tl.value.id, { teamId: t.id, memberIds: roster });
    if (!entered.ok) throw new Error(entered.error);
  }
  expect(await generateFixtures(tl.value.id, [0, 1].map((i) => ({ date: addDays(startsOn, i * 7), startMin: 19 * 60 })))).toMatchObject({ ok: true });
  return { id: tl.value.id, fixtures: (await teamLeagueDetail(tl.value.id))!.fixtures };
}

async function queries<T>(read: () => Promise<T>): Promise<{ value: T; queries: number; ms: number }> {
  const spy = vi.spyOn(getDb(), "prepare");
  const started = performance.now();
  try {
    const value = await read();
    return { value, queries: spy.mock.calls.length, ms: performance.now() - started };
  } finally {
    spy.mockRestore();
  }
}

beforeAll(async () => {
  await ensureBootstrapAdmin();
  ownerId = (await listAdmins())[0].id;
  const v = await createVenue({ name: "Arena Bacaan", area: "PJ", address: "x", phone: "0391110045" });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  courts = [];
  for (const name of ["Court 1", "Court 2"]) {
    const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 30 });
    if (!c.ok) throw new Error("court");
    courts.push(c.court.id);
  }
});

describe("Your matches, read together (B145)", () => {
  let mum: User;
  let dad: User;
  let kid: number;
  let kid2: number;
  let otherKid: number;
  let otherMum: User;

  it("gives every account the answer each competition's own detail gives: other side, what waits, time and court", async () => {
    mum = await adult("Mum Reads");
    dad = await adult("Dad Reads");
    kid = await child(mum, "Aina Lee Rahman");
    kid2 = await child(mum, "Bilal Lee Rahman");
    // Dad is the children's second guardian.
    for (const k of [kid, kid2]) {
      const { code } = (await createInvite(mum, k, "guardian")) as { code: string };
      expect(await acceptInvite(dad, { code, relationship: "parent", authority: true })).toMatchObject({ ok: true });
    }
    otherMum = await adult("Other Mum");
    otherKid = await child(otherMum, "Zara Amani Yusof");
    const rivals = [await adult("Rival One"), await adult("Rival Two"), await adult("Rival Three"), await adult("Rival Four")];

    // Tournaments: results by the players, reported by the other side (to confirm), by mum (waiting), disputed, and played today (to report).
    const confirmT = await tournamentOf(mum, rivals[0], { resultsBy: "players", startsIn: 0 });
    // The one reporting says they won, their own points first.
    const won = async (t: { id: number; match: { id: number } }, by: User) => {
      const e = (await getDb().prepare("SELECT id FROM tournament_entries WHERE tournament_id = ? AND user_id = ?").get(t.id, by.id)) as { id: number };
      expect(await reportTournament(by.id, t.match.id, { winner: e.id, score: "21-10, 21-12" })).toMatchObject({ ok: true });
    };
    await won(confirmT, rivals[0]);
    const waitT = await tournamentOf(mum, rivals[1], { resultsBy: "players", startsIn: 0 });
    await won(waitT, mum);
    const disputeT = await tournamentOf(rivals[2], mum, { resultsBy: "players", startsIn: 0 });
    await won(disputeT, rivals[2]);
    await getDb().prepare("UPDATE tournament_reports SET status = 'disputed', dispute_note = 'no' WHERE match_id = ?").run(disputeT.match.id);
    await tournamentOf(mum, rivals[3], { resultsBy: "players", startsIn: 0 });
    // The children's: Aina against another family's child (shortened to them, and she to that family), and against Zara once Zara's
    // full name is authorised for that event (entered by dad); Aina against her brother (the venue's to settle: listed for neither).
    // Dad also put Aina in a box league and on a team.
    await tournamentOf(await asGuardian(mum, kid), await asGuardian(otherMum, otherKid), { startsIn: 6 });
    const named = await tournamentOf(await asGuardian(dad, kid), await asGuardian(otherMum, otherKid), { startsIn: 7 });
    expect(await authorise(otherMum, { participantId: otherKid, scope: "event", kind: "tournament", eventId: named.id, confirm: true })).toMatchObject({ ok: true });
    await tournamentOf(await asGuardian(mum, kid), await asGuardian(mum, kid2), { startsIn: 8 });

    // Box leagues: mum's place with matches to arrange, one reported by the other side, one by her, one disputed; Aina's place.
    const box = await leagueOf([mum, rivals[0], rivals[1], rivals[2]]);
    const vs = (other: number) => box.matches.find((m) => [m.a, m.b].includes(box.places[0]) && [m.a, m.b].includes(other))!;
    expect(await reportLeague(rivals[0].id, vs(box.places[1]).id, { winner: box.places[1], score: "21-15, 21-18" })).toMatchObject({ ok: true });
    expect(await reportLeague(mum.id, vs(box.places[2]).id, { winner: box.places[0], score: "21-15, 21-18" })).toMatchObject({ ok: true });
    await getDb().prepare("UPDATE league_matches SET status = 'disputed', reported_by = ?, reported_at = '2026-03-01 17:30:00' WHERE id = ?").run(box.places[3], vs(box.places[3]).id);
    await leagueOf([await asGuardian(dad, kid), await asGuardian(otherMum, otherKid), rivals[3]]);

    // Ladders: a challenge for mum to answer, one accepted at an agreed time, one accepted with none (to arrange), one reported by
    // the other side; a junior ladder where Aina challenges her brother (both mum's) with Zara on it too; and a pair's place mum
    // partners, with a challenge open (which the holder answers).
    await ladderOf(mum, rivals[0], { top: mum, low: rivals[0] }, { pending: true });
    // Accepted at an agreed time, with a booking of mum's attached: shown at the booking's day, time and court.
    const booked = await ladderOf(rivals[1], mum, { top: rivals[1], low: mum });
    const booking = await createBooking({ courtId: courts[1], date: addDays(today, 6), hours: [18], name: mum.name, phone: mum.phone, userId: mum.id });
    if (!booking.ok) throw new Error(JSON.stringify(booking));
    expect(await attachBooking(mum.id, booked.challengeId, booking.booking.code)).toMatchObject({ ok: true });
    await ladderOf(rivals[2], mum, { top: rivals[2], low: mum });
    await ladderOf(rivals[3], mum, { top: rivals[3], low: mum }, { noTime: true });
    const reported = await ladderOf(rivals[2], mum, { top: rivals[2], low: mum });
    await getDb().prepare("UPDATE ladder_challenges SET status = 'reported', reported_by = ?, reported_at = '2026-03-01 17:30:00', winner = ?, score = '21-10, 21-12' WHERE id = ?").run(reported.top, reported.top, reported.challengeId);
    const juniors = await ladderOf(await asGuardian(mum, kid2), await asGuardian(mum, kid), { top: mum, low: mum }, { juniors: true });
    const zaraPlace = await joinLadderAs(await asGuardian(otherMum, otherKid), juniors.id);
    if (!zaraPlace.ok) throw new Error(zaraPlace.error);
    const pairs = await createLadder({ venueId, name: `Reads Pairs ${++n}`, sport: "badminton", teamSize: 2, level: null }, ownerId);
    if (!pairs.ok) throw new Error(pairs.error);
    const holder = await adult("Pair Holder");
    const held = await joinLadder(holder, pairs.value.id, { adult: true, partnerName: mum.name });
    const pairRival = await joinLadder(rivals[3], pairs.value.id, { adult: true, partnerName: "Somebody Else" });
    if (!held.ok || !pairRival.ok) throw new Error("pairs");
    await getDb()
      .prepare(`INSERT INTO entry_partners (ladder_player_id, invited_by, token_hash, email_hash, expires_at, accepted_at, user_id) VALUES (?, ?, 'tok-reads', 'x', datetime('now', '+14 days'), datetime('now'), ?)`)
      .run(held.value.playerId, holder.id, mum.id);
    expect(await challenge(rivals[3].id, pairs.value.id, pairRival.value.playerId, held.value.playerId)).toMatchObject({ ok: true });

    // Leagues of teams: mum captains a team (a fixture reported by the other side, one to come); Aina is on a team mum put her on.
    const mine = await teamOf(mum, "Mum Smashers", [{ who: rivals[0] }]);
    const theirs = await teamOf(rivals[1], "Rival Rackets", [{ who: rivals[2] }]);
    const tl = await teamLeagueOf([mine, theirs]);
    const first = tl.fixtures[0];
    const rivalSide = first.home.name === "Rival Rackets" ? first.home.id : first.away.id;
    await getDb().prepare("UPDATE team_fixtures SET status = 'reported', reported_by = ?, reported_at = '2026-03-01 17:30:00' WHERE id = ?").run(rivalSide, first.id);
    const again = (await teamLeagueOf([mine, theirs], 40)).fixtures[0];
    await getDb().prepare("UPDATE team_fixtures SET status = 'disputed', reported_by = ?, reported_at = now() WHERE id = ?").run(rivalSide === first.home.id ? again.home.id : again.away.id, again.id);
    const kidsTeam = await teamOf(rivals[3], "Junior Shuttlers", [{ who: dad, participantId: kid }]);
    const otherTeam = await teamOf(otherMum, "Other Shuttlers", [{ who: rivals[0] }]);
    await teamLeagueOf([kidsTeam, otherTeam], 25);

    const mumsList = await myMatches(mum.id);
    expect(new Set(mumsList.map((m) => m.kind))).toEqual(new Set(["tournament", "league", "ladder", "team_league"]));
    expect(new Set(mumsList.map((m) => m.action.kind))).toEqual(new Set(["confirm", "waiting", "disputed", "report", "play", "arrange", "respond"]));
    // Every account in the fixture: the same list, item for item, as each competition's own detail gives.
    for (const who of accounts) expect(await myMatches(who.id)).toEqual(await myMatchesByDetail(who.id));
  });

  it("names a child in full to the guardian who entered them, and as the public sees them to everybody else", async () => {
    const mums = await myMatches(mum.id);
    // Aina's own matches carry her name, to the guardian who entered her; her opponent Zara is shortened. Her team's fixture is
    // mum's too though dad put her on the team: a child's team place is the child's, and every guardian acting for her now sees it
    // (S41, ADR 0102).
    const aina = (list: MyMatch[]) => list.filter((m) => m.forName === "Aina Lee Rahman");
    expect(aina(mums).map((m) => [m.kind, m.opponent]).sort()).toEqual([
      ["ladder", "Bilal L."],
      ["team_league", "Other Shuttlers"],
      ["tournament", "Zara A."],
    ]);
    // Her ladder challenge against her brother is listed for each of them, the other shortened, as before the reads were batched
    // (B149, known limitations: a tournament match between them is listed for neither, as the venue's to settle).
    expect(mums.filter((m) => m.kind === "ladder" && m.forName !== null).map((m) => [m.forName, m.opponent]).sort()).toEqual([
      ["Aina Lee Rahman", "Bilal L."],
      ["Bilal Lee Rahman", "Aina L."],
    ]);
    // Dad's: Zara in full where her guardian authorised it for that event; the league and the team he put Aina in.
    const dads = aina(await myMatches(dad.id));
    expect(dads.map((m) => [m.kind, m.opponent]).sort()).toEqual([
      ["league", "Rival Four"],
      ["league", "Zara A."],
      ["team_league", "Other Shuttlers"],
      ["tournament", "Zara Amani Yusof"],
    ]);
    // The other family: Aina shortened, never her full name.
    const others = await myMatches(otherMum.id);
    expect(others.filter((m) => m.forName === "Zara Amani Yusof").map((m) => m.opponent)).toEqual(expect.arrayContaining(["Aina L."]));
    expect(JSON.stringify(others)).not.toContain("Aina Lee");
    expect(JSON.stringify(others)).not.toContain("Bilal");
  });

  it("gives a former guardian, and anybody else, none of a child's matches", async () => {
    const before = (await myMatches(dad.id)).filter((m) => m.forName !== null);
    expect(before.length).toBeGreaterThan(0);
    const g = (await getDb().prepare("SELECT id FROM participant_guardians WHERE participant_id = ? AND user_id = ?").get(kid, dad.id)) as { id: number };
    expect(await revokeGuardianship(g.id, { userId: dad.id, name: dad.name }, "Moved away")).toMatchObject({ ok: true });
    const after = await myMatches(dad.id);
    expect(after).toEqual(await myMatchesByDetail(dad.id));
    expect(JSON.stringify(after)).not.toContain("Aina Lee");
    expect(after).toEqual([]);
    // Mum still acts for both.
    expect((await myMatches(mum.id)).some((m) => m.forName === "Aina Lee Rahman")).toBe(true);
    const stranger = await adult("Not Playing");
    expect(await myMatches(stranger.id)).toEqual([]);
    expect(JSON.stringify((await playDashboard(stranger.id)).items)).not.toContain("Aina");
  });
});

/** An account in `k` competitions of one kind, each with one match of its open; more added on each call. */
function growing(kind: "tournament" | "league" | "ladder" | "team_league") {
  let player: User | null = null;
  let count = 0;
  let team: { id: number; captain: User } | null = null;
  let rivalTeam: { id: number; captain: User } | null = null;
  return {
    get player() {
      return player!;
    },
    async to(k: number) {
      player ??= await adult(`Busy ${kind}`);
      if (kind === "team_league" && !team) {
        team = await teamOf(player, `Busy Team ${++n}`, [{ who: await adult("Busy Mate") }]);
        rivalTeam = await teamOf(await adult("Busy Rival Captain"), `Busy Rival ${++n}`, [{ who: await adult("Busy Rival Mate") }]);
      }
      for (; count < k; count++) {
        const rival = kind === "team_league" ? null : await adult(`Busy Rival ${count}`);
        if (kind === "tournament") await tournamentOf(player, rival!, { resultsBy: "players", startsIn: count % 5 });
        else if (kind === "league") await leagueOf([player, rival!, await adult(`Busy Third ${count}`)]);
        else if (kind === "ladder") await ladderOf(rival!, player, { top: rival!, low: player });
        else await teamLeagueOf([team!, rivalTeam!], 20 + count);
      }
    },
  };
}

describe("reads that do not grow with the competitions an account plays in (B145)", () => {
  const sizes = MEASURE ? [1, 10, 50] : [1, 4];

  it("reads Your matches, Play and the agenda in the same number of queries for each kind, however many competitions", async () => {
    const rows: string[] = [];
    const engine = process.env.TEST_DATABASE_URL ? "PostgreSQL" : "PGlite";
    for (const kind of ["tournament", "league", "ladder", "team_league"] as const) {
      const g = growing(kind);
      const counts: number[] = [];
      for (const k of sizes) {
        await g.to(k);
        const id = g.player.id;
        const bookings = await listUserBookings(id);
        const list = await queries(() => myMatches(id));
        // One match of each competition, two in a box of three.
        expect(list.value.length).toBe(kind === "league" ? 2 * k : k);
        expect(list.value).toEqual(await myMatchesByDetail(id));
        counts.push(list.queries);
        if (MEASURE) {
          const time = async (read: () => Promise<unknown>) => {
            await read();
            const runs: { queries: number; ms: number }[] = [];
            for (let i = 0; i < 5; i++) runs.push(await queries(read));
            const ms = runs.map((r) => r.ms).sort((a, b) => a - b)[2];
            return `${runs[0].queries} q, ${ms.toFixed(1)} ms`;
          };
          rows.push(
            `| ${engine} | ${kind} | ${k} | ${await time(() => myMatchesByDetail(id))} | ${await time(() => myMatches(id))} | ${await time(() => playDashboard(id))} | ${await time(() => accountAgenda(id, bookings))} |`
          );
        }
      }
      // Not one query more for the tenth or the fiftieth competition than for the first.
      expect({ kind, counts }).toEqual({ kind, counts: counts.map(() => counts[0]) });
    }
    // Written where `MY_MATCHES_MEASURE_OUT` says (the runner keeps a passing test's console to itself), else to the console.
    const table = ["| Engine | Kind | Competitions | Before: each detail | Your matches | Play | Agenda |", "|---|---|---|---|---|---|---|", ...rows].join("\n");
    if (MEASURE && process.env.MY_MATCHES_MEASURE_OUT) appendFileSync(process.env.MY_MATCHES_MEASURE_OUT, `${table}\n`);
    else if (MEASURE) console.log(table);
  });
});
