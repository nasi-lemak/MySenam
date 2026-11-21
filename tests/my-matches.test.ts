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
import { createTournament, enter, enterAs, makeDraw, tournamentDetail, type TournamentInput } from "../src/lib/tournaments";
import { createLeague, join as joinLeague, reportResult as reportLeague, startSeason } from "../src/lib/leagues";
import { answer, challenge, createLadder, join as joinLadder } from "../src/lib/ladders";
import { acceptInvitation, createInviteLink, createTeam, teamView } from "../src/lib/teams";
import { createTeamLeague, enterTeam, generateFixtures } from "../src/lib/team-leagues";
import { myMatches } from "../src/lib/my-matches";
import * as route from "../src/app/api/my/matches/route";

/**
 * "Your matches" (lib/my-matches.ts): an account's tournament matches, box-league matches, ladder challenges and team-league
 * fixtures still to be played or settled, in one list, soonest first, each with what is waiting on it and a link to it; a child's
 * the guardian acts for under the child's name (to them), the other side as the public sees them.
 */

vi.setConfig({ testTimeout: 60_000 });

let ownerId: number;
let venueId: number;
let courts: number[];
let n = 0;
const today = todayISO();

async function adult(name: string): Promise<User> {
  n++;
  const made = await registerUser({ name, email: `ym${n}@matches.test`, phone: `01374${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET phone_verified_at = datetime('now'), verified_phone = phone WHERE id = ?").run(made.user.id);
  await saveProfile(made.user.id, { adult: true });
  return made.user;
}

beforeAll(async () => {
  await ensureBootstrapAdmin();
  ownerId = (await listAdmins())[0].id;
  const v = await createVenue({ name: "Arena Semua", area: "PJ", address: "x", phone: "0391110003" });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  courts = [];
  for (const name of ["Court 1", "Court 2"]) {
    const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 30 });
    if (!c.ok) throw new Error("court");
    courts.push(c.court.id);
  }
});

describe("your matches", () => {
  it("lists a guardian's child's tournament match under the child's name to them, and the child shortened to the other side", async () => {
    const day = addDays(today, 4);
    const t = await createTournament(
      { venueId, name: "Junior Cup", sport: "badminton", format: "knockout", teamSize: 1, level: null, entryFee: 0, maxEntries: 8, startsOn: day, endsOn: day, startHour: 9, endHour: 21, courtIds: courts } as TournamentInput,
      ownerId
    );
    if (!t.ok) throw new Error(t.error);
    const mum = await adult("Puan Rahmah");
    const kid = await addManaged(mum.id, { displayName: "Aina Lee", relationship: "parent", authority: true }, mum.name);
    if (!kid.ok) throw new Error(kid.error);
    const entrant = await guardianEntrant(mum, kid.person.id);
    if (isEntrantRefusal(entrant)) throw new Error(entrant.error);
    expect(await enterAs(entrant, t.value.id)).toMatchObject({ ok: true });
    const rival = await adult("Rival Grown");
    expect(await enter(rival, t.value.id)).toMatchObject({ ok: true });
    expect(await makeDraw(t.value.id, () => 0.3)).toMatchObject({ ok: true });
    const m = (await tournamentDetail(t.value.id))!.matches.find((x) => x.a !== null && x.b !== null)!;
    const hers = (await myMatches(mum.id)).filter((x) => x.kind === "tournament");
    expect(hers).toMatchObject([{ key: `tournament-${m.id}`, forName: "Aina Lee", opponent: "Rival Grown", date: day, court: m.courtName, action: { kind: "play" }, link: `/tournaments/${t.value.id}#match-${m.id}` }]);
    const theirs = (await myMatches(rival.id)).filter((x) => x.kind === "tournament");
    expect(theirs).toMatchObject([{ forName: null, opponent: "Aina L." }]);
  });

  it("lists box-league matches to arrange by the season's end, and a reported one to confirm, or to wait for", async () => {
    const made = await createLeague({ venueId, name: "Box One", sport: "badminton", teamSize: 1, level: null, fee: 0, startsOn: addDays(today, 1) }, ownerId);
    if (!made.ok) throw new Error(made.error);
    const people = [await adult("Box Ali"), await adult("Box Bala"), await adult("Box Chan")];
    const ids: number[] = [];
    for (const p of people) {
      const j = await joinLeague(p, made.value.id);
      if (!j.ok) throw new Error(j.error);
      ids.push(j.value.id);
    }
    const s = await startSeason(made.value.id, { startsOn: today }, today);
    if (!s.ok) throw new Error(s.error);
    const endsOn = s.value.viewing!.endsOn;
    const ali = (await myMatches(people[0].id)).filter((x) => x.kind === "league");
    expect(ali).toHaveLength(2);
    expect(ali.every((x) => x.action.kind === "arrange" && "by" in x.action && x.action.by === endsOn && x.date === null)).toBe(true);
    const ab = s.value.matches.find((m) => [m.a, m.b].includes(ids[0]) && [m.a, m.b].includes(ids[1]))!;
    expect(await reportLeague(people[1].id, ab.id, { winner: ids[1], score: "21-15, 21-18" })).toMatchObject({ ok: true });
    expect((await myMatches(people[0].id)).find((x) => x.key === `league-${ab.id}`)).toMatchObject({ opponent: "Box Bala", action: { kind: "confirm", by: addDays(today, 3) }, link: `/leagues/${made.value.id}#match-${ab.id}` });
    expect((await myMatches(people[1].id)).find((x) => x.key === `league-${ab.id}`)).toMatchObject({ action: { kind: "waiting" } });
    // Reported at 01:30 on 2 March in Kuala Lumpur (17:30 on 1 March UTC): it stands on the venue's 5 March, not the 4th.
    await getDb().prepare("UPDATE league_matches SET reported_at = ? WHERE id = ?").run("2026-03-01 17:30:00", ab.id);
    expect((await myMatches(people[0].id)).find((x) => x.key === `league-${ab.id}`)).toMatchObject({ action: { kind: "confirm", by: "2026-03-05" } });
  });

  it("lists an open ladder challenge: to answer for the one challenged, then to arrange and play by its date", async () => {
    const l = await createLadder({ venueId, name: "Club Ladder Z", sport: "badminton", teamSize: 1, level: null }, ownerId);
    if (!l.ok) throw new Error(l.error);
    const top = await adult("Ladder Top");
    const low = await adult("Ladder Low");
    const a = await joinLadder(top, l.value.id, { adult: true });
    const b = await joinLadder(low, l.value.id, { adult: true });
    if (!a.ok || !b.ok) throw new Error("join");
    const c = await challenge(low.id, l.value.id, b.value.playerId, a.value.playerId);
    if (!c.ok) throw new Error(c.error);
    expect((await myMatches(top.id)).filter((x) => x.kind === "ladder")).toMatchObject([{ opponent: "Ladder Low", action: { kind: "respond", by: c.value.respondBy }, link: `/ladders/${l.value.id}#challenge-${c.value.id}` }]);
    expect((await myMatches(low.id)).filter((x) => x.kind === "ladder")).toMatchObject([{ opponent: "Ladder Top", action: { kind: "waiting" } }]);
    const accepted = await answer(top.id, c.value.id, { accept: true });
    if (!accepted.ok) throw new Error(accepted.error);
    expect((await myMatches(low.id)).filter((x) => x.kind === "ladder")).toMatchObject([{ action: { kind: "arrange", by: accepted.value.playBy } }]);
  });

  it("lists a team-league fixture of a team the account is on, with its day, time and court", async () => {
    const sides = [];
    for (const label of ["Alpha", "Bravo"]) {
      const captain = await adult(`${label} Captain`);
      const team = await createTeam(captain.id, { name: `${label} Shuttlers`, sport: "badminton" });
      if (!team.ok) throw new Error(team.error);
      const members: User[] = [];
      for (let i = 0; i < 2; i++) {
        const p = await adult(`${label} Member ${i}`);
        const link = await createInviteLink(captain.id, team.value.id);
        if (!link.ok) throw new Error(link.error);
        const done = await acceptInvitation(p, new URL(link.value.link).searchParams.get("token"), {});
        if (!done.ok) throw new Error(done.error);
        members.push(p);
      }
      sides.push({ captain, team: team.value, members });
    }
    const startsOn = addDays(today, 30);
    const tl = await createTeamLeague({ venueId, name: "Team Night", sport: "badminton", startsOn, endsOn: addDays(startsOn, 200), courtIds: courts }, ownerId);
    if (!tl.ok) throw new Error(tl.error);
    for (const s of sides) {
      const roster = (await teamView(s.team.id, s.captain.id))!.roster!.map((m) => m.id);
      const done = await enterTeam(s.captain.id, tl.value.id, { teamId: s.team.id, memberIds: roster });
      if (!done.ok) throw new Error(done.error);
    }
    const gen = await generateFixtures(tl.value.id, [0, 1, 2].map((i) => ({ date: addDays(startsOn, i * 7), startMin: 19 * 60 })));
    if (!gen.ok) throw new Error(gen.error);
    const member = (await myMatches(sides[0].members[0].id)).filter((x) => x.kind === "team_league");
    expect(member.length).toBeGreaterThan(0);
    expect(member[0]).toMatchObject({ opponent: "Bravo Shuttlers", date: startsOn, startMin: 19 * 60, action: { kind: "play" } });
    expect(member[0].link).toMatch(new RegExp(`^/team-leagues/${tl.value.id}#fixture-\\d+$`));
    expect(member[0].court).not.toBeNull();
  });

  it("is soonest first across kinds, and the route is for the signed-in account only", async () => {
    const someone = await adult("Nobody Plays");
    expect(await myMatches(someone.id)).toEqual([]);
    const call = (cookie?: string) => route.GET(new NextRequest("http://localhost/api/my/matches", { headers: cookie ? { cookie } : {} }));
    expect((await call()).status).toBe(401);
    const res = await call(`${SESSION_COOKIE}=${(await createSession(someone.id)).token}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ matches: [] });
    // The league player from above: dated matches first, then those by a due day.
    const all = (await getDb().prepare("SELECT id FROM users WHERE name = 'Box Ali'").get()) as { id: number };
    const list = await myMatches(all.id);
    const days = list.map((x) => x.date ?? ("by" in x.action ? x.action.by : null) ?? "9999");
    expect([...days].sort()).toEqual(days);
  });
});
