import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { registerUser, type User } from "../src/lib/auth";
import { guardianEntrant, isEntrantRefusal } from "../src/lib/competition-entrants";
import { getDb } from "../src/lib/db";
import { addManaged } from "../src/lib/managed-people";
import { saveProfile } from "../src/lib/player-profiles";
import { eraseCustomer, exportCustomerData } from "../src/lib/privacy";
import { listVenues } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { acceptPartnerInvitation, previewPartnerInvitation } from "../src/lib/entry-partners";
import { endPlacePartner, invitePlacePartner, partneredPlaces, placePartnerState, withdrawPlaceInvitation } from "../src/lib/place-partners";
import {
  confirmResult,
  createLeague,
  decideResult,
  disputeResult,
  join as joinLeague,
  joinAs as joinLeagueAs,
  leagueDetail,
  leave as leaveLeague,
  managedLeague,
  myLeague,
  reportResult,
  startSeason,
  type LeagueInput,
} from "../src/lib/leagues";
import {
  answer,
  challenge,
  confirm as confirmLadder,
  createLadder,
  dispute as disputeLadder,
  join as joinLadder,
  leave as leaveLadder,
  myPlaces,
  partnerPlaces,
  report as reportLadder,
  type LadderInput,
} from "../src/lib/ladders";
import { myMatches } from "../src/lib/my-matches";

/**
 * A doubles partner with an account of their own in box leagues and ladders (lib/place-partners.ts;
 * docs/features/tournaments.md#a-partner-with-their-own-account-in-leagues-and-ladders): invited by the place's holder as a
 * tournament pair's partner is, accepted by a declared adult for themselves, then sent the place's emails, listed in their own
 * matches as partner, and reporting and answering the place's results as its holder does, never confirming their own side's
 * report. A guardian's league place for a child may invite an adult partner, who sees the child only as the public does.
 */

vi.setConfig({ testTimeout: 60_000 });

let adminId: number;
let venueId: number;
let n = 0;
const today = todayISO();

