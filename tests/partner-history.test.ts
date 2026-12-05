import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

import { NextRequest } from "next/server";
import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { getDb } from "../src/lib/db";
import { saveProfile } from "../src/lib/player-profiles";
import { blockPlayer, unblockPlayer } from "../src/lib/player-safety";
import { eraseCustomer } from "../src/lib/privacy";
import { reportResult as reportMatch } from "../src/lib/match-reports";
import { createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { createTournament, enter, makeDraw, recordResult, tournamentDetail, type TournamentInput } from "../src/lib/tournaments";
import { confirmResult, createLeague, endSeason as endLeagueSeason, join as joinLeague, leagueDetail, reportResult as reportLeague, startSeason } from "../src/lib/leagues";
import { answer, challenge, confirm, createLadder, endSeason as endLadderSeason, join as joinLadder, report } from "../src/lib/ladders";
import { acceptPartnerInvitation, endPartner, invitePartner, partnerAccounts, partneredEntries } from "../src/lib/entry-partners";
import { endPlacePartner, invitePlacePartner, partneredPlaces } from "../src/lib/place-partners";
import { myMatches } from "../src/lib/my-matches";
import { pastCompetitions, type PastCompetition } from "../src/lib/past-competitions";
import * as route from "../src/app/api/my/competitions/route";

/**
 * A former doubles partner keeps their history (ADR 0098; docs/features/tournaments.md#a-former-partners-history): ending a
 * partnership, by either side, by a block or by the place leaving, ends what it allowed (acting on the entry, seeing it as theirs,
 * its emails) and nothing else: the entry stays entered and its matches and results are untouched, and the matches the pair played
 * while it was live stay the former partner's, counted once however often the partnership was made again, never naming the other
 * side or showing their contact details.
 */

vi.setConfig({ testTimeout: 90_000 });

let ownerId: number;
let venueId: number;
let courts: number[];
let n = 0;
let dayOffset = 3;
const today = todayISO();

function ok<T>(r: { ok: true; value: T } | { ok: false; error: string; code?: string }): T {
  if (!r.ok) throw new Error(`${r.error} (${r.code ?? ""})`);
  return r.value;
}

async function adult(name: string): Promise<User> {
  n++;
  const made = await registerUser({ name, email: `ph${n}@history.test`, phone: `01376${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  await getDb().prepare("UPDATE users SET phone_verified_at = datetime('now'), verified_phone = phone WHERE id = ?").run(made.user.id);
  await saveProfile(made.user.id, { adult: true });
  return made.user;
}

async function emailedToken(to: string): Promise<string> {
  const row = (await getDb().prepare("SELECT params FROM messages WHERE recipient = ? AND kind = 'account_email' ORDER BY id DESC LIMIT 1").get(to)) as { params: string };
  return new URL((JSON.parse(row.params) as { link: string }).link).searchParams.get("token")!;
}

const lastId = async () => ((await getDb().prepare("SELECT COALESCE(MAX(id), 0) AS id FROM messages").get()) as { id: number }).id;
const mailSince = async (to: string, after: number) => (await getDb().prepare("SELECT id FROM messages WHERE kind = 'programme' AND recipient = ? AND id > ?").all(to, after)).length;

async function doubles(name: string) {
  const day = addDays(today, dayOffset++);
  const t = await createTournament(
    { venueId, name, sport: "badminton", format: "knockout", teamSize: 2, level: null, entryFee: 0, maxEntries: 8, startsOn: day, endsOn: day, startHour: 8, endHour: 22, courtIds: courts } as TournamentInput,
    ownerId
  );
  return ok(t).id;
}

async function invitedAndAccepted(holder: User, entryId: number, partner: User) {
  ok(await invitePartner(holder, entryId, partner.email));
  ok(await acceptPartnerInvitation(partner, await emailedToken(partner.email)));
}

/** Every match ready now is played, `favourite` winning its own and the side named first winning the rest. */
async function playRound(id: number, favourite: number) {
  const d = (await tournamentDetail(id))!;
  for (const m of d.matches.filter((x) => x.status === "scheduled" && x.a !== null && x.b !== null && x.winner === null)) {
    const winner = m.a === favourite || m.b === favourite ? favourite : m.a!;
    ok(await recordResult(m.id, { winner, score: winner === m.a ? "21-10, 21-12" : "10-21, 12-21" }));
  }
  return (await tournamentDetail(id))!;
}

/** A four-pair knockout the holder's pair wins: two rounds, the semi-final then the final. */
async function fourPairs(name: string, holder: User) {
  const id = await doubles(name);
  const entry = ok(await enter(holder, id, { partnerName: "Typed Partner" })).id;
  for (let i = 0; i < 3; i++) ok(await enter(await adult(`${name} Rival ${i}`), id, { partnerName: `Rival Partner ${i}` }));
  return { id, entry };
}

const lines = async (u: User, kind: PastCompetition["kind"] = "tournament") => (await pastCompetitions(u.id)).filter((c) => c.kind === kind);

/** The entry and its matches as stored: ending a partnership must leave them exactly as they were. */
const stored = async (tournamentId: number, entryId: number) => ({
  entry: await getDb().prepare("SELECT id, user_id, name, partner_name, status FROM tournament_entries WHERE id = ?").get(entryId),
  matches: await getDb().prepare("SELECT id, entry_a, entry_b, winner, score, status FROM tournament_matches WHERE tournament_id = ? ORDER BY id").all(tournamentId),
});

beforeAll(async () => {
  await ensureBootstrapAdmin();
  ownerId = (await listAdmins())[0].id;
  const v = await createVenue({ name: "Dewan Sejarah", area: "Cheras", address: "x", phone: "0391110005" });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  courts = [];
  for (const name of ["Court 1", "Court 2"]) {
    const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 30 });
    if (!c.ok) throw new Error("court");
    courts.push(c.court.id);
  }
});

describe("a former partner's history", () => {
  it("keeps the matches played together after the partnership ends, takes away every right it gave, and leaves the entry as it was", async () => {
    const holder = await adult("Hana Holder");
    const first = await adult("Fikri First");
    const second = await adult("Sara Second");
    const { id, entry } = await fourPairs("Removal Open", holder);
    await invitedAndAccepted(holder, entry, first);
    ok(await makeDraw(id, () => 0.4));
    await playRound(id, entry); // the semi-finals: the holder's pair wins with the first partner

    const before = await stored(id, entry);
    ok(await endPartner(first.id, entry)); // the first partner leaves
    expect(await stored(id, entry)).toEqual(before);

    // Every right it gave is gone: not a partner on it, not among their matches, not told, cannot report its result.
    expect((await partnerAccounts(entry)).map((p) => p.userId)).not.toContain(first.id);
    expect(await partneredEntries(first.id)).toEqual([]);
    expect((await myMatches(first.id)).filter((m) => m.kind === "tournament")).toEqual([]);
    const final = (await tournamentDetail(id))!.matches.find((m) => m.status === "scheduled" && (m.a === entry || m.b === entry))!;
    expect(await reportMatch(first.id, final.id, { winner: entry, score: "21-1, 21-1" })).toMatchObject({ ok: false });

    // The holder takes a new partner, who plays the final with them.
    await invitedAndAccepted(holder, entry, second);
    const d = await playRound(id, entry);
    expect(d.status).toBe("finished");

    // The holder: winner, both matches. Each partner: took part, with the one match they played; never the other's.
    expect(await lines(holder)).toMatchObject([{ outcome: { kind: "place", place: 1, of: 4 }, record: { won: 2, drawn: 0, lost: 0 }, asPartner: false }]);
    expect(await lines(first)).toMatchObject([{ event: "Removal Open", asPartner: true, outcome: { kind: "played" }, record: { won: 1, drawn: 0, lost: 0 }, link: `/tournaments/${id}` }]);
    expect(await lines(second)).toMatchObject([{ asPartner: true, outcome: { kind: "played" }, record: { won: 1, drawn: 0, lost: 0 } }]);
  });

  it("is counted once when the partnership is made again, and is the pair's place when they partnered every match", async () => {
    const holder = await adult("Rina Holder");
    const partner = await adult("Rafi Again");
    const { id, entry } = await fourPairs("Again Open", holder);
    await invitedAndAccepted(holder, entry, partner);
    ok(await makeDraw(id, () => 0.4));
    await playRound(id, entry);
    ok(await endPartner(holder.id, entry)); // taken off by the holder
    await invitedAndAccepted(holder, entry, partner); // and made again
    expect((await partnerAccounts(entry)).map((p) => p.userId)).toEqual([partner.id]);
    await playRound(id, entry);
    const mine = await lines(partner);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ asPartner: true, outcome: { kind: "place", place: 1, of: 4 }, record: { won: 2, drawn: 0, lost: 0 } });
    // A live partnership's rights came back with it, and only once.
    expect((await partneredEntries(partner.id)).map((p) => p.entryId)).toEqual([entry]);
  });

  it("does not list an event they never played in together", async () => {
    const holder = await adult("Nora Holder");
    const partner = await adult("Nabil Never");
    const { id, entry } = await fourPairs("Never Open", holder);
    await invitedAndAccepted(holder, entry, partner);
    ok(await endPartner(holder.id, entry)); // before the draw
    ok(await makeDraw(id, () => 0.4));
    await playRound(id, entry);
    await playRound(id, entry);
    expect(await lines(partner)).toEqual([]);
    expect(await lines(holder)).toHaveLength(1);
  });

  it("ends on a block, quietly, withdraws the invitations between them, keeps the entry and the history, and is made again only after an unblock", async () => {
    const holder = await adult("Bella Holder");
    const partner = await adult("Badrul Blocked");
    const { id, entry } = await fourPairs("Block Open", holder);
    await invitedAndAccepted(holder, entry, partner);
    ok(await makeDraw(id, () => 0.4));
    await playRound(id, entry);
    // Another event, an invitation to the same partner still open; and one to somebody else.
    const other = await doubles("Block Later");
    const otherEntry = ok(await enter(holder, other, { partnerName: "Typed" })).id;
    ok(await invitePartner(holder, otherEntry, partner.email));
    const pendingToken = await emailedToken(partner.email);
    const bystander = await adult("Bystander Invitee");
    const third = await doubles("Block Third");
    const thirdEntry = ok(await enter(holder, third, { partnerName: "Typed" })).id;
    ok(await invitePartner(holder, thirdEntry, bystander.email));

    const before = await stored(id, entry);
    const mark = await lastId();
    expect(await blockPlayer(holder.id, partner.id, { related: true })).toEqual({ ok: true });
    // Quiet: neither side is sent anything.
    expect(await mailSince(partner.email, mark)).toBe(0);
    expect(await mailSince(holder.email, mark)).toBe(0);
    // The partnership ended as a block; the entry and its play are as they were.
    const row = (await getDb().prepare("SELECT ended_at, ended_reason FROM entry_partners WHERE tournament_entry_id = ? AND user_id = ?").get(entry, partner.id)) as { ended_at: string | null; ended_reason: string };
    expect(row.ended_at).not.toBeNull();
    expect(row.ended_reason).toBe("blocked");
    expect(await stored(id, entry)).toEqual(before);
    expect(await partneredEntries(partner.id)).toEqual([]);
    // The invitation between them is withdrawn; the one to somebody else is not.
    expect(await acceptPartnerInvitation(partner, pendingToken)).toMatchObject({ ok: false, code: "PTN_INVITE_INVALID" });
    expect(await acceptPartnerInvitation(bystander, await emailedToken(bystander.email))).toMatchObject({ ok: true });
    // Across the block it cannot be made again.
    ok(await invitePartner(holder, entry, partner.email));
    expect(await acceptPartnerInvitation(partner, await emailedToken(partner.email))).toMatchObject({ ok: false, code: "PTN_INVITE_INVALID" });

    await playRound(id, entry);
    // The semi-final they played together stays the blocked partner's; the holder is named nowhere in it.
    const theirs = await lines(partner);
    expect(theirs).toMatchObject([{ asPartner: true, outcome: { kind: "played" }, record: { won: 1, drawn: 0, lost: 0 } }]);
    expect(JSON.stringify(theirs)).not.toContain("Bella");

    // Unblocked, it can be made again.
    await unblockPlayer(holder.id, partner.id);
    ok(await invitePartner(holder, otherEntry, partner.email));
    expect(await acceptPartnerInvitation(partner, await emailedToken(partner.email))).toMatchObject({ ok: true });
  });

  it("survives the holder's erasure without naming them, and goes with the partner's own", async () => {
    const holder = await adult("Erin Erased");
    const partner = await adult("Elan Stays");
    const { id, entry } = await fourPairs("Erasure Open", holder);
    await invitedAndAccepted(holder, entry, partner);
    ok(await makeDraw(id, () => 0.4));
    await playRound(id, entry);
    ok(await endPartner(partner.id, entry));
    await playRound(id, entry);
    const holderEmail = holder.email;
    const holderPhone = holder.phone ?? "";
    expect(await eraseCustomer(holder.id)).toMatchObject({ ok: true });
    // The partner still has it, and what is served for it holds nothing of the holder's: no name, address or number.
    const call = async (u: User) =>
      route.GET(new NextRequest("http://localhost/api/my/competitions", { headers: { cookie: `${SESSION_COOKIE}=${(await createSession(u.id)).token}` } }));
    const res = await call(partner);
    const text = await res.text();
    const body = JSON.parse(text) as { competitions: PastCompetition[] };
    expect(body.competitions.filter((c) => c.kind === "tournament")).toMatchObject([{ event: "Erasure Open", outcome: { kind: "played" }, record: { won: 1, drawn: 0, lost: 0 } }]);
    for (const secret of ["Erin", holderEmail, holderPhone].filter(Boolean)) expect(text).not.toContain(secret);
    // The partner's own erasure takes their history with them.
    expect(await eraseCustomer(partner.id)).toMatchObject({ ok: true });
    expect((await getDb().prepare("SELECT COUNT(*)::int AS n FROM entry_partners WHERE user_id = ?").get(partner.id)) as { n: number }).toEqual({ n: 0 });
  });

  it("keeps a box-league season and a ladder season played together, each with only the matches played as partners", async () => {
    // A box league of three pairs: the partner reports the first win, then leaves; the holder wins the second without them.
    const lg = ok(await createLeague({ venueId, name: "Doubles Box History", sport: "badminton", teamSize: 2, level: null, fee: 0, startsOn: addDays(today, 1) }, ownerId));
    const holder = await adult("Lina Holder");
    const partner = await adult("Luqman Partner");
    const [r1, r2] = [await adult("Box Rival One"), await adult("Box Rival Two")];
    const place = ok(await joinLeague(holder, lg.id, { partnerName: "Typed Partner" })).id;
    const p1 = ok(await joinLeague(r1, lg.id, { partnerName: "Rival Partner" })).id;
    const p2 = ok(await joinLeague(r2, lg.id, { partnerName: "Rival Partner" })).id;
    ok(await invitePlacePartner(holder, "league", place, partner.email));
    ok(await acceptPartnerInvitation(partner, await emailedToken(partner.email)));
    ok(await startSeason(lg.id, { startsOn: today }, today));
    const matches = (await leagueDetail(lg.id))!.matches;
    const vs = (x: number, y: number) => matches.find((m) => (m.a === x && m.b === y) || (m.a === y && m.b === x))!;
    ok(await reportLeague(partner.id, vs(place, p1).id, { winner: place, score: vs(place, p1).a === place ? "21-10, 21-12" : "10-21, 12-21" }));
    ok(await confirmResult(r1.id, vs(place, p1).id));
    ok(await endPlacePartner(partner.id, "league", place));
    expect(await partneredPlaces(partner.id, "league")).toEqual([]);
    ok(await reportLeague(holder.id, vs(place, p2).id, { winner: place, score: vs(place, p2).a === place ? "21-10, 21-12" : "10-21, 12-21" }));
    ok(await confirmResult(r2.id, vs(place, p2).id));
    ok(await reportLeague(r1.id, vs(p1, p2).id, { winner: p1, score: vs(p1, p2).a === p1 ? "21-10, 21-12" : "10-21, 12-21" }));
    ok(await confirmResult(r2.id, vs(p1, p2).id));
    ok(await endLeagueSeason(lg.id));
    expect(await lines(holder, "league")).toMatchObject([{ season: 1, outcome: { kind: "place", place: 1, of: 3, box: 1 }, record: { won: 2, drawn: 0, lost: 0 } }]);
    expect(await lines(partner, "league")).toMatchObject([{ season: 1, asPartner: true, outcome: { kind: "played" }, record: { won: 1, drawn: 0, lost: 0 }, link: `/leagues/${lg.id}?season=1` }]);

    // A ladder of pairs: the partner plays (reports) the first challenge and leaves; the holder answers the next alone.
    const ld = ok(await createLadder({ venueId, name: "Doubles Ladder History", sport: "badminton", teamSize: 2, level: null }, ownerId));
    const top = await adult("Tina Holder");
    const mate = await adult("Taufik Partner");
    const [c1, c2] = [await adult("Ladder Rival One"), await adult("Ladder Rival Two")];
    const topPlace = ok(await joinLadder(top, ld.id, { adult: true, partnerName: "Typed Partner" })).playerId;
    const c1Place = ok(await joinLadder(c1, ld.id, { adult: true, partnerName: "Rival Partner" })).playerId;
    const c2Place = ok(await joinLadder(c2, ld.id, { adult: true, partnerName: "Rival Partner" })).playerId;
    ok(await invitePlacePartner(top, "ladder", topPlace, mate.email));
    ok(await acceptPartnerInvitation(mate, await emailedToken(mate.email)));
    const play = async (challenger: User, challengerPlace: number, reporter: User) => {
      const made = ok(await challenge(challenger.id, ld.id, challengerPlace, topPlace));
      ok(await answer(top.id, made.id, { accept: true }));
      const reported = ok(await report(reporter.id, made.id, { winner: topPlace, score: "21-10, 21-12" }));
      ok(await confirm(challenger.id, made.id, { version: reported.version }));
    };
    await play(c1, c1Place, mate);
    ok(await endPlacePartner(top.id, "ladder", topPlace));
    await play(c2, c2Place, top);
    ok(await endLadderSeason(ld.id, { close: true }));
    expect(await lines(top, "ladder")).toMatchObject([{ season: 1, outcome: { kind: "place", place: 1, of: 3 }, record: { won: 2, drawn: 0, lost: 0 } }]);
    expect(await lines(mate, "ladder")).toMatchObject([{ season: 1, asPartner: true, outcome: { kind: "played" }, record: { won: 1, drawn: 0, lost: 0 }, link: `/ladders/${ld.id}?season=1` }]);
    expect((await myMatches(mate.id)).filter((m) => m.kind === "ladder")).toEqual([]);
  });
});
