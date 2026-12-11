import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { registerUser, type User } from "../src/lib/auth";
import { guardianEntrant, isEntrantRefusal } from "../src/lib/competition-entrants";
import { getDb } from "../src/lib/db";
import { createLadder, joinAs as joinLadderAs } from "../src/lib/ladders";
import { createLeague, joinAs as joinLeagueAs, startSeason } from "../src/lib/leagues";
import { addManaged } from "../src/lib/managed-people";
import { acceptInvite, createInvite, revokeGuardianship } from "../src/lib/participants";
import { saveProfile } from "../src/lib/player-profiles";
import { exportCustomerData } from "../src/lib/privacy";
import { createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { createTournament, enterAs, type TournamentInput } from "../src/lib/tournaments";

/**
 * S42 (ADR 0102): a former guardian's general data export. The tournament entries, box-league places and ladder places an account
 * made for a child it no longer acts for are kept as its own act (what it entered, where, when, what it paid and when it agreed),
 * and hold nothing of the child's now: no name, declared date of birth, status, box, finish, rank or challenges. A guardian who
 * still acts for the child they entered gets the full rows, and nothing is deleted to keep the child out of the former guardian's export.
 */

vi.setConfig({ testTimeout: 120_000 });

let ownerId: number;
let venueId: number;
let courts: number[];
let n = 0;
const today = todayISO();

async function adult(name: string): Promise<User> {
  n++;
  const made = await registerUser({ name, email: `fx${n}@former-entries.test`, phone: `01378${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET phone_verified_at = datetime('now'), verified_phone = phone WHERE id = ?").run(made.user.id);
  await saveProfile(made.user.id, { adult: true });
  return made.user;
}

beforeAll(async () => {
  await ensureBootstrapAdmin();
  ownerId = (await listAdmins())[0].id;
  const v = await createVenue({ name: "Arena Eksport", area: "PJ", address: "x", phone: "0391110146" });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  courts = [];
  for (const name of ["Court 1", "Court 2"]) {
    const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 30 });
    if (!c.ok) throw new Error("court");
    courts.push(c.court.id);
  }
});

describe("a former guardian's export of the competitions they entered a child in (S42)", () => {
  it("keeps the entries as their own acts with nothing of the child's, while a guardian who still acts keeps the full rows", async () => {
    const former = await adult("Former Entrant");
    const other = await adult("Staying Guardian");
    const made = await addManaged(former.id, { displayName: "Hana Rahsia", relationship: "parent", authority: true }, former.name);
    if (!made.ok) throw new Error(made.error);
    const kid = made.person.id;
    const { code } = (await createInvite(former, kid, "guardian")) as { code: string };
    expect(await acceptInvite(other, { code, relationship: "parent", authority: true })).toMatchObject({ ok: true });
    const entrant = await guardianEntrant(former, kid);
    if (isEntrantRefusal(entrant)) throw new Error(entrant.error);

    // A tournament, a box league with its season under way, and a junior ladder, each entered by the former guardian.
    const day = addDays(today, 5);
    const t = await createTournament(
      { venueId, name: "Kejohanan Lama", sport: "badminton", format: "knockout", teamSize: 1, level: null, entryFee: 0, maxEntries: 8, startsOn: day, endsOn: day, startHour: 9, endHour: 21, courtIds: courts, resultsBy: "staff" } as TournamentInput,
      ownerId
    );
    if (!t.ok) throw new Error(t.error);
    expect(await enterAs(entrant, t.value.id)).toMatchObject({ ok: true });
    await getDb().prepare("UPDATE tournament_entries SET birth_date = '2014-03-04', paid_at = now() WHERE tournament_id = ?").run(t.value.id);
    const l = await createLeague({ venueId, name: "Liga Lama", sport: "badminton", teamSize: 1, level: null, fee: 0, startsOn: addDays(today, 1) }, ownerId);
    if (!l.ok) throw new Error(l.error);
    expect(await joinLeagueAs(entrant, l.value.id)).toMatchObject({ ok: true });
    const rival = await adult("Rival Liga");
    const rivalKid = await addManaged(rival.id, { displayName: "Rival Kid", relationship: "parent", authority: true }, rival.name);
    if (!rivalKid.ok) throw new Error(rivalKid.error);
    const rivalEntrant = await guardianEntrant(rival, rivalKid.person.id);
    if (isEntrantRefusal(rivalEntrant)) throw new Error(rivalEntrant.error);
    expect(await joinLeagueAs(rivalEntrant, l.value.id)).toMatchObject({ ok: true });
    expect(await (await import("../src/lib/leagues")).join(rival, l.value.id)).toMatchObject({ ok: true });
    const s = await startSeason(l.value.id, { startsOn: today }, today);
    if (!s.ok) throw new Error(s.error);
    const ld = await createLadder({ venueId, name: "Tangga Lama", sport: "badminton", teamSize: 1, level: null, audience: "juniors" }, ownerId);
    if (!ld.ok) throw new Error(ld.error);
    expect(await joinLadderAs(entrant, ld.value.id)).toMatchObject({ ok: true });

    // While they act for her, the rows are whole.
    const before = (await exportCustomerData(former.id))!;
    expect(before.tournaments).toEqual([expect.objectContaining({ tournament: "Kejohanan Lama", entered_as: "Hana Rahsia", declared_birth_date: "2014-03-04" })]);
    expect(before.leagues).toEqual([expect.objectContaining({ league: "Liga Lama", playing_as: "Hana Rahsia", season: 1 })]);
    expect(before.ladders).toEqual([expect.objectContaining({ ladder: "Tangga Lama", playing_as: "Hana Rahsia", rank_now: 1 })]);

    const g = (await getDb().prepare("SELECT id FROM participant_guardians WHERE participant_id = ? AND user_id = ?").get(kid, former.id)) as { id: number };
    expect(await revokeGuardianship(g.id, { userId: former.id, name: former.name }, "Moved away")).toMatchObject({ ok: true });

    const after = (await exportCustomerData(former.id))!;
    const record = "you entered a child, and no longer act for them";
    expect(after.tournaments).toEqual([
      { record, tournament: "Kejohanan Lama", starts_on: day, venue: "Arena Eksport", entered_at: expect.anything(), paid_at: expect.anything(), guardian_consent_at: null },
    ]);
    expect(after.leagues).toEqual([{ record, league: "Liga Lama", venue: "Arena Eksport", joined_at: expect.anything(), paid_at: [] }]);
    expect(after.ladders).toEqual([{ record, ladder: "Tangga Lama", venue: "Arena Eksport", joined_at: expect.anything() }]);
    const acts = JSON.stringify([after.tournaments, after.leagues, after.ladders]);
    for (const secret of ["Hana", "Rahsia", "2014-03-04", "rank", "box_no", "status", "challenges", "playing_as", "entered_as"]) expect(acts).not.toContain(secret);

    // Nothing was deleted to keep her out of it: the rows stay, under the guardian who still acts for her.
    expect(await getDb().prepare("SELECT COUNT(*)::int AS n FROM tournament_entries WHERE participant_id = ?").get(kid)).toEqual({ n: 1 });
    expect(await getDb().prepare("SELECT COUNT(*)::int AS n FROM league_players WHERE participant_id = ?").get(kid)).toEqual({ n: 1 });
    expect(await getDb().prepare("SELECT COUNT(*)::int AS n FROM ladder_players WHERE participant_id = ?").get(kid)).toEqual({ n: 1 });

    // A rival who still acts for their own child keeps the full row.
    const rivals = (await exportCustomerData(rival.id))!;
    expect(rivals.leagues).toEqual([expect.objectContaining({ playing_as: "Rival Kid", box_no: 1 }), expect.objectContaining({ playing_as: "Rival Liga", box_no: 1 })]);
  });
});