async function person(name: string, opts: { adult?: boolean | null } = {}): Promise<User> {
  n++;
  const made = await registerUser({ name, email: `pp${n}@places.test`, phone: `01374${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  if (opts.adult !== null) await saveProfile(made.user.id, { adult: opts.adult ?? true });
  return made.user;
}

function ok<T>(r: { ok: true; value: T } | { ok: false; error: string; code?: string }): T {
  if (!r.ok) throw new Error(`${r.error} (${r.code ?? ""})`);
  return r.value;
}

async function emailedToken(to: string): Promise<string> {
  const row = (await getDb().prepare("SELECT params, body FROM messages WHERE recipient = ? AND kind = 'account_email' ORDER BY id DESC LIMIT 1").get(to)) as { params: string };
  return new URL((JSON.parse(row.params) as { link: string }).link).searchParams.get("token")!;
}

const mail = async (to: string, after = 0) =>
  (await getDb().prepare("SELECT subject, body FROM messages WHERE kind = 'programme' AND recipient = ? AND id > ? ORDER BY id").all(to, after)) as { subject: string; body: string }[];
const lastId = async () => ((await getDb().prepare("SELECT COALESCE(MAX(id), 0) AS id FROM messages").get()) as { id: number }).id;

async function league(over: Partial<LeagueInput> = {}) {
  n++;
  return ok(await createLeague({ venueId, name: `Doubles Box ${n}`, sport: "badminton", teamSize: 2, level: null, fee: 20, startsOn: addDays(today, 1), ...over }, adminId));
}

async function ladder(over: Partial<LadderInput> = {}) {
  n++;
  return ok(await createLadder({ venueId, name: `Doubles Ladder ${n}`, sport: "badminton", teamSize: 2, level: null, ...over }, adminId));
}

/** The holder invites the partner and the partner accepts, through the one invitation page. */
async function partnered(holder: User, kind: "league" | "ladder", playerId: number, partner: User) {
  ok(await invitePlacePartner(holder, kind, playerId, partner.email));
  return ok(await acceptPartnerInvitation(partner, await emailedToken(partner.email)));
}

beforeAll(async () => {
  await ensureBootstrapAdmin();
  adminId = (await listAdmins())[0].id;
  venueId = (await listVenues())[0].id;
});

describe("in a box league", () => {
  it("is invited and accepted as a tournament pair's partner is, by a declared adult for themselves", async () => {
    const l = await league();
    const holder = await person("Hana Holder");
    const place = ok(await joinLeague(holder, l.id, { partnerName: "Kim Partner" })).id;
    const partner = await person("Kim Partner");
    // Only the holder's own pair's place, in a league running, by a declared adult.
    expect(await invitePlacePartner(partner, "league", place, "x@places.test")).toMatchObject({ ok: false, code: "PTP_NOT_YOURS" });
    const singles = await league({ teamSize: 1 });
    const solo = ok(await joinLeague(partner, singles.id)).id;
    expect(await invitePlacePartner(partner, "league", solo, "x@places.test")).toMatchObject({ ok: false, code: "PTP_NOT_PAIRS" });
    const young = await person("Not Said", { adult: null });
    const theirs = ok(await joinLeague(young, l.id, { partnerName: "Someone Else" })).id;
    expect(await invitePlacePartner(young, "league", theirs, "x@places.test")).toMatchObject({ ok: false, code: "PTN_ADULT_ONLY" });

    // The same answer whoever holds the address; a new invitation replaces the last, and one can be withdrawn.
    const a = ok(await invitePlacePartner(holder, "league", place, "nobody-has-this@places.test"));
    const b = ok(await invitePlacePartner(holder, "league", place, partner.email));
    expect(Object.keys(a)).toEqual(Object.keys(b));
    expect(b.invited).not.toBeNull();
    const token = await emailedToken(partner.email);
    // The holder's own account, a stranger's, or the address's account undeclared: the same refusal.
    expect(await acceptPartnerInvitation(holder, token)).toMatchObject({ ok: false, code: "PTN_INVITE_INVALID" });
    expect(await acceptPartnerInvitation(await person("Stranger"), token)).toMatchObject({ ok: false, code: "PTN_INVITE_INVALID" });
    expect(await previewPartnerInvitation(partner, token)).toMatchObject({ ok: true, value: { kind: "league", event: l.name, eventId: l.id, by: "Hana", canActFor: [] } });
    // A child is never the partner by this route.
    expect(await acceptPartnerInvitation(partner, token, { participantId: 1 })).toMatchObject({ ok: false, code: "PTP_NO_CHILD" });
    const telling = await lastId();
    expect(await acceptPartnerInvitation(partner, token)).toMatchObject({ ok: true, value: { kind: "league", eventId: l.id } });
    expect(await acceptPartnerInvitation(partner, token)).toMatchObject({ ok: false, code: "PTN_INVITE_INVALID" });
    const told = (await mail(holder.email, telling)).filter((m) => m.subject.startsWith("Your partner accepted"));
    expect(told).toHaveLength(1);
    expect(told[0].body).not.toContain("Kim");
    // The holder sees that it was accepted, never by whom; the partner is on the place.
    const state = (await myLeague(holder.id, l.id))!.partner!;
    expect(state.accepted).toMatchObject({ at: expect.any(String) });
    expect(state.accepted!.name).toBeUndefined();
    expect(await partneredPlaces(partner.id, "league", l.id)).toEqual([{ playerId: place, eventId: l.id }]);
    expect(await invitePlacePartner(holder, "league", place, "another@places.test")).toMatchObject({ ok: false, code: "PTN_HAVE" });
    expect(await withdrawPlaceInvitation(holder.id, "league", place)).toMatchObject({ ok: false, code: "PTN_INVITE_INVALID" });
  });

  it("sends the partner the place's emails, lists its matches as partner, and lets them report and answer for the side", async () => {
    const l = await league();
    const holder = await person("Aisyah Holder");
    const place = ok(await joinLeague(holder, l.id, { partnerName: "Mei Ling" })).id;
    const partner = await person("Mei Ling");
    await partnered(holder, "league", place, partner);
    const rival = await person("Rival Holder");
    const rivalPlace = ok(await joinLeague(rival, l.id, { partnerName: "Rival Partner" })).id;
    const third = await person("Third Holder");
    const thirdPlace = ok(await joinLeague(third, l.id, { partnerName: "Third Partner" })).id;

    // The season's start reaches both accounts of the place: the partner told whose place it is, and not of the holder's fee.
    const starting = await lastId();
    ok(await startSeason(l.id, { startsOn: today }, today));
    const toHolder = (await mail(holder.email, starting)).filter((m) => m.subject.includes("box"));
    const toPartner = (await mail(partner.email, starting)).filter((m) => m.subject.includes("box"));
    expect(toHolder).toHaveLength(1);
    expect(toPartner).toHaveLength(1);
    expect(toPartner[0].body).toContain("You are the partner on Aisyah Holder / Mei Ling.");
    expect(toHolder[0].body).toContain("RM");
    expect(toPartner[0].body).not.toContain("RM");

    // Their matches are among the partner's, as partner; the place's own matches are among the holder's as ever.
    const d = (await leagueDetail(l.id))!;
    const vsRival = d.matches.find((m) => [m.a, m.b].includes(place) && [m.a, m.b].includes(rivalPlace))!;
    const vsThird = d.matches.find((m) => [m.a, m.b].includes(place) && [m.a, m.b].includes(thirdPlace))!;
    const listed = (await myMatches(partner.id)).filter((m) => m.kind === "league");
    expect(listed.map((m) => m.key).sort()).toEqual([`league-${vsRival.id}`, `league-${vsThird.id}`].sort());
    expect(listed.every((m) => m.asPartner && m.forName === null)).toBe(true);
    expect(listed.find((m) => m.key === `league-${vsRival.id}`)!.opponent).toBe("Rival Holder / Rival Partner");

    // The partner reports; the other side is asked to confirm, and confirms.
    const reporting = await lastId();
    const reported = ok(await reportResult(partner.id, vsRival.id, { winner: place, score: "21-15, 21-18" }));
    expect(reported.reportedBy).toBe(place);
    expect((await mail(rival.email, reporting)).filter((m) => m.subject.includes("reported your match"))).toHaveLength(1);
    // Neither account of the reporting side confirms its own report.
    expect(await confirmResult(holder.id, vsRival.id, { version: reported.version })).toMatchObject({ ok: false });
    expect(await confirmResult(partner.id, vsRival.id, { version: reported.version })).toMatchObject({ ok: false });
    expect(await disputeResult(holder.id, vsRival.id, "not like that", { version: reported.version })).toMatchObject({ ok: false });
    ok(await confirmResult(rival.id, vsRival.id, { version: reported.version }));
    expect((await leagueDetail(l.id))!.matches.find((m) => m.id === vsRival.id)).toMatchObject({ status: "confirmed", winner: place });

    // The other side reports: the partner answers it for the place (a dispute here), as the holder could.
    const theirs = ok(await reportResult(third.id, vsThird.id, { winner: thirdPlace, score: "21-10, 21-10" }));
    expect((await mail(partner.email, reporting)).filter((m) => m.subject.includes("reported your match"))).toHaveLength(1);
    expect(await reportResult(partner.id, vsThird.id, { winner: place, score: "21-10, 21-10" })).toMatchObject({ ok: false });
    ok(await disputeResult(partner.id, vsThird.id, "We won that one", { version: theirs.version }));

    // Staff's decision is told to both accounts of the place, once each.
    const deciding = await lastId();
    ok(await decideResult(vsThird.id, adminId, { winner: place, score: "21-10, 21-10" }));
    expect(await mail(holder.email, deciding)).toHaveLength(1);
    expect(await mail(partner.email, deciding)).toHaveLength(1);

    // Someone who is not on either side answers for neither.
    expect(await reportResult((await person("Nobody Here")).id, vsThird.id, { winner: place, score: "21-1, 21-1" })).toMatchObject({ ok: false });
  });

  it("a guardian's place for a child may invite an adult, who sees the child only as the public does", async () => {
    const l = await league();
    const mum = await person("Puan Guardian");
    const kid = await addManaged(mum.id, { displayName: "Alya Binti Rahman", relationship: "parent", authority: true }, mum.name);
    if (!kid.ok) throw new Error(kid.error);
    const entrant = await guardianEntrant(mum, kid.person.id);
    if (isEntrantRefusal(entrant)) throw new Error(entrant.error);
    const place = ok(await joinLeagueAs(entrant, l.id, { partnerName: "Coach Daniel" })).id;
    const coach = await person("Coach Daniel");
    ok(await invitePlacePartner(mum, "league", place, coach.email));
    // The invitation does not name the child.
    const invite = (await getDb().prepare("SELECT params FROM messages WHERE recipient = ? AND kind = 'account_email' ORDER BY id DESC LIMIT 1").get(coach.email)) as { params: string };
    expect(invite.params).not.toContain("Alya");
    // A child is never invited: an account not declared an adult cannot accept.
    await saveProfile(coach.id, { adult: null });
    expect(await acceptPartnerInvitation(coach, await emailedToken(coach.email))).toMatchObject({ ok: false, code: "PTN_INVITE_INVALID" });
    await saveProfile(coach.id, { adult: true });
    const telling = await lastId();
    ok(await acceptPartnerInvitation(coach, await emailedToken(coach.email)));
    // The guardian is told, and sees, who accepted.
    const told = (await mail(mum.email, telling)).filter((m) => m.subject.startsWith("Your partner accepted"));
    expect(told[0].body).toContain("Coach Daniel accepted");
    expect((await managedLeague(mum.id, l.id))[0].partner!.accepted).toMatchObject({ name: "Coach Daniel" });
    // It is on the child's record, for the guardians who act for them.
    const logged = (await getDb().prepare("SELECT action, actor_name FROM participant_events WHERE participant_id = ? AND action = 'league.partner'").all(kid.person.id)) as { actor_name: string }[];
    expect(logged).toMatchObject([{ actor_name: "Coach Daniel" }]);

    const other = await person("Other Holder");
    const otherPlace = ok(await joinLeague(other, l.id, { partnerName: "Other Partner" })).id;
    await joinLeague(await person("Third Holder"), l.id, { partnerName: "Third Partner" });
    const starting = await lastId();
    ok(await startSeason(l.id, { startsOn: today }, today));
    // The partner's emails name the child's place as the public sees it; the guardian's keep the child's name for them.
    const toCoach = await mail(coach.email, starting);
    expect(toCoach).toHaveLength(1);
    expect(toCoach[0].body).toContain("You are the partner on Alya R. / Coach D.");
    expect(toCoach[0].body).not.toContain("Alya Binti Rahman");
    expect(toCoach[0].body).not.toContain("This place is for");
    expect((await mail(mum.email, starting))[0].body).toContain("This place is for Alya Binti Rahman");
    // On the page and in their matches, the partner reads only public names; their own matches carry no child's name.
    expect((await leagueDetail(l.id))!.people.find((p) => p.id === place)!.name).toBe("Alya R. / Coach D.");
    const listed = (await myMatches(coach.id)).filter((m) => m.kind === "league");
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.every((m) => m.asPartner && m.forName === null)).toBe(true);
    // The partner reports for the child's place; an email about it to the partner never carries the child's full name.
    const m = (await leagueDetail(l.id))!.matches.find((x) => [x.a, x.b].includes(place) && [x.a, x.b].includes(otherPlace))!;
    const reported = ok(await reportResult(other.id, m.id, { winner: otherPlace, score: "21-15, 21-18" }));
    const deciding = await lastId();
    ok(await confirmResult(coach.id, m.id, { version: reported.version }));
    ok(await decideResult(m.id, adminId, { winner: otherPlace, walkover: true }));
    const decided = await mail(coach.email, deciding);
    expect(decided).toHaveLength(1);
    expect(decided[0].body).toContain("Alya R.");
    expect(decided[0].body).not.toContain("Alya Binti Rahman");
  });

  it("either side takes the partner off; the place leaving ends it, and the partner is told", async () => {
    const l = await league();
    const holder = await person("End Holder");
    const place = ok(await joinLeague(holder, l.id, { partnerName: "End Partner" })).id;
    const partner = await person("End Partner");
    await partnered(holder, "league", place, partner);
    expect(await endPlacePartner((await person("Nobody")).id, "league", place)).toMatchObject({ ok: false, code: "PTP_NONE" });
    const ending = await lastId();
    ok(await endPlacePartner(holder.id, "league", place));
    expect((await mail(partner.email, ending)).filter((m) => m.subject.startsWith("Partner taken off"))).toHaveLength(1);
    expect(await partneredPlaces(partner.id, "league")).toEqual([]);

    await partnered(holder, "league", place, partner);
    const leaving = await lastId();
    ok(await endPlacePartner(partner.id, "league", place));
    expect((await mail(holder.email, leaving)).filter((m) => m.subject.startsWith("Partner taken off"))).toHaveLength(1);

    await partnered(holder, "league", place, partner);
    const going = await lastId();
    ok(await leaveLeague(place));
    expect((await mail(partner.email, going)).filter((m) => /has left it/.test(m.body))).toHaveLength(1);
    expect(await partneredPlaces(partner.id, "league")).toEqual([]);
    // Back again, the place has no partner: an old one does not come back with it.
    ok(await joinLeague(holder, l.id, { partnerName: "End Partner" }));
    expect(await placePartnerState("league", place)).toMatchObject({ accepted: null });
  });

  it("is in the partner's copy of their data, and goes when their account is erased", async () => {
    const l = await league();
    const holder = await person("Erase Holder");
    const place = ok(await joinLeague(holder, l.id, { partnerName: "Erase Partner" })).id;
    const partner = await person("Erase Partner");
    await partnered(holder, "league", place, partner);
    const data = (await exportCustomerData(partner.id)) as unknown as { placePartners: { kind: string; event: string }[] };
    expect(data.placePartners).toMatchObject([{ kind: "league", event: l.name }]);
    expect(await eraseCustomer(partner.id)).toMatchObject({ ok: true });
    const left = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM entry_partners WHERE user_id = ?").get(partner.id)) as { n: number };
    expect(left.n).toBe(0);
  });
});

describe("on a ladder", () => {
  it("is for an adult ladder's pairs: a junior ladder's partner would be a child, and is never invited", async () => {
    const juniors = await ladder({ audience: "juniors" });
    const mum = await person("Junior Mum");
    const kid = await addManaged(mum.id, { displayName: "Ilham Kid", relationship: "parent", authority: true }, mum.name);
    if (!kid.ok) throw new Error(kid.error);
    const entrant = await guardianEntrant(mum, kid.person.id);
    if (isEntrantRefusal(entrant)) throw new Error(entrant.error);
    const { joinAs } = await import("../src/lib/ladders");
    const place = ok(await joinAs(entrant, juniors.id, { partnerName: "Another Kid" })).playerId;
    expect(await invitePlacePartner(mum, "ladder", place, "x@places.test")).toMatchObject({ ok: false, code: "PTP_JUNIORS" });
  });

  it("the partner is sent the place's emails, sees its challenges, and reports and answers results only", async () => {
    const l = await ladder({ settings: { cooldownDays: 0 } });
    const top = await person("Top Holder");
    const topPlace = ok(await joinLadder(top, l.id, { adult: true, partnerName: "Top Partner" })).playerId;
    const low = await person("Low Holder");
    const lowPlace = ok(await joinLadder(low, l.id, { adult: true, partnerName: "Low Partner" })).playerId;
    const partner = await person("Top Partner");
    const accepted = await partnered(top, "ladder", topPlace, partner);
    expect(accepted).toMatchObject({ kind: "ladder", eventId: l.id });
    expect((await myPlaces(top.id, l.id))[0].partner!.accepted).toMatchObject({ at: expect.any(String) });

    // A challenge to the place reaches its partner too, told whose place it is.
    const challenging = await lastId();
    const made = ok(await challenge(low.id, l.id, lowPlace, topPlace));
    const told = await mail(partner.email, challenging);
    expect(told).toHaveLength(1);
    expect(told[0].body).toContain("You are the partner on Top Holder / Top Partner.");
    // Answering a challenge stays the holder's.
    expect(await answer(partner.id, made.id, { accept: true })).toMatchObject({ ok: false });
    ok(await answer(top.id, made.id, { accept: true }));

    // The partner sees the challenge as partner: nobody to challenge, no other side's number.
    const theirs = await partnerPlaces(partner.id, l.id);
    expect(theirs).toHaveLength(1);
    expect(theirs[0]).toMatchObject({ playerId: topPlace, asPartner: true, targets: [] });
    expect(theirs[0].open[0]).toMatchObject({ id: made.id, contact: null });
    expect((await myMatches(partner.id)).filter((m) => m.kind === "ladder")).toMatchObject([{ key: `ladder-${made.id}`, asPartner: true, opponent: "Low Holder / Low Partner" }]);

    // The partner reports; neither account of their side confirms it; the other side does.
    const reported = ok(await reportLadder(partner.id, made.id, { winner: topPlace, score: "21-10, 21-12" }));
    expect(await confirmLadder(partner.id, made.id, { version: reported.version })).toMatchObject({ ok: false, code: "LD_NOTHING_TO_CONFIRM" });
    expect(await confirmLadder(top.id, made.id, { version: reported.version })).toMatchObject({ ok: false, code: "LD_NOTHING_TO_CONFIRM" });
    expect(await disputeLadder(partner.id, made.id, "not so", { version: reported.version })).toMatchObject({ ok: false, code: "LD_NOTHING_TO_CONFIRM" });
    const settling = await lastId();
    ok(await confirmLadder(low.id, made.id, { version: reported.version }));
    // Where they stand now goes to the partner too.
    expect((await mail(partner.email, settling)).length).toBeGreaterThan(0);

    // A second challenge, reported by the other side: the partner answers it.
    const again = ok(await challenge(low.id, l.id, lowPlace, topPlace)).id;
    ok(await answer(top.id, again, { accept: true }));
    const theirReport = ok(await reportLadder(low.id, again, { winner: lowPlace, score: "21-19, 21-19" }));
    ok(await disputeLadder(partner.id, again, "We won", { version: theirReport.version }));

    // Leaving ends the partner's place, and they are told.
    const going = await lastId();
    ok(await leaveLadder(topPlace));
    expect((await mail(partner.email, going)).filter((m) => /has left it/.test(m.body))).toHaveLength(1);
    expect(await partnerPlaces(partner.id, l.id)).toEqual([]);
  });
});
