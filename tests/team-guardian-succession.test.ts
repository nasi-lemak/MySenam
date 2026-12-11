import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { registerUser, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { reviewGuardian } from "../src/lib/guardian-requests";
import { addManaged } from "../src/lib/managed-people";
import { matchFeed } from "../src/lib/match-feed";
import { contextOf } from "../src/lib/message-contexts";
import { myMatches } from "../src/lib/my-matches";
import { acceptInvite, createInvite, participantHistory, revokeGuardianship } from "../src/lib/participants";
import { saveProfile } from "../src/lib/player-profiles";
import { eraseCustomer, exportCustomerData, pruneOldData } from "../src/lib/privacy";
import { mayViewSubject, myRatings, setEventRated } from "../src/lib/ratings";
import { createCourt, createVenue } from "../src/lib/store";
import { createTeamLeague, decideFixture, enterTeam, generateFixtures, setLineup, teamLeagueDetail } from "../src/lib/team-leagues";
import {
  acceptInvitation,
  addOwnChild,
  createInviteLink,
  createTeam,
  leaveTeam,
  myTeams,
  removeMember,
  setMemberDetails,
  teamHistory,
  teamView,
  updateTeam,
  type Team,
} from "../src/lib/teams";
import { addDays, todayISO } from "../src/lib/time";

/**
 * ADR 0102 (S41): a child's place on a team is the child's. Authority over it is whoever acts for the child now (any guardian whose
 * relationship is live), never the account that enrolled them, which is kept as history. Revoked, paused, replaced and several
 * guardians; a child with no guardian left (kept, flagged for the captain and staff, never deleted); notifications; fixtures and
 * historical results; a former guardian's data export (their own acts, nothing of the child's now); a former guardian who is also the
 * captain or a member; a safeguarding step outranking a captain's sight of a child; and account deletion.
 */

vi.setConfig({ testTimeout: 120_000 });

let ownerId: number;
let venueId: number;
let courts: number[];
let n = 0;
const today = todayISO();
const owner = { id: null, name: "Platform owner" };

async function adult(name: string): Promise<User> {
  n++;
  const made = await registerUser({ name, email: `gs${n}@guardian-succession.test`, phone: `01377${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET phone_verified_at = datetime('now'), verified_phone = phone WHERE id = ?").run(made.user.id);
  await saveProfile(made.user.id, { adult: true });
  return made.user;
}

/** A child `first` manages; with `second`, a second guardian by invitation. */
async function child(first: User, name: string, second?: User): Promise<number> {
  const made = await addManaged(first.id, { displayName: name, relationship: "parent", authority: true }, first.name);
  if (!made.ok) throw new Error(made.error);
  if (second) await addGuardian(first, made.person.id, second);
  return made.person.id;
}

async function addGuardian(by: User, participantId: number, who: User): Promise<void> {
  const { code } = (await createInvite(by, participantId, "guardian")) as { code: string };
  const accepted = await acceptInvite(who, { code, relationship: "parent", authority: true });
  if (!accepted.ok || accepted.as !== "guardian") throw new Error(JSON.stringify(accepted));
}

const guardianship = async (participantId: number, user: User) =>
  ((await getDb().prepare("SELECT id FROM participant_guardians WHERE participant_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1").get(participantId, user.id)) as { id: number }).id;

async function join(teamId: number, captain: User, who: User, input: { participantId?: number; birthDate?: string; gender?: string } = {}): Promise<void> {
  const link = await createInviteLink(captain.id, teamId);
  if (!link.ok) throw new Error(link.error);
  const done = await acceptInvitation(who, new URL(link.value.link).searchParams.get("token"), input);
  if (!done.ok) throw new Error(done.error);
}

const mails = async (u: User) => ((await getDb().prepare("SELECT COUNT(*)::int AS n FROM messages WHERE recipient = ?").get(u.email)) as { n: number }).n;

const KID_MULTI = "Aisyah Multi";
const KID_PAUSED = "Batrisya Paused";
const KID_ORPHAN = "Chandra Orphan";
const KID_ERASE = "Darsh Erase";
const KID_ALONE = "Elena Alone";

let juniors: Team;
let cap: User;
let member: User;
let leagueId: number;
let firstFixture: number;
let secondFixture: number;
/** Enrolled Aisyah; her co-guardian is `dadA`. */
let mumA: User;
let dadA: User;
let pB: User;
let qB: User;
/** Aisyah's only guardian. */
let oC: User;
let eD: User;
let gD: User;
let eE: User;
const kid: Record<string, number> = {};

beforeAll(async () => {
  await ensureBootstrapAdmin();
  ownerId = (await listAdmins())[0].id;
  const v = await createVenue({ name: "Arena Waris", area: "PJ", address: "x", phone: "0391110102" });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  courts = [];
  for (const name of ["Court 1", "Court 2"]) {
    const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 30 });
    if (!c.ok) throw new Error("court");
    courts.push(c.court.id);
  }

  cap = await adult("Coach Hafiz");
  const made = await createTeam(cap.id, { name: "Waris Juniors", sport: "badminton" });
  if (!made.ok) throw new Error(made.error);
  juniors = made.value;
  member = await adult("Xavier Member");
  await join(juniors.id, cap, member);
  [mumA, dadA, pB, qB, oC, eD, gD, eE] = await Promise.all(["Mum Aisyah", "Dad Aisyah", "Puan Batrisya", "Qadir Batrisya", "Orang Chandra", "Ezra Darsh", "Gita Darsh", "Eka Elena"].map((x) => adult(x)));
  kid[KID_MULTI] = await child(mumA, KID_MULTI, dadA);
  kid[KID_PAUSED] = await child(pB, KID_PAUSED, qB);
  kid[KID_ORPHAN] = await child(oC, KID_ORPHAN);
  kid[KID_ERASE] = await child(eD, KID_ERASE, gD);
  kid[KID_ALONE] = await child(eE, KID_ALONE);
  await join(juniors.id, cap, mumA, { participantId: kid[KID_MULTI], birthDate: "2014-04-04", gender: "woman" });
  await join(juniors.id, cap, pB, { participantId: kid[KID_PAUSED] });
  await join(juniors.id, cap, oC, { participantId: kid[KID_ORPHAN] });
  await join(juniors.id, cap, eD, { participantId: kid[KID_ERASE] });
  await join(juniors.id, cap, eE, { participantId: kid[KID_ALONE] });

  const rivalCaptain = await adult("Rival Captain");
  const r = await createTeam(rivalCaptain.id, { name: "Rival Rackets", sport: "badminton" });
  if (!r.ok) throw new Error(r.error);
  await join(r.value.id, rivalCaptain, await adult("Rival Player"));

  const startsOn = addDays(today, 30);
  const lg = await createTeamLeague({ venueId, name: "Waris League", sport: "badminton", startsOn, endsOn: addDays(startsOn, 200), courtIds: courts, rosterMin: 2, legs: 2 }, ownerId);
  if (!lg.ok) throw new Error(lg.error);
  leagueId = lg.value.id;
  expect(await setEventRated("team_league", leagueId, true)).toMatchObject({ ok: true });
  const roster = (await teamView(juniors.id, cap.id))!.roster!;
  const rivalRoster = (await teamView(r.value.id, rivalCaptain.id))!.roster!;
  expect(await enterTeam(cap.id, leagueId, { teamId: juniors.id, memberIds: roster.map((m) => m.id) })).toMatchObject({ ok: true });
  expect(await enterTeam(rivalCaptain.id, leagueId, { teamId: r.value.id, memberIds: rivalRoster.map((m) => m.id) })).toMatchObject({ ok: true });
  expect(await generateFixtures(leagueId, [0, 1].map((i) => ({ date: addDays(startsOn, i * 7), startMin: 19 * 60 })))).toMatchObject({ ok: true });
  const fixtures = (await teamLeagueDetail(leagueId, { forStaff: true }))!.fixtures;
  [firstFixture, secondFixture] = fixtures.map((f) => f.id);
  const first = fixtures[0];
  const side = first.home.name === juniors.name ? "home" : "away";
  const id = (name: string) => roster.find((m) => m.name === name)!.id;
  expect(await setLineup(cap.id, first.id, [{ rubber: 1, memberIds: [id(KID_MULTI)] }, { rubber: 2, memberIds: [id(KID_PAUSED), id(KID_ORPHAN)] }, { rubber: 3, memberIds: [id(KID_ERASE)] }])).toMatchObject({ ok: true });
  const r1 = rivalRoster.map((m) => m.id);
  expect(await setLineup(rivalCaptain.id, first.id, [{ rubber: 1, memberIds: [r1[0]] }, { rubber: 2, memberIds: r1 }, { rubber: 3, memberIds: [r1[1]] }])).toMatchObject({ ok: true });
  const score = side === "home" ? "21-10, 21-12" : "10-21, 12-21";
  expect((await decideFixture(first.id, ownerId, { rubbers: [1, 2, 3].map(() => ({ winner: side, score })) })).ok).toBe(true);
});

/** Every name a league view shows on the juniors' roster and in its lineups. */
async function leagueNames(viewerId: number | null, forStaff = false): Promise<string[]> {
  const d = (await teamLeagueDetail(leagueId, forStaff ? { forStaff: true } : { viewerId }))!;
  return [...d.entered.flatMap((e) => (e.roster ?? []).map((r) => r.name)), ...d.fixtures.flatMap((f) => (f.lineup ?? []).map((l) => l.name))];
}

/** What an account sees of the juniors as a child's guardian. */
async function sees(user: User, name: string) {
  const matches = (await myMatches(user.id)).filter((m) => m.kind === "team_league");
  const view = await teamView(juniors.id, user.id);
  return {
    team: (await myTeams(user.id)).some((t) => t.id === juniors.id),
    child: (view?.mine ?? []).some((m) => m.participantId === kid[name]),
    history: (await teamHistory(user.id, juniors.id)).ok,
    fixtures: matches.some((m) => m.forName === name),
    feed: (await matchFeed(user.id)).includes(name.split(" ")[0]),
    ratings: (await myRatings(user.id)).teams.some((t) => t.teamId === juniors.id),
    mayViewRating: await mayViewSubject(user.id, { kind: "team", id: juniors.id }),
    seat: (await contextOf("team", juniors.id))!.seats.some((s) => s.userId === user.id),
    named: (await leagueNames(user.id)).includes(name),
  };
}

const everything = { team: true, child: true, history: true, fixtures: true, feed: true, ratings: true, mayViewRating: true, seat: true, named: true };
const nothing = { team: false, child: false, history: false, fixtures: false, feed: false, ratings: false, mayViewRating: false, seat: false, named: false };

const memberOf = async (name: string) => (await teamView(juniors.id, cap.id))!.roster!.find((m) => m.name === name)!;
const row = async (participantId: number) =>
  (await getDb().prepare("SELECT status, acting_user_id, agreed_at, birth_date FROM team_members WHERE team_id = ? AND participant_id = ?").get(juniors.id, participantId)) as {
    status: string;
    acting_user_id: number | null;
    agreed_at: string | null;
    birth_date: string | null;
  };

describe("a child's place on a team belongs to the child; authority is whoever acts for them now (ADR 0102)", () => {
  it("every guardian who acts for the child now sees and acts for them on the team, whoever enrolled them; an ordinary member never sees a child's name", async () => {
    expect(await sees(mumA, KID_MULTI)).toEqual(everything);
    // Dad did not enrol Aisyah, and acts for her all the same.
    expect(await sees(dadA, KID_MULTI)).toEqual(everything);
    expect(await sees(qB, KID_PAUSED)).toEqual(everything);
    expect(await setMemberDetails(dadA.id, (await memberOf(KID_MULTI)).id, { gender: "woman" })).toMatchObject({ ok: true });
    // An ordinary member: the children are "a junior player", in the roster and in the league.
    const view = (await teamView(juniors.id, member.id))!;
    expect(view.roster!.filter((m) => m.junior).every((m) => m.name === null && m.participantId === undefined && m.needsGuardian === undefined)).toBe(true);
    const asMember = JSON.stringify([view, await teamLeagueDetail(leagueId, { viewerId: member.id })]);
    for (const name of [KID_MULTI, KID_PAUSED, KID_ORPHAN, KID_ERASE, KID_ALONE]) expect(asMember).not.toContain(name.split(" ")[0]);
    // Nobody outside the team, or the public, sees it at all (it is not published).
    expect(await teamView(juniors.id, null)).toBeNull();
    // The captain sees each child by name, and no participant's id: the roster is managed by the member's id.
    const asCaptain = (await teamView(juniors.id, cap.id))!.roster!.filter((m) => m.junior);
    expect(asCaptain.map((m) => m.name).sort()).toEqual([KID_MULTI, KID_PAUSED, KID_ORPHAN, KID_ERASE, KID_ALONE]);
    expect(asCaptain.every((m) => m.participantId === undefined)).toBe(true);
  });

  it("revoked: the enrolling guardian's authority ends at once; the place, its results and its enrolment stay, and the other guardian carries on", async () => {
    const before = await row(kid[KID_MULTI]);
    expect(before).toMatchObject({ status: "member", acting_user_id: mumA.id, agreed_at: expect.any(String) });
    expect(await revokeGuardianship(await guardianship(kid[KID_MULTI], mumA), { userId: mumA.id, name: mumA.name }, "Moved away")).toMatchObject({ ok: true });
    expect(await sees(mumA, KID_MULTI)).toEqual(nothing);
    expect(JSON.stringify(await myMatches(mumA.id))).not.toContain("Aisyah");
    expect(await setMemberDetails(mumA.id, (await memberOf(KID_MULTI)).id, { gender: "woman" })).toMatchObject({ ok: false, code: "TM_NOT_MEMBER" });
    expect(await leaveTeam(mumA.id, juniors.id, kid[KID_MULTI])).toMatchObject({ ok: false, code: "TM_NOT_MEMBER" });
    // Dad keeps everything; the place is unchanged, the enrolment (who, when, their agreement) kept as it was.
    expect(await sees(dadA, KID_MULTI)).toEqual(everything);
    expect(await row(kid[KID_MULTI])).toEqual(before);
    expect((await participantHistory(kid[KID_MULTI])).some((e) => e.action === "team.joined" && e.actorName === mumA.name && e.detail === juniors.name)).toBe(true);
    // The fixture already played still carries her name in its lineup and its result.
    expect(await leagueNames(null, true)).toContain(KID_MULTI);
    const played = (await teamLeagueDetail(leagueId))!.fixtures.find((f) => f.id === firstFixture)!;
    expect(played.status).toBe("confirmed");
    expect(played.result).not.toBeNull();
  });

  it("replaced: a new guardian the remaining one adds acts for the child on the team at once", async () => {
    const stepMum = await adult("Step Aisyah");
    await addGuardian(dadA, kid[KID_MULTI], stepMum);
    expect(await sees(stepMum, KID_MULTI)).toEqual(everything);
    expect((await teamView(juniors.id, stepMum.id))!.roster!.find((m) => m.participantId === kid[KID_MULTI])!.name).toBe(KID_MULTI);
  });

  it("suspended: a guardianship paused by a manager acts for nothing while paused, and again once confirmed", async () => {
    const g = await guardianship(kid[KID_PAUSED], pB);
    expect(await reviewGuardian({ owner: true }, owner, kid[KID_PAUSED], g, "suspend", "Reported as a mistake")).toEqual({ ok: true });
    expect(await sees(pB, KID_PAUSED)).toEqual(nothing);
    expect(await sees(qB, KID_PAUSED)).toEqual(everything);
    expect(await reviewGuardian({ owner: true }, owner, kid[KID_PAUSED], g, "confirm", "Checked with the family")).toEqual({ ok: true });
    expect(await sees(pB, KID_PAUSED)).toEqual(everything);
  });

  it("no guardian left: the child stays on the team, flagged as needing a guardian for the captain and staff, picked for nothing new, never deleted", async () => {
    expect(await revokeGuardianship(await guardianship(kid[KID_ORPHAN], oC), { userId: oC.id, name: oC.name }, "Not my child")).toMatchObject({ ok: true });
    expect(await sees(oC, KID_ORPHAN)).toEqual(nothing);
    expect((await row(kid[KID_ORPHAN])).status).toBe("member");
    // The captain sees the neutral flag beside the name the roster already shows them, and nothing more.
    const asCaptain = await memberOf(KID_ORPHAN);
    expect(asCaptain).toMatchObject({ junior: true, needsGuardian: true, name: KID_ORPHAN });
    expect(asCaptain.participantId).toBeUndefined();
    expect((await teamView(juniors.id, cap.id))!.roster!.filter((m) => m.needsGuardian).length).toBe(1);
    // Staff and the captain see it in the league; an ordinary member does not.
    const flagged = async (opts: { viewerId?: number; forStaff?: boolean }) =>
      (await teamLeagueDetail(leagueId, opts))!.entered.flatMap((e) => e.roster ?? []).filter((r) => r.needsGuardian).length;
    expect(await flagged({ forStaff: true })).toBe(1);
    expect(await flagged({ viewerId: cap.id })).toBe(1);
    expect(await flagged({ viewerId: member.id })).toBe(0);
    expect((await teamView(juniors.id, member.id))!.roster!.some((m) => m.needsGuardian)).toBe(false);
    // Nobody can be told or act for her, so she is picked for nothing new; what was played stands.
    const roster = (await teamView(juniors.id, cap.id))!.roster!;
    const id = (name: string) => roster.find((m) => m.name === name)!.id;
    expect(await setLineup(cap.id, secondFixture, [{ rubber: 1, memberIds: [id(KID_ORPHAN)] }, { rubber: 2, memberIds: [id(KID_MULTI), id(KID_PAUSED)] }, { rubber: 3, memberIds: [id(KID_ERASE)] }])).toMatchObject({
      ok: false,
      code: "TM_MEMBER_NO_GUARDIAN",
    });
    expect(await leagueNames(null, true)).toContain(KID_ORPHAN);
    // Retention does not erase a child waiting for that review, however long ago the last guardian went.
    await getDb().prepare("UPDATE participant_guardians SET revoked_at = now() - interval '800 days' WHERE participant_id = ?").run(kid[KID_ORPHAN]);
    await pruneOldData();
    expect(await getDb().prepare("SELECT 1 AS x FROM participants WHERE id = ?").get(kid[KID_ORPHAN])).toEqual({ x: 1 });
    expect((await row(kid[KID_ORPHAN])).status).toBe("member");
  });

  it("tells every guardian who acts for a child now, and no former one", async () => {
    const people = [mumA, dadA, pB, qB, oC, eD, gD];
    const before = new Map<number, number>();
    for (const u of people) before.set(u.id, await mails(u));
    const roster = (await teamView(juniors.id, cap.id))!.roster!;
    const id = (name: string) => roster.find((m) => m.name === name)!.id;
    expect(await setLineup(cap.id, secondFixture, [{ rubber: 1, memberIds: [id(KID_MULTI)] }, { rubber: 2, memberIds: [id(KID_PAUSED), id(KID_ERASE)] }, { rubber: 3, memberIds: [id(KID_ERASE)] }])).toMatchObject({ ok: true });
    const grew = async (u: User) => (await mails(u)) > before.get(u.id)!;
    expect({ mumA: await grew(mumA), dadA: await grew(dadA), pB: await grew(pB), qB: await grew(qB), oC: await grew(oC), eD: await grew(eD), gD: await grew(gD) }).toEqual({
      mumA: false,
      dadA: true,
      pB: true,
      qB: true,
      oC: false,
      eD: true,
      gD: true,
    });
  });

  it("account deletion: the enrolling guardian's erasure leaves a child another guardian acts for on the team, and keeps one left with nobody, flagged", async () => {
    expect(await eraseCustomer(eD.id)).toMatchObject({ ok: true });
    expect(await row(kid[KID_ERASE])).toMatchObject({ status: "member", acting_user_id: null });
    expect(await sees(gD, KID_ERASE)).toEqual(everything);
    expect(await leagueNames(null, true)).toContain(KID_ERASE);
    // Elena's only guardian closes their account: she stays on the team for the captain's review, not erased with them.
    expect(await eraseCustomer(eE.id)).toMatchObject({ ok: true });
    expect(await getDb().prepare("SELECT 1 AS x FROM participants WHERE id = ?").get(kid[KID_ALONE])).toEqual({ x: 1 });
    expect(await row(kid[KID_ALONE])).toMatchObject({ status: "member", acting_user_id: null });
    expect(await memberOf(KID_ALONE)).toMatchObject({ needsGuardian: true });
    // The captain, reviewing, takes her off; nothing is said to anybody about her.
    expect((await removeMember(cap.id, juniors.id, (await memberOf(KID_ALONE)).id)).ok).toBe(true);
    expect((await row(kid[KID_ALONE])).status).toBe("removed");
  });
});

describe("a former guardian's data export (ADR 0102)", () => {
  it("keeps their own acts, and nothing of the child's now: no name, date of birth, gender, later activity or current team", async () => {
    const coach = await adult("Coach Export");
    const t = await createTeam(coach.id, { name: "Export Eagles", sport: "badminton" });
    if (!t.ok) throw new Error(t.error);
    const former = await adult("Former Guardian");
    const other = await adult("Other Guardian");
    const p = await child(former, "Farah Secret", other);
    // The former guardian plays on the team themself too, and puts the child on it.
    await join(t.value.id, coach, former, { birthDate: "1985-05-05" });
    await join(t.value.id, coach, former, { participantId: p, birthDate: "2015-01-02", gender: "woman" });
    const before = (await exportCustomerData(former.id))!.teams as Record<string, unknown>[];
    expect(before).toEqual([
      expect.objectContaining({ team: "Export Eagles", declared_birth_date: "1985-05-05", on_behalf_of: null }),
      expect.objectContaining({ team: "Export Eagles", on_behalf_of: "Farah Secret", declared_birth_date: "2015-01-02", enrolled_by_you: true }),
    ]);
    expect(await revokeGuardianship(await guardianship(p, former), { userId: former.id, name: former.name }, "Moved away")).toMatchObject({ ok: true });
    // Since: the team is renamed, and the other guardian takes the child off.
    expect(await updateTeam(coach.id, t.value.id, { name: "Export Falcons" })).toMatchObject({ ok: true });
    expect(await leaveTeam(other.id, t.value.id, p)).toMatchObject({ ok: true });
    const out = (await exportCustomerData(former.id))!;
    const teams = out.teams as Record<string, unknown>[];
    // Their own place, as theirs; the enrolment as their own act, with the team as it was named then and when they agreed.
    expect(teams).toEqual([
      expect.objectContaining({ declared_birth_date: "1985-05-05", on_behalf_of: null, status: "member" }),
      { record: "you put a child on a team, and no longer act for them", enrolled_at: expect.any(String), guardian_agreed_at: expect.any(String), team_when_enrolled: "Export Eagles" },
    ]);
    const enrolment = JSON.stringify(teams[1]);
    for (const secret of ["Farah", "2015-01-02", "woman", "Falcons", "left"]) expect(enrolment).not.toContain(secret);
    // Nothing was deleted to keep it out: the child's place and history stay, and the other guardian's export has them.
    expect(await getDb().prepare("SELECT status, acting_user_id FROM team_members WHERE participant_id = ?").all(p)).toEqual([{ status: "left", acting_user_id: former.id }]);
    expect((await participantHistory(p)).map((e) => e.action)).toEqual(expect.arrayContaining(["team.joined", "team.left"]));
    const theirs = (await exportCustomerData(other.id))!.teams as Record<string, unknown>[];
    expect(theirs).toEqual([expect.objectContaining({ on_behalf_of: "Farah Secret", status: "left", enrolled_by_you: false })]);
  });
});

describe("a former guardian who is also the captain, and safeguarding over a captain's sight (ADR 0102)", () => {
  it("a captain who ended their own guardianship sees the child as captain only: the name on the roster, nothing a guardian has", async () => {
    const k1 = await adult("Captain Kassim");
    const t = await createTeam(k1.id, { name: "Overlap Owls", sport: "badminton" });
    if (!t.ok) throw new Error(t.error);
    const co = await adult("Co Guardian");
    const p = await child(k1, "Gina Overlap", co);
    expect((await addOwnChild(k1.id, t.value.id, p, { birthDate: "2014-02-02" })).ok).toBe(true);
    expect((await teamView(t.value.id, k1.id))!.roster!.find((m) => m.junior)).toMatchObject({ name: "Gina Overlap", mine: true, participantId: p });
    expect(await revokeGuardianship(await guardianship(p, k1), { userId: k1.id, name: k1.name }, "Handing over")).toMatchObject({ ok: true });
    const view = (await teamView(t.value.id, k1.id))!;
    const g = view.roster!.find((m) => m.junior)!;
    expect(g).toMatchObject({ name: "Gina Overlap", mine: false });
    expect(g.participantId).toBeUndefined();
    expect(view.mine).toEqual([expect.objectContaining({ participantId: null, role: "captain" })]);
    // As a guardian they do nothing now; as captain they may still take the child off.
    expect(await setMemberDetails(k1.id, g.id, { gender: "woman" })).toMatchObject({ ok: false, code: "TM_NOT_MEMBER" });
    expect(await leaveTeam(k1.id, t.value.id, p)).toMatchObject({ ok: false, code: "TM_NOT_MEMBER" });
    expect((await myMatches(k1.id)).some((m) => m.forName === "Gina Overlap")).toBe(false);
    // Their export holds the enrolment as their own act, not the child.
    expect(JSON.stringify((await exportCustomerData(k1.id))!.teams)).not.toContain("Gina");
    // The co-guardian acts for her.
    expect((await teamView(t.value.id, co.id))!.mine).toEqual([expect.objectContaining({ participantId: p })]);
    expect((await removeMember(k1.id, t.value.id, g.id)).ok).toBe(true);
  });

  it("a captain whose guardianship of the child is paused for review, or ended by staff, sees them as a junior player, in the team, the league and what they are told", async () => {
    const k2 = await adult("Captain Kamal");
    const t = await createTeam(k2.id, { name: "Overlap Otters", sport: "badminton" });
    if (!t.ok) throw new Error(t.error);
    const co = await adult("Other Hana");
    const p = await child(k2, "Hana Protected", co);
    expect((await addOwnChild(k2.id, t.value.id, p)).ok).toBe(true);
    await join(t.value.id, k2, await adult("Adult Member"));
    const lg = await createTeamLeague({ venueId, name: "Overlap League", sport: "badminton", startsOn: addDays(today, 60), endsOn: addDays(today, 200), courtIds: courts, rosterMin: 1 }, ownerId);
    if (!lg.ok) throw new Error(lg.error);
    const roster = (await teamView(t.value.id, k2.id))!.roster!;
    expect(await enterTeam(k2.id, lg.value.id, { teamId: t.value.id, memberIds: roster.map((m) => m.id) })).toMatchObject({ ok: true });
    const leagueSees = async () => (await teamLeagueDetail(lg.value.id, { viewerId: k2.id }))!.entered.flatMap((e) => e.roster ?? []).filter((r) => r.junior).map((r) => r.name);
    expect(await leagueSees()).toEqual(["Hana Protected"]);
    // Paused by the platform's owner while they review it: the step outranks the captaincy.
    const g = await guardianship(p, k2);
    expect(await reviewGuardian({ owner: true }, owner, p, g, "suspend", "Safeguarding concern raised")).toEqual({ ok: true });
    const hidden = async () => {
      const view = (await teamView(t.value.id, k2.id))!;
      const junior = view.roster!.find((m) => m.junior)!;
      expect(junior).toMatchObject({ name: null, mine: false });
      expect(junior.participantId).toBeUndefined();
      expect(JSON.stringify(view)).not.toContain("Hana");
      expect(await leagueSees()).toEqual([""]);
      expect(JSON.stringify(await teamLeagueDetail(lg.value.id, { viewerId: k2.id }))).not.toContain("Hana");
      // Staff still see her; her other guardian sees her as theirs.
      expect(await leagueNamesOf(lg.value.id)).toContain("Hana Protected");
      expect((await teamView(t.value.id, co.id))!.roster!.find((m) => m.junior)!.name).toBe("Hana Protected");
    };
    await hidden();
    // Ended by staff: the same.
    expect(await revokeGuardianship(g, { owner: true, participantId: p, admin: owner }, "Safeguarding decision")).toMatchObject({ ok: true });
    await hidden();
    // What the captain is told when her guardian takes her off does not name her: a junior player.
    const before = await mails(k2);
    expect(await leaveTeam(co.id, t.value.id, p)).toMatchObject({ ok: true });
    expect(await mails(k2)).toBeGreaterThan(before);
    const told = (await getDb().prepare("SELECT params FROM messages WHERE recipient = ? ORDER BY id DESC LIMIT 1").get(k2.email)) as { params: string };
    expect(told.params).not.toContain("Hana");
    expect(told.params).toContain("a junior player");
  });
});

async function leagueNamesOf(id: number): Promise<string[]> {
  const d = (await teamLeagueDetail(id, { forStaff: true }))!;
  return d.entered.flatMap((e) => (e.roster ?? []).map((r) => r.name));
}
