import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { registerUser, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { reviewGuardian } from "../src/lib/guardian-requests";
import { addManaged } from "../src/lib/managed-people";
import { acceptInvite, createInvite } from "../src/lib/participants";
import { saveProfile } from "../src/lib/player-profiles";
import { listVenues } from "../src/lib/store";
import { createTeamLeague, enterTeam, generateFixtures, setLineup, teamLeagueDetail } from "../src/lib/team-leagues";
import { acceptInvitation, addOwnChild, answerCaptainProposal, createInviteLink, createTeam, proposeCaptain, teamView, type Team } from "../src/lib/teams";
import { addDays, todayISO } from "../src/lib/time";
import { createTournament, enter, myEntry } from "../src/lib/tournaments";

/**
 * The owner's decision of 11 December 2026 (ADR 0102): "Captains may see the minimum identity information necessary for legitimate
 * roster management, subject to safeguarding restrictions." What a captain is given about a child: the child's name, whether facts
 * were declared (never the facts), when they joined, the *needs a guardian* flag, and the team member's id the roster is managed by;
 * no participant id, date of birth, gender or guardian. A safeguarding step on the captain's own guardianship outranks all of it,
 * in refusals too (a child on another team's roster, a lineup over the limit); and a captain who hands the team on no longer reads
 * a child's name on the entry they made.
 */

vi.setConfig({ testTimeout: 120_000 });

let n = 0;
let ownerId: number;
let venueId: number;
let courts: number[];
const owner = { id: null, name: "Platform owner" };
const today = todayISO();

async function adult(name: string): Promise<User> {
  n++;
  const made = await registerUser({ name, email: `min${n}@captain-minimum.test`, phone: `01392${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET phone_verified_at = datetime('now'), verified_phone = phone WHERE id = ?").run(made.user.id);
  await saveProfile(made.user.id, { adult: true });
  return made.user;
}

async function team(captain: User, name: string): Promise<Team> {
  const made = await createTeam(captain.id, { name, sport: "badminton" });
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

async function join(t: Team, captain: User, who: User, input: { participantId?: number; birthDate?: string; gender?: string } = {}): Promise<void> {
  const link = await createInviteLink(captain.id, t.id);
  if (!link.ok) throw new Error(link.error);
  const done = await acceptInvitation(who, new URL(link.value.link).searchParams.get("token"), input);
  if (!done.ok) throw new Error(done.error);
}

async function tournament(name: string) {
  const day = addDays(today, 20 + n);
  const made = await createTournament(
    { venueId, name, sport: "badminton", format: "knockout", teamSize: 1, entryKind: "team", roster: { min: 1, max: 4 }, level: null, entryFee: 0, maxEntries: 8, startsOn: day, endsOn: day, startHour: 9, endHour: 21, courtIds: courts },
    ownerId
  );
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

const guardianship = async (participantId: number, user: User) =>
  ((await getDb().prepare("SELECT id FROM participant_guardians WHERE participant_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1").get(participantId, user.id)) as { id: number }).id;

beforeAll(async () => {
  await ensureBootstrapAdmin();
  ownerId = (await listAdmins())[0].id;
  const venue = (await listVenues())[0];
  venueId = venue.id;
  courts = venue.courts.filter((c) => c.sport === "badminton").slice(0, 2).map((c) => c.id);
});

describe("what a captain is given about a child (decided 11 December 2026)", () => {
  it("the name, whether facts were declared, when they joined and the member's id: no participant id, date of birth, gender or guardian", async () => {
    const cap = await adult("Siti Captain");
    const parent = await adult("Rahim Parent");
    const t = await team(cap, "Minimum Mynas");
    const made = await addManaged(parent.id, { displayName: "Aina Minimum", relationship: "parent", authority: true }, parent.name);
    if (!made.ok) throw new Error(made.error);
    await join(t, cap, parent, { participantId: made.person.id, birthDate: "2014-03-09", gender: "woman" });
    const view = (await teamView(t.id, cap.id))!;
    const aina = view.roster!.find((m) => m.junior)!;
    expect(Object.keys(aina).sort()).toEqual(["birthDeclared", "genderDeclared", "id", "joinedAt", "junior", "mine", "name", "role"]);
    expect(aina).toMatchObject({ name: "Aina Minimum", birthDeclared: true, genderDeclared: true, mine: false });
    const raw = JSON.stringify(view);
    for (const hidden of ["2014-03-09", "woman", "Rahim", parent.email, parent.phone ?? "0139", `"participantId":${made.person.id}`]) expect(raw).not.toContain(hidden);
  });

  it("a captain kept from a child by a safeguarding step is not told the child's name in a refusal, nor on their own entry", async () => {
    const k = await adult("Kassim Captain");
    const g = await adult("Gita Guardian");
    const m = await adult("Mark Member");
    const made = await addManaged(k.id, { displayName: "Hana Protected", relationship: "parent", authority: true }, k.name);
    if (!made.ok) throw new Error(made.error);
    const hana = made.person.id;
    const { code } = (await createInvite(k, hana, "guardian")) as { code: string };
    expect((await acceptInvite(g, { code, relationship: "parent", authority: true })).ok).toBe(true);
    const mine = await team(k, "Kassim Kites");
    await join(mine, k, m);
    expect((await addOwnChild(k.id, mine.id, hana)).ok).toBe(true);
    const theirs = await team(g, "Gita Gulls");
    expect((await addOwnChild(g.id, theirs.id, hana)).ok).toBe(true);
    const roster = (await teamView(mine.id, k.id))!.roster!;
    const id = (name: string) => roster.find((r) => r.name === name)!.id;
    const kRow = roster.find((r) => r.role === "captain")!.id;

    // Kassim's own entry, made while he could name her: her name, for now.
    const cup = await tournament("Kites Cup");
    expect((await enter(k, cup.id, { teamId: mine.id, rosterMemberIds: [kRow, id("Hana Protected")] })).ok).toBe(true);
    expect((await myEntry(k.id, cup.id))!.roster).toEqual(expect.arrayContaining(["Hana Protected"]));
    // Gita enters her team, Hana on it, in another tournament and in a league; Kassim's team is in a second league.
    const shield = await tournament("Gulls Shield");
    const gRoster = (await teamView(theirs.id, g.id))!.roster!;
    expect((await enter(g, shield.id, { teamId: theirs.id, rosterMemberIds: gRoster.map((r) => r.id) })).ok).toBe(true);
    const lg1 = await createTeamLeague({ venueId, name: "Minimum League One", sport: "badminton", startsOn: addDays(today, 60), endsOn: addDays(today, 200), courtIds: courts, rosterMin: 1 }, ownerId);
    const lg2 = await createTeamLeague({ venueId, name: "Minimum League Two", sport: "badminton", startsOn: addDays(today, 60), endsOn: addDays(today, 200), courtIds: courts, rosterMin: 1, maxRubbersPerPlayer: 1 }, ownerId);
    if (!lg1.ok || !lg2.ok) throw new Error("leagues");
    expect((await enterTeam(g.id, lg1.value.id, { teamId: theirs.id, memberIds: gRoster.map((r) => r.id) })).ok).toBe(true);
    expect((await enterTeam(k.id, lg2.value.id, { teamId: mine.id, memberIds: [kRow, id("Hana Protected"), id("Mark")] })).ok).toBe(true);
    const rival = await adult("Rival Captain");
    const rt = await team(rival, "Rival Rooks");
    await join(rt, rival, await adult("Rival Player"));
    expect((await enterTeam(rival.id, lg2.value.id, { teamId: rt.id, memberIds: (await teamView(rt.id, rival.id))!.roster!.map((r) => r.id) })).ok).toBe(true);
    expect((await generateFixtures(lg2.value.id, [{ date: addDays(today, 60), startMin: 19 * 60 }])).ok).toBe(true);
    const fixture = (await teamLeagueDetail(lg2.value.id, { forStaff: true }))!.fixtures[0];

    // Before any step: the refusals name her to her captain, who may see her.
    expect(await enter(k, shield.id, { teamId: mine.id, rosterMemberIds: [kRow, id("Hana Protected")] })).toMatchObject({ ok: false, code: "TM_MEMBER_ENTERED", vars: { name: "Hana Protected" } });

    // The platform's owner pauses Kassim's guardianship while it is reviewed: from now on he is kept from her, as captain too.
    expect(await reviewGuardian({ owner: true }, owner, hana, await guardianship(hana, k), "suspend", "Safeguarding concern raised")).toEqual({ ok: true });
    const said = (r: unknown) => JSON.stringify(r);
    const entered = await enter(k, shield.id, { teamId: mine.id, rosterMemberIds: [kRow, id("Hana Protected")] });
    expect(entered).toMatchObject({ ok: false, code: "TM_MEMBER_ENTERED", vars: { name: "a junior player" } });
    expect(said(entered)).not.toContain("Hana");
    const elsewhere = await enterTeam(k.id, lg1.value.id, { teamId: mine.id, memberIds: [kRow, id("Hana Protected")] });
    expect(elsewhere).toMatchObject({ ok: false, code: "TL_MEMBER_ELSEWHERE", vars: { name: "a junior player" } });
    expect(said(elsewhere)).not.toContain("Hana");
    const tooMany = await setLineup(k.id, fixture.id, [
      { rubber: 1, memberIds: [id("Hana Protected")] },
      { rubber: 2, memberIds: [kRow, id("Mark")] },
      { rubber: 3, memberIds: [id("Hana Protected")] },
    ]);
    expect(tooMany).toMatchObject({ ok: false, code: "TL_LINEUP_TOO_MANY", vars: { name: "a junior player" } });
    expect(said(tooMany)).not.toContain("Hana");
    // His own entry no longer names her either; staff still see it whole.
    expect(said(await myEntry(k.id, cup.id))).not.toContain("Hana");
    expect((await myEntry(k.id, cup.id))!.roster).toEqual(expect.arrayContaining(["a junior player"]));
    // Gita, who acts for her, is told her name.
    const gEntered = await enter(g, cup.id, { teamId: theirs.id, rosterMemberIds: gRoster.map((r) => r.id) });
    expect(gEntered).toMatchObject({ ok: false, code: "TM_MEMBER_ENTERED", vars: { name: "Hana Protected" } });
  });

  it("a captain who hands the team on reads a child on the entry they made as a junior player; the new captain is not shown it as theirs", async () => {
    const c = await adult("Chen Captain");
    const p = await adult("Puan Parent");
    const t = await team(c, "Handover Herons");
    const made = await addManaged(p.id, { displayName: "Jaya Junior", relationship: "parent", authority: true }, p.name);
    if (!made.ok) throw new Error(made.error);
    await join(t, c, p);
    await join(t, c, p, { participantId: made.person.id });
    const roster = (await teamView(t.id, c.id))!.roster!;
    const cup = await tournament("Herons Cup");
    expect((await enter(c, cup.id, { teamId: t.id, rosterMemberIds: [roster.find((r) => r.role === "captain")!.id, roster.find((r) => r.junior)!.id] })).ok).toBe(true);
    expect((await myEntry(c.id, cup.id))!.roster).toContain("Jaya Junior");
    expect((await proposeCaptain(c.id, t.id, roster.find((r) => r.name === "Puan")!.id)).ok).toBe(true);
    // Asked, not yet accepted: Chen is captain still and still reads her name.
    expect((await myEntry(c.id, cup.id))!.roster).toContain("Jaya Junior");
    expect((await answerCaptainProposal(p.id, t.id, true)).ok).toBe(true);
    expect((await myEntry(c.id, cup.id))!.roster).not.toContain("Jaya Junior");
    expect((await myEntry(c.id, cup.id))!.roster).toContain("a junior player");
    expect(await myEntry(p.id, cup.id)).toBeNull();
  });
});
