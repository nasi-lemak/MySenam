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
import { acceptInvite, createInvite, revokeGuardianship } from "../src/lib/participants";
import { saveProfile } from "../src/lib/player-profiles";
import { mayViewSubject, myRatings, setEventRated } from "../src/lib/ratings";
import { createCourt, createVenue } from "../src/lib/store";
import { createTeamLeague, decideFixture, enterTeam, generateFixtures, setLineup, teamLeagueDetail } from "../src/lib/team-leagues";
import { acceptInvitation, createInviteLink, createTeam, leaveTeam, myTeams, setMemberDetails, teamHistory, teamView, type Team } from "../src/lib/teams";
import { addDays, todayISO } from "../src/lib/time";

/**
 * S41: a child on a team is reached through whoever acts for the child now (`TEAM_MEMBER_FOR`, lib/participants.ts; ADR 0102), never
 * through having put them on (`team_members.acting_user_id`, kept as history). A guardian whose guardianship was revoked, or paused by a
 * manager, sees none of the child's team, even having enrolled them: not the team, its fixtures on *Your matches* or the calendar feed,
 * its ratings, its messages, or the child's name in a league; is not emailed about it; and can no longer act for the child on it. A
 * guardian who still acts sees all of it (other guardians, succession and the rest: tests/team-guardian-succession.test.ts).
 */

vi.setConfig({ testTimeout: 120_000 });

let ownerId: number;
let venueId: number;
let courts: number[];
let n = 0;
const today = todayISO();

