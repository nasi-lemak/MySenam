import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import { ADMIN_SESSION_COOKIE, createAdmin, createAdminSession, ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { registerUser, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { reviewGuardian } from "../src/lib/guardian-requests";
import { addManaged } from "../src/lib/managed-people";
import { acceptInvite, createInvite, revokeGuardianship } from "../src/lib/participants";
import type { PeopleAttention } from "../src/lib/people-attention";
import { saveProfile } from "../src/lib/player-profiles";
import { eraseCustomer } from "../src/lib/privacy";
import { createCourt, createVenue } from "../src/lib/store";
import { createTeamLeague, enterTeam } from "../src/lib/team-leagues";
import { acceptInvitation, createInviteLink, createTeam, removeMember, teamView, type Team } from "../src/lib/teams";
import { addDays, todayISO } from "../src/lib/time";
import { GET as attentionGet } from "../src/app/api/admin/attention/route";

/**
 * The owner's decision of 11 December 2026 (ADR 0102): "Children without guardians: Reuse the existing Needs Attention or appropriate
 * restricted administrative interface to surface these cases. Do not build a separate safeguarding management subsystem." A child on
 * an active team whom nobody acts for now is a line in the people block of needs-attention (`people.noGuardian`), for the platform
 * owner (every one) and the managers of a venue the team names or is entered at (theirs); never front desk, another venue's managers,
 * or a player. The line names the team and since when, nothing of the child; it goes when a guardian acts for the child again or the
 * child is off the team. Nothing is deleted.
 */

vi.setConfig({ testTimeout: 120_000 });

let n = 0;
let ownerId: number;
let venueA: number;
let venueB: number;
let ownerCookie: string;
let managerA: string;
let managerB: string;
let deskA: string;
const owner = { id: null, name: "Platform owner" };

async function adult(name: string): Promise<User> {
  n++;
  const made = await registerUser({ name, email: `ng${n}@no-guardian.test`, phone: `01391${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET phone_verified_at = datetime('now'), verified_phone = phone WHERE id = ?").run(made.user.id);
  await saveProfile(made.user.id, { adult: true });
  return made.user;
}

async function child(parent: User, name: string, second?: User): Promise<number> {
  const made = await addManaged(parent.id, { displayName: name, relationship: "parent", authority: true }, parent.name);
  if (!made.ok) throw new Error(made.error);
  if (second) await addGuardian(parent, made.person.id, second);
  return made.person.id;
}

async function addGuardian(by: User, participantId: number, who: User): Promise<void> {
  const { code } = (await createInvite(by, participantId, "guardian")) as { code: string };
  const accepted = await acceptInvite(who, { code, relationship: "parent", authority: true });
  if (!accepted.ok) throw new Error(JSON.stringify(accepted));
}

async function join(t: Team, captain: User, who: User, participantId?: number): Promise<void> {
  const link = await createInviteLink(captain.id, t.id);
  if (!link.ok) throw new Error(link.error);
  const done = await acceptInvitation(who, new URL(link.value.link).searchParams.get("token"), participantId ? { participantId } : {});
  if (!done.ok) throw new Error(done.error);
}

const guardianship = async (participantId: number, user: User) =>
  ((await getDb().prepare("SELECT id FROM participant_guardians WHERE participant_id = ? AND user_id = ? ORDER BY id DESC LIMIT 1").get(participantId, user.id)) as { id: number }).id;

const people = async (cookie: string) => {
  const res = await attentionGet(new NextRequest("http://localhost/api/admin/attention", { headers: { cookie } }));
  expect(res.status).toBe(200);
  return ((await res.json()) as { people: PeopleAttention }).people;
};
/** The teams named on the no-guardian lines this staff member sees (null: not theirs to see at all). */
const lines = async (cookie: string) => (await people(cookie)).noGuardian?.map((x) => x.team) ?? null;

let capA: User;
let labelled: Team;
let entered: Team;
let unplaced: Team;

beforeAll(async () => {
  await ensureBootstrapAdmin();
  ownerId = (await listAdmins())[0].id;
  const a = await createVenue({ name: "Waris Arena A", area: "PJ", address: "1", phone: "0391110201" });
  const b = await createVenue({ name: "Waris Arena B", area: "PJ", address: "2", phone: "0391110202" });
  if (!a.ok || !b.ok) throw new Error("venue");
  venueA = a.venue.id;
  venueB = b.venue.id;
  const courts: number[] = [];
  for (const name of ["B1", "B2"]) {
    const c = await createCourt({ venueId: venueB, name, sport: "badminton", offPeakRate: 20, peakRate: 30 });
    if (!c.ok) throw new Error("court");
    courts.push(c.court.id);
  }
  const ma = await createAdmin({ name: "Mina A", email: "ng-ma@no-guardian.test", password: "a long enough password", venueId: venueA, role: "manager" });
  const da = await createAdmin({ name: "Dev A", email: "ng-da@no-guardian.test", password: "a long enough password", venueId: venueA, role: "desk" });
  const mb = await createAdmin({ name: "Mo B", email: "ng-mb@no-guardian.test", password: "a long enough password", venueId: venueB, role: "manager" });
  if (!ma.ok || !da.ok || !mb.ok) throw new Error("admins");
  managerA = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(ma.admin.id)).token}`;
  deskA = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(da.admin.id)).token}`;
  managerB = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(mb.admin.id)).token}`;
  const ownerAdmin = (await listAdmins()).find((x) => x.venueId === null)!;
  ownerCookie = `${ADMIN_SESSION_COOKIE}=${(await createAdminSession(ownerAdmin.id)).token}`;

  capA = await adult("Coach Ana");
  // One team names venue A; one names no venue and is entered in a league at venue B; one names no venue and is entered nowhere.
  const t1 = await createTeam(capA.id, { name: "Labelled Lions", sport: "badminton", venueId: venueA });
  const t2 = await createTeam(capA.id, { name: "Entered Eagles", sport: "badminton" });
  const t3 = await createTeam(capA.id, { name: "Unplaced Owls", sport: "badminton" });
  if (!t1.ok || !t2.ok || !t3.ok) throw new Error("teams");
  [labelled, entered, unplaced] = [t1.value, t2.value, t3.value];
  const lg = await createTeamLeague({ venueId: venueB, name: "Waris B League", sport: "badminton", startsOn: addDays(todayISO(), 40), endsOn: addDays(todayISO(), 200), courtIds: courts, rosterMin: 1 }, ownerId);
  if (!lg.ok) throw new Error(lg.error);
  const capRow = (await teamView(entered.id, capA.id))!.roster![0].id;
  expect((await enterTeam(capA.id, lg.value.id, { teamId: entered.id, memberIds: [capRow] })).ok).toBe(true);
});

describe("a child on a team nobody acts for, under needs-attention (ADR 0102)", () => {
  it("appears when the last guardian goes, to the owner and the venue's managers only, naming the team and since when and nothing of the child", async () => {
    const mum = await adult("Mum Lina");
    const dad = await adult("Dad Lina");
    const lina = await child(mum, "Lina Secret", dad);
    await join(labelled, capA, mum, lina);
    expect(await lines(ownerCookie)).not.toContain("Labelled Lions");
    // One of two guardians revoked: somebody still acts for her. Nothing to review.
    expect(await revokeGuardianship(await guardianship(lina, mum), { userId: mum.id, name: mum.name }, "Moved away")).toMatchObject({ ok: true });
    expect(await lines(ownerCookie)).not.toContain("Labelled Lions");
    // The last one revoked: the line appears.
    expect(await revokeGuardianship(await guardianship(lina, dad), { userId: dad.id, name: dad.name }, "Not my child")).toMatchObject({ ok: true });
    const seen = (await people(ownerCookie)).noGuardian!.find((x) => x.team === "Labelled Lions")!;
    expect(seen).toEqual({ teamId: labelled.id, team: "Labelled Lions", venueName: "Waris Arena A", since: expect.any(String) });
    expect(seen.since.slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
    expect(await lines(managerA)).toContain("Labelled Lions");
    // Not another venue's managers, not front desk (null: not theirs to see).
    expect(await lines(managerB)).not.toContain("Labelled Lions");
    expect((await people(deskA)).noGuardian).toBeNull();
    // Nothing of the child: not her name, her participant id or what was declared for her.
    const raw = JSON.stringify([await people(ownerCookie), await people(managerA)]);
    expect(raw).not.toContain("Lina");
    expect(raw).not.toContain(`"participantId":${lina}`);
    // Not a player's: the route is for staff.
    expect((await attentionGet(new NextRequest("http://localhost/api/admin/attention"))).status).toBe(401);
    // A guardian recorded for her (replaced; the recording routes, a manager's exception or a guardian's account taking over a
    // relationship staff recorded, have their own tests): the line goes, for everybody.
    const aunt = await adult("Aunt Lina");
    await getDb()
      .prepare(
        `INSERT INTO participant_guardians (participant_id, user_id, relationship, authority_declared_at, provenance, recorded_by_name)
         VALUES (?, ?, 'guardian', now(), 'staff_review', 'Mina A')`
      )
      .run(lina, aunt.id);
    expect(await lines(ownerCookie)).not.toContain("Labelled Lions");
    expect(await lines(managerA)).not.toContain("Labelled Lions");
    // She stayed on the team throughout: nothing was deleted.
    expect(await getDb().prepare("SELECT status FROM team_members WHERE participant_id = ?").get(lina)).toEqual({ status: "member" });
  });

  it("suspended: a guardianship paused for review shows the line to the managers of the venue the team is entered at; confirmed, it goes", async () => {
    const pa = await adult("Pa Mika");
    const mika = await child(pa, "Mika Hidden");
    await join(entered, capA, pa, mika);
    const g = await guardianship(mika, pa);
    expect(await reviewGuardian({ owner: true }, owner, mika, g, "suspend", "Reported as a mistake")).toEqual({ ok: true });
    expect(await lines(ownerCookie)).toContain("Entered Eagles");
    expect(await lines(managerB)).toContain("Entered Eagles");
    expect(await lines(managerA)).not.toContain("Entered Eagles");
    expect((await people(managerB)).noGuardian!.find((x) => x.team === "Entered Eagles")!.venueName).toBeNull();
    expect(JSON.stringify(await people(managerB))).not.toContain("Mika");
    expect(await reviewGuardian({ owner: true }, owner, mika, g, "confirm", "Checked with the family")).toEqual({ ok: true });
    expect(await lines(ownerCookie)).not.toContain("Entered Eagles");
    expect(await lines(managerB)).not.toContain("Entered Eagles");
  });

  it("an only guardian's account erased: the child is kept on the team, the line is the owner's alone (no venue), and goes when the captain takes her off", async () => {
    const only = await adult("Only Nur");
    const nur = await child(only, "Nur Kept");
    await join(unplaced, capA, only, nur);
    expect(await eraseCustomer(only.id)).toMatchObject({ ok: true });
    // Kept, flagged, and in the child's own history when that began; the closed account is not named.
    expect(await getDb().prepare("SELECT status FROM team_members WHERE participant_id = ?").get(nur)).toEqual({ status: "member" });
    expect(await getDb().prepare("SELECT action, actor_name FROM participant_events WHERE participant_id = ? AND action = 'guardian.account_closed'").all(nur)).toEqual([
      { action: "guardian.account_closed", actor_name: "MySenam" },
    ]);
    const line = (await people(ownerCookie)).noGuardian!.find((x) => x.team === "Unplaced Owls")!;
    expect(line).toMatchObject({ venueName: null });
    expect(await lines(managerA)).not.toContain("Unplaced Owls");
    expect(await lines(managerB)).not.toContain("Unplaced Owls");
    // The captain reviews it and takes her off: the line goes, and the place is kept as history (nothing deleted).
    const row = (await teamView(unplaced.id, capA.id))!.roster!.find((m) => m.needsGuardian)!;
    expect((await removeMember(capA.id, unplaced.id, row.id)).ok).toBe(true);
    expect(await lines(ownerCookie)).not.toContain("Unplaced Owls");
    expect(await getDb().prepare("SELECT status FROM team_members WHERE participant_id = ?").get(nur)).toEqual({ status: "removed" });
  });

  it("is not shown for a child on an archived team, nor for a child somebody acts for", async () => {
    const t = await createTeam(capA.id, { name: "Archived Ants", sport: "badminton", venueId: venueA });
    if (!t.ok) throw new Error(t.error);
    const g1 = await adult("Gee Ants");
    const ant = await child(g1, "Ant Child");
    await join(t.value, capA, g1, ant);
    expect(await revokeGuardianship(await guardianship(ant, g1), { userId: g1.id, name: g1.name }, "Not mine")).toMatchObject({ ok: true });
    expect(await lines(managerA)).toContain("Archived Ants");
    await getDb().prepare("UPDATE teams SET status = 'archived' WHERE id = ?").run(t.value.id);
    expect(await lines(managerA)).not.toContain("Archived Ants");
    expect(await lines(ownerCookie)).not.toContain("Archived Ants");
  });
});
