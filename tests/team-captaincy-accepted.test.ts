import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

import { NextRequest } from "next/server";
import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { addManaged } from "../src/lib/managed-people";
import { acceptInvite, createInvite, revokeGuardianship } from "../src/lib/participants";
import { saveProfile } from "../src/lib/player-profiles";
import { eraseCustomer } from "../src/lib/privacy";
import { listVenues } from "../src/lib/store";
import { createTeamLeague, enterTeam, sideOfCaptain } from "../src/lib/team-leagues";
import {
  acceptInvitation,
  addOwnChild,
  answerCaptainProposal,
  archiveTeam,
  createInviteLink,
  createTeam,
  leaveTeam,
  MAX_TEAMS_PER_CAPTAIN,
  proposeCaptain,
  removeMember,
  teamHousekeeping,
  teamView,
  withdrawCaptainProposal,
  type Team,
} from "../src/lib/teams";
import { addDays, todayISO } from "../src/lib/time";
import * as teamRoute from "../src/app/api/teams/[id]/route";

/**
 * The owner's decision of 11 December 2026 (ADR 0102): "Require the proposed new captain to accept the responsibility rather than
 * automatically appointing them." A captain asks a member; nothing changes until they accept; the captain may withdraw, the member
 * decline; the request lapses when the member leaves, is taken off, is erased or no longer says they are an adult. A team whose
 * captain's account is erased has no captain until a member it asks accepts. A child is never captain. Every step is emailed.
 */

vi.setConfig({ testTimeout: 120_000 });

let n = 0;
let ownerId: number;
let venueId: number;
let courts: number[];
const owner = { id: null, name: "Platform owner" };