async function adult(name: string): Promise<User> {
  n++;
  const made = await registerUser({ name, email: `fg${n}@former-guardian.test`, phone: `01376${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET phone_verified_at = datetime('now'), verified_phone = phone WHERE id = ?").run(made.user.id);
  await saveProfile(made.user.id, { adult: true });
  return made.user;
}

/** A child the mother manages, with `guardian` a second guardian by invitation: the one who will act for the child on the team. */
async function childWithSecondGuardian(mother: User, guardian: User, name: string): Promise<{ participantId: number; guardianshipId: number }> {
  const made = await addManaged(mother.id, { displayName: name, relationship: "parent", authority: true }, mother.name);
  if (!made.ok) throw new Error(made.error);
  const { code } = (await createInvite(mother, made.person.id, "guardian")) as { code: string };
  const accepted = await acceptInvite(guardian, { code, relationship: "parent", authority: true });
  if (!accepted.ok || accepted.as !== "guardian") throw new Error(JSON.stringify(accepted));
  const g = (await getDb().prepare("SELECT id FROM participant_guardians WHERE participant_id = ? AND user_id = ?").get(made.person.id, guardian.id)) as { id: number };
  return { participantId: made.person.id, guardianshipId: g.id };
}

async function join(teamId: number, captain: User, who: User, participantId?: number): Promise<void> {
  const link = await createInviteLink(captain.id, teamId);
  if (!link.ok) throw new Error(link.error);
  const done = await acceptInvitation(who, new URL(link.value.link).searchParams.get("token"), participantId ? { participantId } : {});
  if (!done.ok) throw new Error(done.error);
}

const KID_REVOKED = "Nurul Aisyah Kamal";
const KID_PAUSED = "Danial Hakim Rosli";
const KID_LIVE = "Mei Ling Tan";

let kids: Team;
let rivals: Team;
let leagueId: number;
let kidsCaptain: User;
/** Put a child on the team and has had the guardianship revoked; not on the team themself. */
let revoked: User;
/** Plays on the team themself, put a child on it, and has had the guardianship paused by a manager. */
let paused: User;
/** Put a child on the team and still acts for them. */
let live: User;
let revokedKid: { participantId: number; guardianshipId: number };
let pausedKid: { participantId: number; guardianshipId: number };
let scheduledFixture: number;

beforeAll(async () => {
  await ensureBootstrapAdmin();
  ownerId = (await listAdmins())[0].id;
  const v = await createVenue({ name: "Arena Keluarga", area: "PJ", address: "x", phone: "0391110041" });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  courts = [];
  for (const name of ["Court 1", "Court 2"]) {
    const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 30 });
    if (!c.ok) throw new Error("court");
    courts.push(c.court.id);
  }

  kidsCaptain = await adult("Coach Farid");
  const made = await createTeam(kidsCaptain.id, { name: "Junior Smashers", sport: "badminton" });
  if (!made.ok) throw new Error(made.error);
  kids = made.value;
  revoked = await adult("Kamal Former");
  paused = await adult("Rosli Paused");
  live = await adult("Tan Current");
  revokedKid = await childWithSecondGuardian(await adult("Siti Mother"), revoked, KID_REVOKED);
  pausedKid = await childWithSecondGuardian(await adult("Aminah Mother"), paused, KID_PAUSED);
  const liveKid = await childWithSecondGuardian(await adult("Lim Mother"), live, KID_LIVE);
  await join(kids.id, kidsCaptain, revoked, revokedKid.participantId);
  await join(kids.id, kidsCaptain, paused);
  await join(kids.id, kidsCaptain, paused, pausedKid.participantId);
  await join(kids.id, kidsCaptain, live, liveKid.participantId);

  const rivalCaptain = await adult("Rival Captain");
  const r = await createTeam(rivalCaptain.id, { name: "Rival Rackets", sport: "badminton" });
  if (!r.ok) throw new Error(r.error);
  rivals = r.value;
  await join(rivals.id, rivalCaptain, await adult("Rival Player"));

  const startsOn = addDays(today, 30);
  const lg = await createTeamLeague({ venueId, name: "Family League", sport: "badminton", startsOn, endsOn: addDays(startsOn, 200), courtIds: courts, rosterMin: 2, legs: 2 }, ownerId);
  if (!lg.ok) throw new Error(lg.error);
  leagueId = lg.value.id;
  expect(await setEventRated("team_league", leagueId, true)).toMatchObject({ ok: true });
  const kidsRoster = (await teamView(kids.id, kidsCaptain.id))!.roster!;
  const rivalRoster = (await teamView(rivals.id, rivalCaptain.id))!.roster!;
  expect(await enterTeam(kidsCaptain.id, leagueId, { teamId: kids.id, memberIds: kidsRoster.map((m) => m.id) })).toMatchObject({ ok: true });
  expect(await enterTeam(rivalCaptain.id, leagueId, { teamId: rivals.id, memberIds: rivalRoster.map((m) => m.id) })).toMatchObject({ ok: true });
  expect(await generateFixtures(leagueId, [0, 1].map((i) => ({ date: addDays(startsOn, i * 7), startMin: 19 * 60 })))).toMatchObject({ ok: true });

  // The first fixture is played with all three children in the kids' lineup and decided, so the teams have ratings; the second is still to come.
  const fixtures = (await teamLeagueDetail(leagueId, { forStaff: true }))!.fixtures;
  expect(fixtures.length).toBe(2);
  const [first, second] = fixtures;
  scheduledFixture = second.id;
  const kidsSide = first.home.name === kids.name ? "home" : "away";
  const juniorId = (name: string) => kidsRoster.find((m) => m.name === name)!.id;
  const picks = [{ rubber: 1, memberIds: [juniorId(KID_REVOKED)] }, { rubber: 2, memberIds: [juniorId(KID_PAUSED), juniorId(KID_LIVE)] }, { rubber: 3, memberIds: [juniorId(KID_LIVE)] }];
  expect(await setLineup(kidsCaptain.id, first.id, picks)).toMatchObject({ ok: true });
  const r1 = rivalRoster.map((m) => m.id);
  expect(await setLineup(rivalCaptain.id, first.id, [{ rubber: 1, memberIds: [r1[0]] }, { rubber: 2, memberIds: r1 }, { rubber: 3, memberIds: [r1[1]] }])).toMatchObject({ ok: true });
  const win = kidsSide === "home" ? "home" : "away";
  const score = win === "home" ? "21-10, 21-12" : "10-21, 12-21";
  expect((await decideFixture(first.id, ownerId, { rubbers: [1, 2, 3].map(() => ({ winner: win, score })) })).ok).toBe(true);
});

/** Every name a league view shows on the kids' roster and in its lineups. */
async function leagueNames(viewerId: number): Promise<string[]> {
  const d = (await teamLeagueDetail(leagueId, { viewerId }))!;
  return [...d.entered.flatMap((e) => (e.roster ?? []).map((r) => r.name)), ...d.fixtures.flatMap((f) => (f.lineup ?? []).map((l) => l.name))];
}

async function sees(user: User, kid: string) {
  const matches = (await myMatches(user.id)).filter((m) => m.kind === "team_league");
  return {
    team: (await myTeams(user.id)).some((t) => t.id === kids.id),
    view: (await teamView(kids.id, user.id))?.roster !== undefined,
    history: (await teamHistory(user.id, kids.id)).ok,
    fixtures: matches.length,
    forKid: matches.some((m) => m.forName === kid),
    feed: (await matchFeed(user.id)).includes(kid.split(" ")[0]),
    ratings: (await myRatings(user.id)).teams.some((t) => t.teamId === kids.id),
    mayViewRating: await mayViewSubject(user.id, { kind: "team", id: kids.id }),
    seat: (await contextOf("team", kids.id))!.seats.some((s) => s.userId === user.id),
    named: (await leagueNames(user.id)).includes(kid),
  };
}

const everything = { team: true, view: true, history: true, fixtures: 1, forKid: true, feed: true, ratings: true, mayViewRating: true, seat: true, named: true };

describe("a guardian who no longer acts for a child on a team (S41)", () => {
  it("sees the child's team, fixtures, ratings and name while the guardianship is live", async () => {
    expect(await sees(revoked, KID_REVOKED)).toEqual(everything);
    expect(await sees(live, KID_LIVE)).toEqual(everything);
    // Playing on the team themself: their own fixture, not for the child.
    expect(await sees(paused, KID_PAUSED)).toEqual({ ...everything, forKid: false, feed: false });
    expect((await teamView(kids.id, revoked.id))!.mine).toEqual([expect.objectContaining({ participantId: revokedKid.participantId })]);
  });

  it("once revoked, sees none of it, and can no longer act for the child on the team", async () => {
    expect(await revokeGuardianship(revokedKid.guardianshipId, { userId: revoked.id, name: revoked.name }, "Moved away")).toMatchObject({ ok: true });
    expect(await sees(revoked, KID_REVOKED)).toEqual({
      team: false,
      view: false,
      history: false,
      fixtures: 0,
      forKid: false,
      feed: false,
      ratings: false,
      mayViewRating: false,
      seat: false,
      named: false,
    });
    expect(JSON.stringify(await myMatches(revoked.id))).not.toContain("Nurul");
    expect(await matchFeed(revoked.id)).not.toContain("Nurul");
    expect(JSON.stringify(await teamLeagueDetail(leagueId, { viewerId: revoked.id }))).not.toContain("Nurul");
    // The team is not published: to the former guardian it is not found at all.
    expect(await teamView(kids.id, revoked.id)).toBeNull();
    // Acting for the child on the team: refused, as for anybody not on it.
    const kidMember = (await teamView(kids.id, kidsCaptain.id))!.roster!.find((m) => m.name === KID_REVOKED)!.id;
    expect(await setMemberDetails(revoked.id, kidMember, { gender: "woman" })).toMatchObject({ ok: false, code: "TM_NOT_MEMBER" });
    expect(await leaveTeam(revoked.id, kids.id, revokedKid.participantId)).toMatchObject({ ok: false, code: "TM_NOT_MEMBER" });
    // The child is still on the team: the captain sees them by name, and a guardian who still acts is unaffected.
    expect((await teamView(kids.id, kidsCaptain.id))!.roster!.some((m) => m.name === KID_REVOKED)).toBe(true);
    expect(await sees(live, KID_LIVE)).toEqual(everything);
  });

  it("is not emailed about the child's team once revoked; a guardian who still acts is", async () => {
    const count = async (u: User) => ((await getDb().prepare("SELECT COUNT(*)::int AS n FROM messages WHERE recipient = ?").get(u.email)) as { n: number }).n;
    const before = { revoked: await count(revoked), live: await count(live) };
    const kidsRoster = (await teamView(kids.id, kidsCaptain.id))!.roster!;
    const id = (name: string) => kidsRoster.find((m) => m.name === name)!.id;
    const picks = [{ rubber: 1, memberIds: [id(KID_REVOKED)] }, { rubber: 2, memberIds: [id(KID_REVOKED), id(KID_LIVE)] }, { rubber: 3, memberIds: [id(KID_LIVE)] }];
    expect(await setLineup(kidsCaptain.id, scheduledFixture, picks)).toMatchObject({ ok: true });
    expect(await count(revoked)).toBe(before.revoked);
    expect(await count(live)).toBeGreaterThan(before.live);
  });

  it("paused by a manager: keeps their own place on the team, and sees the child as any other member does", async () => {
    expect(await reviewGuardian({ owner: true }, { id: null, name: "Platform owner" }, pausedKid.participantId, pausedKid.guardianshipId, "suspend", "Reported as a mistake")).toEqual({ ok: true });
    // Their own place: the team, its fixtures, ratings and messages stay theirs.
    expect(await sees(paused, KID_PAUSED)).toEqual({ ...everything, forKid: false, feed: false, named: false });
    // The child is no longer theirs on it: not among their own rows, and named as to any other member (not at all).
    const view = (await teamView(kids.id, paused.id))!;
    expect(view.mine).toEqual([expect.objectContaining({ participantId: null })]);
    const child = view.roster!.find((m) => m.junior && m.mine === false && m.name === null && m.participantId === undefined);
    expect(child).toBeDefined();
    expect(JSON.stringify(view)).not.toContain("Danial");
    expect(JSON.stringify(await teamLeagueDetail(leagueId, { viewerId: paused.id }))).not.toContain("Danial");
    expect(await leaveTeam(paused.id, kids.id, pausedKid.participantId)).toMatchObject({ ok: false, code: "TM_NOT_MEMBER" });
  });
});
