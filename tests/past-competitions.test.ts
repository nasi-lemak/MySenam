import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

import { NextRequest } from "next/server";
import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { guardianEntrant, isEntrantRefusal } from "../src/lib/competition-entrants";
import { getDb } from "../src/lib/db";
import { addManaged } from "../src/lib/managed-people";
import { saveProfile } from "../src/lib/player-profiles";
import { createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { cancelTournament, createTournament, enter, enterAs, makeDraw, recordResult, tournamentDetail, withdraw, type TournamentInput } from "../src/lib/tournaments";
import { confirmResult, createLeague, endSeason, join as joinLeague, leagueDetail, reportResult, startSeason } from "../src/lib/leagues";
import { acceptInvitation, createInviteLink, createTeam, leaveTeam, removeMember, teamHistory, teamHousekeeping, teamView } from "../src/lib/teams";
import { closeTeamLeague, createTeamLeague, enterTeam, generateFixtures } from "../src/lib/team-leagues";
import { myMatches } from "../src/lib/my-matches";
import { pastCompetitions } from "../src/lib/past-competitions";
import { answer, challenge, confirm, createLadder, endSeason as endLadderSeason, join as joinLadder, leave, report } from "../src/lib/ladders";
import * as route from "../src/app/api/my/competitions/route";

/**
 * "Past competitions" (lib/past-competitions.ts): the tournaments, box-league and ladder seasons and team leagues an account played in,
 * or entered somebody it acts for in, once they are over, the latest first, each with where it finished as the event's own
 * page ranks it, the matches won and lost, and its results page; a child's under the child's name, to the guardian alone.
 */

vi.setConfig({ testTimeout: 60_000 });

let ownerId: number;
let venueId: number;
let courts: number[];
let n = 0;
const today = todayISO();

async function adult(name: string): Promise<User> {
  n++;
  const made = await registerUser({ name, email: `pc${n}@past.test`, phone: `01375${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET phone_verified_at = datetime('now'), verified_phone = phone WHERE id = ?").run(made.user.id);
  await saveProfile(made.user.id, { adult: true });
  return made.user;
}

async function tournament(name: string, extra: Partial<TournamentInput> = {}) {
  const day = addDays(today, 3);
  const t = await createTournament(
    { venueId, name, sport: "badminton", format: "knockout", teamSize: 1, level: null, entryFee: 0, maxEntries: 8, startsOn: day, endsOn: day, startHour: 9, endHour: 21, courtIds: courts, ...extra } as TournamentInput,
    ownerId
  );
  if (!t.ok) throw new Error(t.error);
  return t.value.id;
}

/** Every match that can be played now, the side named first winning. */
async function playOut(id: number) {
  for (let guard = 0; guard < 50; guard++) {
    const d = (await tournamentDetail(id))!;
    const next = d.matches.find((m) => m.status === "scheduled" && m.a !== null && m.b !== null && m.winner === null);
    if (!next) return d;
    const r = await recordResult(next.id, { winner: next.a!, score: "21-10, 21-12" });
    if (!r.ok) throw new Error(r.error);
  }
  throw new Error("never finished");
}

beforeAll(async () => {
  await ensureBootstrapAdmin();
  ownerId = (await listAdmins())[0].id;
  const v = await createVenue({ name: "Arena Lama", area: "PJ", address: "x", phone: "0391110004" });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  courts = [];
  for (const name of ["Court 1", "Court 2"]) {
    const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 30 });
    if (!c.ok) throw new Error("court");
    courts.push(c.court.id);
  }
});

describe("past competitions", () => {
  it("lists a finished knockout with each side's place and record, a guardian's child under her name to the guardian alone", async () => {
    const id = await tournament("Junior Open");
    const mum = await adult("Puan Salmah");
    const kid = await addManaged(mum.id, { displayName: "Nur Iman", relationship: "parent", authority: true }, mum.name);
    if (!kid.ok) throw new Error(kid.error);
    const entrant = await guardianEntrant(mum, kid.person.id);
    if (isEntrantRefusal(entrant)) throw new Error(entrant.error);
    const others = [await adult("Open Two"), await adult("Open Three"), await adult("Open Four")];
    expect(await enterAs(entrant, id)).toMatchObject({ ok: true });
    for (const o of others) expect(await enter(o, id)).toMatchObject({ ok: true });
    expect(await makeDraw(id, () => 0.4)).toMatchObject({ ok: true });
    // Nothing is past while it is being played: it is in *Your matches*.
    expect(await pastCompetitions(mum.id)).toEqual([]);
    expect((await myMatches(mum.id)).length).toBeGreaterThan(0);
    const d = await playOut(id);
    expect(d.status).toBe("finished");
    const winnerEntry = d.placings!.find((p) => p.place === 1)!.entryId;

    const people = [mum, ...others];
    const lines = await Promise.all(people.map(async (p) => (await pastCompetitions(p.id)).filter((c) => c.kind === "tournament")));
    for (const l of lines) expect(l).toHaveLength(1);
    const hers = lines[0][0];
    expect(hers).toMatchObject({ kind: "tournament", event: "Junior Open", venueName: "Arena Lama", forName: "Nur Iman", asPartner: false, link: `/tournaments/${id}` });
    expect(lines.slice(1).every((l) => l[0].forName === null)).toBe(true);
    // One winner, one runner-up, two out in the semi-finals: the places the bracket's own page gives.
    const places = lines.map((l) => (l[0].outcome.kind === "place" ? l[0].outcome.place : 0)).sort();
    expect(places).toEqual([1, 2, 3, 3]);
    for (const l of lines) expect(l[0].outcome).toMatchObject({ of: 4 });
    const champion = lines.find((l) => l[0].outcome.kind === "place" && l[0].outcome.place === 1)![0];
    expect(champion.record).toEqual({ won: 2, drawn: 0, lost: 0 });
    expect(d.entries.find((e) => e.id === winnerEntry)).toBeTruthy();
    // The other side is never named, nor anybody's child to anybody else.
    for (const l of lines.slice(1)) expect(JSON.stringify(l)).not.toContain("Nur Iman");
  });

  it("says who withdrew and what was called off, and leaves out a place on a waiting list that never got in", async () => {
    const id = await tournament("Called Cup", { maxEntries: 2 });
    const [a, b, c] = [await adult("Call One"), await adult("Call Two"), await adult("Call Three")];
    const ea = await enter(a, id);
    expect(await enter(b, id)).toMatchObject({ ok: true });
    expect(await enter(c, id)).toMatchObject({ ok: true, value: { status: "waitlisted" } });
    if (!ea.ok) throw new Error(ea.error);
    // A withdraws before the draw; C comes in from the waiting list. Then the organiser calls it off.
    expect((await withdraw(ea.value.id)).ok).toBe(true);
    expect((await cancelTournament(id)).ok).toBe(true);
    expect((await pastCompetitions(a.id)).find((x) => x.link === `/tournaments/${id}`)).toMatchObject({ outcome: { kind: "called_off" }, record: null });
    expect((await pastCompetitions(b.id)).find((x) => x.link === `/tournaments/${id}`)).toMatchObject({ outcome: { kind: "called_off" } });

    const kept = await tournament("Kept Cup");
    const [d, e, f] = [await adult("Kept One"), await adult("Kept Two"), await adult("Kept Three")];
    const ed = await enter(d, kept);
    if (!ed.ok) throw new Error(ed.error);
    for (const p of [e, f]) expect(await enter(p, kept)).toMatchObject({ ok: true });
    expect((await withdraw(ed.value.id)).ok).toBe(true);
    expect(await makeDraw(kept, () => 0.2)).toMatchObject({ ok: true });
    await playOut(kept);
    expect((await pastCompetitions(d.id)).find((x) => x.link === `/tournaments/${kept}`)).toMatchObject({ outcome: { kind: "withdrew" } });
    const waiting = await tournament("Full Cup", { maxEntries: 2 });
    const [g, h, w] = [await adult("Full One"), await adult("Full Two"), await adult("Full Wait")];
    for (const p of [g, h]) expect(await enter(p, waiting)).toMatchObject({ ok: true });
    expect(await enter(w, waiting)).toMatchObject({ ok: true, value: { status: "waitlisted" } });
    expect(await makeDraw(waiting, () => 0.1)).toMatchObject({ ok: true });
    await playOut(waiting);
    expect((await pastCompetitions(w.id)).filter((x) => x.link === `/tournaments/${waiting}`)).toEqual([]);
    expect((await pastCompetitions(g.id)).filter((x) => x.link === `/tournaments/${waiting}`)).toHaveLength(1);
  });

  it("lists each finished box-league season with the box, the place in it, the move earned and the record, linked to that season", async () => {
    const made = await createLeague({ venueId, name: "Box Lama", sport: "badminton", teamSize: 1, level: null, fee: 0, startsOn: addDays(today, 1) }, ownerId);
    if (!made.ok) throw new Error(made.error);
    const people = [await adult("Box Satu"), await adult("Box Dua"), await adult("Box Tiga")];
    const byPlayer = new Map<number, User>();
    for (const p of people) {
      const j = await joinLeague(p, made.value.id);
      if (!j.ok) throw new Error(j.error);
      byPlayer.set(j.value.id, p);
    }
    const s = await startSeason(made.value.id, { startsOn: today }, today);
    if (!s.ok) throw new Error(s.error);
    expect(await pastCompetitions(people[0].id)).toEqual([]);
    // The one who joined first beats everybody; the second beats the third.
    for (const m of (await leagueDetail(made.value.id))!.matches) {
      const winner = Math.min(m.a, m.b);
      const loser = Math.max(m.a, m.b);
      expect(await reportResult(byPlayer.get(winner)!.id, m.id, { winner, score: winner === m.a ? "21-10, 21-12" : "10-21, 12-21" })).toMatchObject({ ok: true });
      expect(await confirmResult(byPlayer.get(loser)!.id, m.id)).toMatchObject({ ok: true });
    }
    expect(await endSeason(made.value.id)).toMatchObject({ ok: true });
    const [first, second, third] = await Promise.all(people.map(async (p) => (await pastCompetitions(p.id)).filter((c) => c.kind === "league")));
    expect(first).toMatchObject([{ event: "Box Lama", season: 1, outcome: { kind: "place", place: 1, of: 3, box: 1 }, record: { won: 2, drawn: 0, lost: 0 }, link: `/leagues/${made.value.id}?season=1` }]);
    expect(second).toMatchObject([{ outcome: { kind: "place", place: 2, of: 3, box: 1 }, record: { won: 1, lost: 1 } }]);
    expect(third).toMatchObject([{ outcome: { kind: "place", place: 3, of: 3, box: 1 }, record: { won: 0, lost: 2 } }]);
    expect(first[0].startsOn).toBe(today);
  });

  it("lists a closed team league for a member of a team in it, one who has left the team since included", async () => {
    const sides = [];
    for (const label of ["Kilat", "Guruh"]) {
      const captain = await adult(`${label} Captain`);
      const team = await createTeam(captain.id, { name: `${label} Smashers`, sport: "badminton" });
      if (!team.ok) throw new Error(team.error);
      const p = await adult(`${label} Member`);
      const link = await createInviteLink(captain.id, team.value.id);
      if (!link.ok) throw new Error(link.error);
      const done = await acceptInvitation(p, new URL(link.value.link).searchParams.get("token"), {});
      if (!done.ok) throw new Error(done.error);
      sides.push({ captain, team: team.value, member: p });
    }
    const startsOn = addDays(today, 20);
    const tl = await createTeamLeague({ venueId, name: "Liga Malam", sport: "badminton", startsOn, endsOn: addDays(startsOn, 100), courtIds: courts }, ownerId);
    if (!tl.ok) throw new Error(tl.error);
    for (const s of sides) {
      const roster = (await teamView(s.team.id, s.captain.id))!.roster!.map((m) => m.id);
      const done = await enterTeam(s.captain.id, tl.value.id, { teamId: s.team.id, memberIds: roster });
      if (!done.ok) throw new Error(done.error);
    }
    const gen = await generateFixtures(tl.value.id, [0, 1].map((i) => ({ date: addDays(startsOn, i * 7), startMin: 19 * 60 })));
    if (!gen.ok) throw new Error(gen.error);
    expect(await pastCompetitions(sides[0].member.id)).toEqual([]);
    expect((await closeTeamLeague(tl.value.id)).ok).toBe(true);
    await getDb().prepare("UPDATE team_members SET status = 'left' WHERE user_id = ? AND team_id = ?").run(sides[1].member.id, sides[1].team.id);
    for (const who of [sides[0].captain, sides[0].member, sides[1].member]) {
      const mine = (await pastCompetitions(who.id)).filter((c) => c.kind === "team_league");
      expect(mine).toMatchObject([{ event: "Liga Malam", forName: null, outcome: { kind: "place", of: 2 }, link: `/team-leagues/${tl.value.id}` }]);
    }
    expect(await pastCompetitions((await adult("Never On It")).id)).toEqual([]);
  });

  it("B118: a member who left the team, or was taken off, keeps the season after the year's housekeeping, and reads only what the team played while they were on it", async () => {
    const sides = [];
    for (const label of ["Petir", "Ribut"]) {
      const captain = await adult(`${label} Captain`);
      const team = await createTeam(captain.id, { name: `${label} Rackets`, sport: "badminton" });
      if (!team.ok) throw new Error(team.error);
      const members: User[] = [];
      for (const who of ["One", "Two"]) {
        const p = await adult(`${who} ${label}`);
        const link = await createInviteLink(captain.id, team.value.id);
        if (!link.ok) throw new Error(link.error);
        const done = await acceptInvitation(p, new URL(link.value.link).searchParams.get("token"), { birthDate: "1990-01-01" });
        if (!done.ok) throw new Error(done.error);
        members.push(p);
      }
      sides.push({ captain, team: team.value, members });
    }
    const startsOn = addDays(today, 20);
    const tl = await createTeamLeague({ venueId, name: "Liga Ribut", sport: "badminton", startsOn, endsOn: addDays(startsOn, 100), courtIds: courts }, ownerId);
    if (!tl.ok) throw new Error(tl.error);
    for (const s of sides) {
      const roster = (await teamView(s.team.id, s.captain.id))!.roster!.map((m) => m.id);
      const done = await enterTeam(s.captain.id, tl.value.id, { teamId: s.team.id, memberIds: roster });
      if (!done.ok) throw new Error(done.error);
    }
    const gen = await generateFixtures(tl.value.id, [0, 1].map((i) => ({ date: addDays(startsOn, i * 7), startMin: 19 * 60 })));
    if (!gen.ok) throw new Error(gen.error);
    expect((await closeTeamLeague(tl.value.id)).ok).toBe(true);
    // One leaves, the other is taken off, and a year passes.
    const [left, removed] = sides[0].members;
    expect((await leaveTeam(left.id, sides[0].team.id)).ok).toBe(true);
    const removedId = (await teamView(sides[0].team.id, sides[0].captain.id))!.roster!.find((m) => m.name === "Two")!.id;
    expect((await removeMember(sides[0].captain.id, sides[0].team.id, removedId)).ok).toBe(true);
    // As if the season had been played two years ago, they joined before it and left a little over a year ago.
    await getDb().prepare("UPDATE team_fixtures SET date = ? WHERE league_id = ?").run(addDays(today, -600), tl.value.id);
    await getDb()
      .prepare("UPDATE team_members SET joined_at = ?, left_at = datetime('now', '-400 days') WHERE team_id = ? AND user_id IN (?, ?)")
      .run(`${addDays(today, -700)} 10:00:00`, sides[0].team.id, left.id, removed.id);
    expect((await teamHousekeeping()).members).toBeGreaterThanOrEqual(2);
    // The declarations are gone; the places, and so the season, stay theirs.
    expect(await getDb().prepare("SELECT status, birth_date FROM team_members WHERE team_id = ? AND user_id IN (?, ?) ORDER BY id").all(sides[0].team.id, left.id, removed.id)).toEqual([
      { status: "left", birth_date: null },
      { status: "removed", birth_date: null },
    ]);
    for (const who of [left, removed]) {
      expect((await pastCompetitions(who.id)).filter((c) => c.kind === "team_league")).toMatchObject([{ event: "Liga Ribut", forName: null, link: `/team-leagues/${tl.value.id}` }]);
      // The team's history, of their time only: no roster, nothing to manage.
      const h = await teamHistory(who.id, sides[0].team.id);
      expect(h).toMatchObject({ ok: true, value: { former: true, leagues: [expect.objectContaining({ league: "Liga Ribut" })] } });
      expect(await teamView(sides[0].team.id, who.id)).toMatchObject({ former: true });
      expect((await teamView(sides[0].team.id, who.id))!.roster).toBeUndefined();
    }
  });

  it("says how far each side of a group-and-knockout event went, and makes up no place its results page does not give", async () => {
    const id = await tournament("Groups Cup", { format: "groups", groupSize: 3, advance: 2 } as Partial<TournamentInput>);
    const people = [];
    for (let i = 0; i < 6; i++) people.push(await adult(`Group Player ${i}`));
    for (const p of people) expect(await enter(p, id)).toMatchObject({ ok: true });
    expect(await makeDraw(id, () => 0.3)).toMatchObject({ ok: true });
    const d = await playOut(id);
    expect(d.status).toBe("finished");
    expect(d.groups).toHaveLength(2);
    // Its page lists no placings for this format (ADR 0032).
    expect(d.placings).toBeNull();
    const outcomes = await Promise.all(people.map(async (p) => (await pastCompetitions(p.id)).find((c) => c.link === `/tournaments/${id}`)!.outcome));
    const kinds = outcomes.map((o) => (o.kind === "place" ? (o.group === undefined ? `place ${o.place} of ${o.of}` : `group ${o.place} of ${o.of}`) : o.kind === "knocked_out" ? `out in ${o.round} of ${o.rounds}` : o.kind));
    // Four through to two semi-finals and a final: the winner, the runner-up, two out in the semi-finals, two out in the groups.
    expect(kinds.sort()).toEqual(["group 3 of 3", "group 3 of 3", "out in 1 of 2", "out in 1 of 2", "place 1 of 6", "place 2 of 6"]);
    const groupsOut = outcomes.filter((o) => o.kind === "place" && o.group !== undefined).map((o) => (o.kind === "place" ? o.group : 0));
    expect(new Set(groupsOut)).toEqual(new Set(d.groups.map((g) => g.groupNo)));
  });

  it("lists each ended ladder season with the rank in its final order, the record, and who came off during it", async () => {
    const l = await createLadder({ venueId, name: "Club Ladder", sport: "badminton", teamSize: 1, level: null }, ownerId);
    if (!l.ok) throw new Error(l.error);
    const [top, second, third, quitter] = [await adult("Ladder One"), await adult("Ladder Two"), await adult("Ladder Three"), await adult("Ladder Four")];
    const place = new Map<number, number>();
    for (const p of [top, second, third, quitter]) {
      const j = await joinLadder(p, l.value.id, { adult: true });
      if (!j.ok) throw new Error(j.error);
      place.set(p.id, j.value.playerId);
    }
    // Ladder Two challenges Ladder One and wins: they swap.
    const c = await challenge(second.id, l.value.id, place.get(second.id)!, place.get(top.id)!);
    if (!c.ok) throw new Error(c.error);
    expect(await answer(top.id, c.value.id, { accept: true })).toMatchObject({ ok: true });
    const r = await report(second.id, c.value.id, { winner: place.get(second.id)!, score: "21-10, 21-12" });
    if (!r.ok) throw new Error(r.error);
    expect(await confirm(top.id, c.value.id, { version: r.value.version })).toMatchObject({ ok: true });
    expect(await leave(place.get(quitter.id)!)).toMatchObject({ ok: true });
    // Nothing is past while the season runs.
    expect((await pastCompetitions(second.id)).filter((x) => x.kind === "ladder")).toEqual([]);
    expect(await endLadderSeason(l.value.id)).toMatchObject({ ok: true });
    expect(await endLadderSeason(l.value.id, { close: true })).toMatchObject({ ok: true });

    const ladderLines = async (u: User) => (await pastCompetitions(u.id)).filter((x) => x.kind === "ladder");
    const winner = await ladderLines(second);
    expect(winner.map((x) => x.season).sort()).toEqual([1, 2]);
    const first = winner.find((x) => x.season === 1)!;
    expect(first).toMatchObject({ event: "Club Ladder", venueName: "Arena Lama", forName: null, asPartner: false, outcome: { kind: "place", place: 1, of: 3 }, record: { won: 1, drawn: 0, lost: 0 }, link: `/ladders/${l.value.id}?season=1` });
    expect(winner.find((x) => x.season === 2)!.record).toEqual({ won: 0, drawn: 0, lost: 0 });
    expect((await ladderLines(top)).find((x) => x.season === 1)).toMatchObject({ outcome: { kind: "place", place: 2, of: 3 }, record: { won: 0, drawn: 0, lost: 1 } });
    expect((await ladderLines(third)).find((x) => x.season === 1)!.outcome).toEqual({ kind: "place", place: 3, of: 3 });
    // The one who left: off the ladder in the season they left, and not in a season after.
    const gone = await ladderLines(quitter);
    expect(gone).toHaveLength(1);
    expect(gone[0]).toMatchObject({ season: 1, outcome: { kind: "off_ladder" } });
  });

  it("is the latest to end first, and the route is for the signed-in account only", async () => {
    const someone = await adult("Nobody Played");
    const call = (cookie?: string) => route.GET(new NextRequest("http://localhost/api/my/competitions", { headers: cookie ? { cookie } : {} }));
    expect((await call()).status).toBe(401);
    const res = await call(`${SESSION_COOKIE}=${(await createSession(someone.id)).token}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(await res.json()).toEqual({ competitions: [] });
    // A player in two tournaments, the later one listed first.
    const early = await tournament("Early Cup", { startsOn: addDays(today, 2), endsOn: addDays(today, 2) });
    const late = await tournament("Late Cup", { startsOn: addDays(today, 9), endsOn: addDays(today, 9) });
    const both = await adult("Both Cups");
    for (const id of [early, late]) {
      expect(await enter(both, id)).toMatchObject({ ok: true });
      expect(await enter(await adult(`Rival ${id}`), id)).toMatchObject({ ok: true });
      expect(await makeDraw(id, () => 0.5)).toMatchObject({ ok: true });
      await playOut(id);
    }
    expect((await pastCompetitions(both.id)).map((c) => c.event)).toEqual(["Late Cup", "Early Cup"]);
  });
});