async function adult(name: string, isAdult: boolean | null = true): Promise<User> {
  n++;
  const made = await registerUser({ name, email: `cap${n}@captaincy.test`, phone: `01390${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET phone_verified_at = datetime('now'), verified_phone = phone WHERE id = ?").run(made.user.id);
  if (isAdult !== null) await saveProfile(made.user.id, { adult: isAdult });
  return made.user;
}

async function team(captain: User, name = `Captaincy Club ${n}`): Promise<Team> {
  const made = await createTeam(captain.id, { name, sport: "badminton" });
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

async function join(t: Team, captain: User, who: User, input: { participantId?: number } = {}): Promise<void> {
  const link = await createInviteLink(captain.id, t.id);
  if (!link.ok) throw new Error(link.error);
  const done = await acceptInvitation(who, new URL(link.value.link).searchParams.get("token"), input);
  if (!done.ok) throw new Error(done.error);
}

async function child(parent: User, name: string, second?: User): Promise<number> {
  const made = await addManaged(parent.id, { displayName: name, relationship: "parent", authority: true }, parent.name);
  if (!made.ok) throw new Error(made.error);
  if (second) {
    const { code } = (await createInvite(parent, made.person.id, "guardian")) as { code: string };
    const accepted = await acceptInvite(second, { code, relationship: "parent", authority: true });
    if (!accepted.ok) throw new Error(JSON.stringify(accepted));
  }
  return made.person.id;
}

const guardianship = async (participantId: number, user: User) =>
  ((await getDb().prepare("SELECT id FROM participant_guardians WHERE participant_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1").get(participantId, user.id)) as { id: number }).id;

/** The subjects of the emails an address was sent, oldest first. */
const subjects = async (u: User) => ((await getDb().prepare("SELECT subject FROM messages WHERE recipient = ? ORDER BY id").all(u.email)) as { subject: string | null }[]).map((r) => r.subject ?? "");

const idOf = async (t: Team, viewer: User, name: string) => (await teamView(t.id, viewer.id))!.roster!.find((m) => m.name === name)!.id;
const captainOf = async (t: Team) => ((await getDb().prepare("SELECT captain_user_id FROM teams WHERE id = ?").get(t.id)) as { captain_user_id: number | null }).captain_user_id;

beforeAll(async () => {
  await ensureBootstrapAdmin();
  ownerId = (await listAdmins())[0].id;
  const venue = (await listVenues())[0];
  venueId = venue.id;
  courts = venue.courts.filter((c) => c.sport === "badminton").slice(0, 2).map((c) => c.id);
});

describe("a captain asking a member to take the team on", () => {
  it("changes nothing until they accept; then they are captain, and both are told", async () => {
    const cap = await adult("Nadia Captain");
    const ben = await adult("Ben Member");
    const chloe = await adult("Chloe Member");
    const t = await team(cap);
    await join(t, cap, ben);
    await join(t, cap, chloe);
    const benId = await idOf(t, cap, "Ben");
    expect(await proposeCaptain(ben.id, t.id, benId)).toMatchObject({ ok: false, code: "TM_CAPTAIN_ONLY" });
    const asked = await proposeCaptain(cap.id, t.id, benId);
    expect(asked).toMatchObject({ ok: true, value: { isCaptain: true, captainProposal: { memberId: benId, name: "Ben", toYou: false } } });
    // Nadia is captain still: she manages the team; Ben does not yet.
    expect(await captainOf(t)).toBe(cap.id);
    expect((await teamView(t.id, ben.id))!).toMatchObject({ isCaptain: false, captainProposal: { memberId: benId, toYou: true, by: "Nadia" } });
    expect(await createInviteLink(ben.id, t.id)).toMatchObject({ ok: false, code: "TM_CAPTAIN_ONLY" });
    // Nobody else on the team sees the request.
    expect((await teamView(t.id, chloe.id))!.captainProposal).toBeUndefined();
    expect(await subjects(ben)).toContain(`Nadia asks you to captain ${t.name}`);
    // Chloe cannot accept a request made to Ben.
    expect(await answerCaptainProposal(chloe.id, t.id, true)).toMatchObject({ ok: false, code: "TM_NO_CAPTAIN_PROPOSAL", status: 404 });
    // A second request waits for the first to be withdrawn; asking Ben again changes nothing.
    expect(await proposeCaptain(cap.id, t.id, await idOf(t, cap, "Chloe"))).toMatchObject({ ok: false, code: "TM_CAPTAIN_ASKED" });
    expect(await proposeCaptain(cap.id, t.id, benId)).toMatchObject({ ok: true });
    expect((await subjects(ben)).filter((s) => s.startsWith("Nadia asks you"))).toHaveLength(1);
    // Ben accepts: he is captain; Nadia a member; the request is gone.
    const done = await answerCaptainProposal(ben.id, t.id, true);
    expect(done).toMatchObject({ ok: true, value: { isCaptain: true } });
    expect(await captainOf(t)).toBe(ben.id);
    const roles = (await teamView(t.id, ben.id))!.roster!.map((m) => [m.name, m.role]);
    expect(roles).toEqual(expect.arrayContaining([["Ben", "captain"], ["Nadia", "member"], ["Chloe", "member"]]));
    expect((await teamView(t.id, ben.id))!.captainProposal).toBeUndefined();
    expect(await subjects(ben)).toContain(`You are now captain of ${t.name}`);
    expect(await subjects(cap)).toContain(`Ben is now captain of ${t.name}`);
    // Answering again: nothing is waiting.
    expect(await answerCaptainProposal(ben.id, t.id, true)).toMatchObject({ ok: false, code: "TM_NO_CAPTAIN_PROPOSAL" });
  });

  it("declined: nothing changes and the captain is told; withdrawn: the member is told, and cannot accept it", async () => {
    const cap = await adult("Omar Captain");
    const dina = await adult("Dina Member");
    const t = await team(cap);
    await join(t, cap, dina);
    const dinaId = await idOf(t, cap, "Dina");
    expect(await withdrawCaptainProposal(cap.id, t.id)).toMatchObject({ ok: false, code: "TM_NO_CAPTAIN_PROPOSAL" });
    expect((await proposeCaptain(cap.id, t.id, dinaId)).ok).toBe(true);
    expect(await answerCaptainProposal(dina.id, t.id, false)).toMatchObject({ ok: true, value: { isCaptain: false } });
    expect(await captainOf(t)).toBe(cap.id);
    expect((await teamView(t.id, cap.id))!.captainProposal).toBeUndefined();
    expect(await subjects(cap)).toContain(`Dina declined to captain ${t.name}`);
    // Asked again, then the captain withdraws it.
    expect((await proposeCaptain(cap.id, t.id, dinaId)).ok).toBe(true);
    expect(await withdrawCaptainProposal(dina.id, t.id)).toMatchObject({ ok: false, code: "TM_CAPTAIN_ONLY" });
    expect(await withdrawCaptainProposal(cap.id, t.id)).toMatchObject({ ok: true, value: { isCaptain: true } });
    expect(await subjects(dina)).toContain(`You are no longer asked to captain ${t.name}`);
    expect(await answerCaptainProposal(dina.id, t.id, true)).toMatchObject({ ok: false, code: "TM_NO_CAPTAIN_PROPOSAL" });
    expect(await captainOf(t)).toBe(cap.id);
  });

  it("lapses when the member leaves, is taken off, no longer says they are an adult, or the team is archived", async () => {
    const cap = await adult("Priya Captain");
    const [e1, e2, e3, e4] = await Promise.all(["Eli Leaver", "Fay Removed", "Gus Unsaid", "Hui Archived"].map((x) => adult(x)));
    const t = await team(cap);
    for (const u of [e1, e2, e3, e4]) await join(t, cap, u);
    // Leaves.
    expect((await proposeCaptain(cap.id, t.id, await idOf(t, cap, "Eli"))).ok).toBe(true);
    expect((await leaveTeam(e1.id, t.id)).ok).toBe(true);
    expect((await teamView(t.id, cap.id))!.captainProposal).toBeUndefined();
    expect(await answerCaptainProposal(e1.id, t.id, true)).toMatchObject({ ok: false, code: "TM_NO_CAPTAIN_PROPOSAL" });
    // Taken off.
    const fay = await idOf(t, cap, "Fay");
    expect((await proposeCaptain(cap.id, t.id, fay)).ok).toBe(true);
    expect((await removeMember(cap.id, t.id, fay)).ok).toBe(true);
    expect((await teamView(t.id, cap.id))!.captainProposal).toBeUndefined();
    expect(await answerCaptainProposal(e2.id, t.id, true)).toMatchObject({ ok: false, code: "TM_NO_CAPTAIN_PROPOSAL" });
    // No longer says they are an adult: the request reads as gone, and another may be made.
    expect((await proposeCaptain(cap.id, t.id, await idOf(t, cap, "Gus"))).ok).toBe(true);
    await saveProfile(e3.id, { adult: false });
    expect((await teamView(t.id, cap.id))!.captainProposal).toBeUndefined();
    expect(await answerCaptainProposal(e3.id, t.id, true)).toMatchObject({ ok: false, code: "TM_NO_CAPTAIN_PROPOSAL" });
    expect(await captainOf(t)).toBe(cap.id);
    // Archived: it goes with the team.
    expect((await proposeCaptain(cap.id, t.id, await idOf(t, cap, "Hui"))).ok).toBe(true);
    expect((await archiveTeam(cap.id, t.id)).ok).toBe(true);
    expect(await answerCaptainProposal(e4.id, t.id, true)).toMatchObject({ ok: false, code: "TM_NO_CAPTAIN_PROPOSAL" });
    expect(await captainOf(t)).toBe(cap.id);
  });

  it("is never made to a child, nor to an account that has not said it is an adult", async () => {
    const cap = await adult("Rina Captain");
    const t = await team(cap);
    const kid = await child(cap, "Kiki Junior");
    expect((await addOwnChild(cap.id, t.id, kid)).ok).toBe(true);
    const unsaid = await adult("Umar Unsaid", null);
    // An account that has not said it is an adult cannot join; one that said so, then took it back, is on but cannot be asked.
    const later = await adult("Vic Later");
    await join(t, cap, later);
    await saveProfile(later.id, { adult: false });
    const roster = (await teamView(t.id, cap.id))!.roster!;
    expect(await proposeCaptain(cap.id, t.id, roster.find((m) => m.junior)!.id)).toMatchObject({ ok: false, code: "TM_TRANSFER_TO" });
    expect(await proposeCaptain(cap.id, t.id, roster.find((m) => m.name === "Vic")!.id)).toMatchObject({ ok: false, code: "TM_TRANSFER_TO" });
    expect(await proposeCaptain(cap.id, t.id, roster.find((m) => m.role === "captain")!.id)).toMatchObject({ ok: false, code: "TM_TRANSFER_TO" });
    expect(await proposeCaptain(cap.id, t.id, 999_999)).toMatchObject({ ok: false, code: "TM_NOT_MEMBER" });
    expect(await answerCaptainProposal(unsaid.id, t.id, true)).toMatchObject({ ok: false, code: "TM_NO_CAPTAIN_PROPOSAL" });
  });

  it("is accepted only within the limit of teams one person captains, and not onto a second active team of the same name", async () => {
    const cap = await adult("Sam Captain");
    const busy = await adult("Tia Busy");
    const t = await team(cap, "Same Name Smashers");
    await join(t, cap, busy);
    // Tia already captains a team of that name: refused, and nothing changes.
    const own = await team(busy, "Same Name Smashers");
    expect((await proposeCaptain(cap.id, t.id, await idOf(t, cap, "Tia"))).ok).toBe(true);
    expect(await answerCaptainProposal(busy.id, t.id, true)).toMatchObject({ ok: false, code: "TM_NAME_TAKEN" });
    expect(await captainOf(t)).toBe(cap.id);
    // At the limit: refused too.
    expect((await archiveTeam(busy.id, own.id)).ok).toBe(true);
    for (let i = 0; i < MAX_TEAMS_PER_CAPTAIN; i++) await team(busy, `Tia's Team ${i}`);
    expect(await answerCaptainProposal(busy.id, t.id, true)).toMatchObject({ ok: false, code: "TM_TOO_MANY" });
    expect(await captainOf(t)).toBe(cap.id);
  });

  it("refuses a captaincy that would give one account two teams in the same active league (B156)", async () => {
    const cap = await adult("Arun Captain");
    const other = await adult("Bela Captain");
    const mate = await adult("Chen Mate");
    const rivalMate = await adult("Dina Mate");
    const t = await team(cap, "Arun League Team");
    const rival = await team(other, "Bela League Team");
    await join(t, cap, other);
    await join(t, cap, mate);
    await join(rival, other, rivalMate);
    const lg = await createTeamLeague({ venueId, name: `Fair Captaincy League ${n}`, sport: "badminton", startsOn: addDays(todayISO(), 40), endsOn: addDays(todayISO(), 200), courtIds: courts, rosterMin: 1 }, ownerId);
    if (!lg.ok) throw new Error(lg.error);
    const first = await enterTeam(cap.id, lg.value.id, { teamId: t.id, memberIds: [await idOf(t, cap, "Chen")] });
    const second = await enterTeam(other.id, lg.value.id, { teamId: rival.id, memberIds: [await idOf(rival, other, "Dina")] });
    if (!first.ok || !second.ok) throw new Error("league entries");
    expect((await proposeCaptain(cap.id, t.id, await idOf(t, cap, "Bela"))).ok).toBe(true);
    expect(await answerCaptainProposal(other.id, t.id, true)).toMatchObject({ ok: false, code: "TL_CAPTAIN_TWICE" });
    expect(await captainOf(t)).toBe(cap.id);
    expect(await captainOf(rival)).toBe(other.id);
    expect((await teamView(t.id, other.id))!.captainProposal).toMatchObject({ toYou: true });
    // A historical conflicting captaincy must also grant neither side's actions.
    const sides = { home_team: first.value.leagueTeamId, away_team: second.value.leagueTeamId };
    expect(await sideOfCaptain(sides, cap.id)).toMatchObject({ side: "home" });
    await getDb().prepare("UPDATE teams SET captain_user_id = ? WHERE id = ?").run(other.id, t.id);
    try {
      expect(await sideOfCaptain(sides, other.id)).toBeNull();
    } finally {
      await getDb().prepare("UPDATE teams SET captain_user_id = ? WHERE id = ?").run(cap.id, t.id);
    }
  });

  it("is asked and answered through the team's route", async () => {
    const cap = await adult("Wan Captain");
    const yan = await adult("Yan Member");
    const t = await team(cap);
    await join(t, cap, yan);
    const as = async (u: User) => `${SESSION_COOKIE}=${(await createSession(u.id)).token}`;
    const post = async (u: User, body: unknown) =>
      teamRoute.POST(new NextRequest(`http://localhost/api/teams/${t.id}`, { method: "POST", headers: { "content-type": "application/json", cookie: await as(u) }, body: JSON.stringify(body) }), {
        params: Promise.resolve({ id: String(t.id) }),
      });
    const yanId = await idOf(t, cap, "Yan");
    expect((await post(yan, { action: "askCaptain", memberId: yanId })).status).toBe(403);
    const asked = await post(cap, { action: "askCaptain", memberId: yanId });
    expect(asked.status).toBe(200);
    expect(((await asked.json()) as { team: Team }).team.captainProposal).toMatchObject({ memberId: yanId });
    expect((await post(cap, { action: "acceptCaptain" })).status).toBe(404);
    const accepted = await post(yan, { action: "acceptCaptain" });
    expect(accepted.status).toBe(200);
    expect(((await accepted.json()) as { team: Team }).team.isCaptain).toBe(true);
    expect(await captainOf(t)).toBe(yan.id);
    expect((await post(yan, { action: "transfer", memberId: yanId })).status).toBe(400);
  });
});

describe("a team whose captain's account is erased", () => {
  it("has no captain; the longest-standing adult member is asked, the next when one declines, and it is archived with nobody left", async () => {
    const cap = await adult("Zara Captain");
    const [a, b, c] = await Promise.all(["Ali First", "Bea Second", "Cai Third"].map((x) => adult(x)));
    const t = await team(cap);
    for (const u of [a, b, c]) await join(t, cap, u);
    const lg = await createTeamLeague({ venueId, name: `Erasure League ${n}`, sport: "badminton", startsOn: addDays(todayISO(), 40), endsOn: addDays(todayISO(), 200), courtIds: courts, rosterMin: 1 }, ownerId);
    if (!lg.ok) throw new Error(lg.error);
    expect((await enterTeam(cap.id, lg.value.id, { teamId: t.id, memberIds: [await idOf(t, cap, "Ali")] })).ok).toBe(true);
    expect(await eraseCustomer(cap.id)).toMatchObject({ ok: true });
    // Nobody is appointed: no captain, and Ali, the longest-standing adult, is asked by the app.
    expect(await captainOf(t)).toBeNull();
    expect((await teamView(t.id, a.id))!).toMatchObject({ isCaptain: false, captainName: null, captainProposal: { toYou: true, by: null } });
    expect((await teamView(t.id, b.id))!.captainProposal).toBeUndefined();
    expect(await subjects(a)).toContain(`${t.name} needs a captain`);
    // Ali declines: Bea is asked. Bea leaves before answering: Cai is asked.
    expect((await answerCaptainProposal(a.id, t.id, false)).ok).toBe(true);
    expect((await teamView(t.id, b.id))!.captainProposal).toMatchObject({ toYou: true, by: null });
    expect((await leaveTeam(b.id, t.id)).ok).toBe(true);
    expect((await teamView(t.id, c.id))!.captainProposal).toMatchObject({ toYou: true });
    expect(await subjects(c)).toContain(`${t.name} needs a captain`);
    // Cai declines and nobody is left to ask: archived, withdrawn from the league, the members told why.
    expect((await answerCaptainProposal(c.id, t.id, false)).ok).toBe(true);
    expect(await getDb().prepare("SELECT status, captain_user_id, proposed_captain_member_id FROM teams WHERE id = ?").get(t.id)).toEqual({
      status: "archived",
      captain_user_id: null,
      proposed_captain_member_id: null,
    });
    expect(((await getDb().prepare("SELECT status FROM team_league_teams WHERE team_id = ?").get(t.id)) as { status: string }).status).not.toBe("entered");
    expect(await subjects(a)).toContain(`${t.name} has been archived: nobody took it on`);
    // The members stay members: nothing deleted.
    expect(((await getDb().prepare("SELECT COUNT(*)::int AS n FROM team_members WHERE team_id = ? AND status = 'member'").get(t.id)) as { n: number }).n).toBe(2);
  });

  it("drops a request the captain had made and asks in order of joining; an asked member's erasure, or one who stops saying they are an adult, moves it on", async () => {
    const cap = await adult("Hana Captain");
    const [a, b, c] = await Promise.all(["Ian First", "Jo Next", "Kai Last"].map((x) => adult(x)));
    const t = await team(cap);
    for (const u of [a, b, c]) await join(t, cap, u);
    expect((await proposeCaptain(cap.id, t.id, await idOf(t, cap, "Jo"))).ok).toBe(true);
    expect(await eraseCustomer(cap.id)).toMatchObject({ ok: true });
    // The captain's request goes with them: Ian, the longest-standing adult, is asked by the app.
    expect((await teamView(t.id, a.id))!.captainProposal).toMatchObject({ toYou: true, by: null });
    expect((await teamView(t.id, b.id))!.captainProposal).toBeUndefined();
    // Ian declines: Jo is asked; Jo's account is erased: the next after Jo, Kai, is asked.
    expect((await answerCaptainProposal(a.id, t.id, false)).ok).toBe(true);
    expect((await teamView(t.id, b.id))!.captainProposal).toMatchObject({ toYou: true, by: null });
    expect(await eraseCustomer(b.id)).toMatchObject({ ok: true });
    expect((await teamView(t.id, c.id))!.captainProposal).toMatchObject({ toYou: true });
    // Kai stops saying they are an adult: the request lapses, and housekeeping asks the next (none after Kai: the team is archived).
    await saveProfile(c.id, { adult: false });
    expect((await teamHousekeeping()).captaincies).toBeGreaterThanOrEqual(1);
    expect(((await getDb().prepare("SELECT status FROM teams WHERE id = ?").get(t.id)) as { status: string }).status).toBe("archived");
  });
});

describe("captaincy and a child's guardians (ADR 0102)", () => {
  it("a former guardian who accepts the captaincy sees the child as captain only; one kept from the child by a safeguarding step sees a junior player", async () => {
    const cap = await adult("Lim Captain");
    const ended = await adult("Mona Ended");
    const kept = await adult("Nora Kept");
    const other = await adult("Otto Guardian");
    const t = await team(cap);
    await join(t, cap, ended);
    await join(t, cap, kept);
    const p1 = await child(ended, "Pia Child", other);
    const p2 = await child(kept, "Quin Child", other);
    await join(t, cap, ended, { participantId: p1 });
    await join(t, cap, kept, { participantId: p2 });
    // Mona ends her own guardianship; Nora's is ended by staff.
    expect(await revokeGuardianship(await guardianship(p1, ended), { userId: ended.id, name: ended.name }, "Moved away")).toMatchObject({ ok: true });
    expect(await revokeGuardianship(await guardianship(p2, kept), { owner: true, participantId: p2, admin: owner }, "Safeguarding decision")).toMatchObject({ ok: true });
    // The request names no child to either of them.
    expect((await proposeCaptain(cap.id, t.id, await idOf(t, cap, "Mona"))).ok).toBe(true);
    const params = ((await getDb().prepare("SELECT params FROM messages WHERE recipient = ? ORDER BY id DESC LIMIT 1").get(ended.email)) as { params: string }).params;
    expect(params).not.toContain("Pia");
    // Before accepting, Mona sees the children as an ordinary member does.
    expect((await teamView(t.id, ended.id))!.roster!.filter((m) => m.junior).every((m) => m.name === null)).toBe(true);
    expect((await answerCaptainProposal(ended.id, t.id, true)).ok).toBe(true);
    const asMona = (await teamView(t.id, ended.id))!.roster!.filter((m) => m.junior);
    expect(asMona.map((m) => m.name).sort()).toEqual(["Pia Child", "Quin Child"]);
    expect(asMona.every((m) => m.participantId === undefined && m.mine === false)).toBe(true);
    // Nora, asked and accepting in turn, is kept from Quin by the staff decision: a junior player to her, as captain.
    expect((await proposeCaptain(ended.id, t.id, await idOf(t, ended, "Nora"))).ok).toBe(true);
    expect((await answerCaptainProposal(kept.id, t.id, true)).ok).toBe(true);
    const asNora = (await teamView(t.id, kept.id))!;
    expect(asNora.isCaptain).toBe(true);
    expect(asNora.roster!.filter((m) => m.junior).map((m) => m.name).sort()).toEqual(["Pia Child", null].sort());
    expect(JSON.stringify(asNora)).not.toContain("Quin");
    // A child is never asked: the request is for members with an account of their own.
    const quin = asNora.roster!.find((m) => m.junior && m.name === null)!;
    expect(await proposeCaptain(kept.id, t.id, quin.id)).toMatchObject({ ok: false, code: "TM_TRANSFER_TO" });
  });
});
