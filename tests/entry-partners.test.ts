import { beforeAll, describe, expect, it, vi } from "vitest";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";

import { ensureBootstrapAdmin, listAdmins } from "../src/lib/admin-auth";
import { registerUser, type User } from "../src/lib/auth";
import { guardianEntrant, isEntrantRefusal } from "../src/lib/competition-entrants";
import { getDb } from "../src/lib/db";
import { addManaged } from "../src/lib/managed-people";
import { saveProfile } from "../src/lib/player-profiles";
import { createCourt, createVenue } from "../src/lib/store";
import { addDays, todayISO } from "../src/lib/time";
import { answerReport, reportResult } from "../src/lib/match-reports";
import { namedForThePublic } from "../src/lib/public-names";
import { eraseCustomer, exportCustomerData } from "../src/lib/privacy";
import { createTournament, enter, enterAs, makeDraw, tournamentDetail, withdraw, type TournamentInput } from "../src/lib/tournaments";
import {
  acceptPartnerInvitation,
  endPartner,
  invitePartner,
  partneredEntries,
  partnerState,
  previewPartnerInvitation,
  withdrawPartnerInvitation,
  partnerHousekeeping,
} from "../src/lib/entry-partners";
import { myMatches } from "../src/lib/my-matches";
import { playToday } from "./helpers/match-day";

/**
 * A doubles partner with an account of their own (lib/entry-partners.ts; docs/features/tournaments.md#a-partner-with-their-own-account):
 * invited by email without the address being looked up, accepted by a declared adult for themselves or a guardian for a child, then
 * seeing the entry and its matches, told its emails, and reporting and answering its results; a child accepted makes the pair a
 * declared minor's on public surfaces; either side ends it; erasure takes it away.
 */

vi.setConfig({ testTimeout: 60_000 });

let ownerId: number;
let venueId: number;
let courts: number[];
let n = 0;
let dayOffset = 3;

async function person(name: string, opts: { adult?: boolean | null; locale?: "ms" } = {}): Promise<User> {
  n++;
  const made = await registerUser({ name, email: `ptn${n}@partners.test`, phone: `01373${String(n).padStart(5, "0")}`, password: "a long enough password" });
  if (!made.ok) throw new Error(made.error);
  if (opts.adult !== null) await saveProfile(made.user.id, { adult: opts.adult ?? true });
  if (opts.locale) await getDb().prepare("UPDATE users SET locale = ? WHERE id = ?").run(opts.locale, made.user.id);
  return made.user;
}

async function tournament(over: Partial<TournamentInput> = {}) {
  const day = addDays(todayISO(), dayOffset++);
  const made = await createTournament(
    {
      venueId,
      name: `Doubles Open ${dayOffset}`,
      sport: "badminton",
      format: "knockout",
      teamSize: 2,
      level: null,
      entryFee: 0,
      maxEntries: 16,
      startsOn: day,
      endsOn: day,
      startHour: 8,
      endHour: 22,
      courtIds: courts,
      ...over,
    } as TournamentInput,
    ownerId
  );
  if (!made.ok) throw new Error(made.error);
  return made.value;
}

async function entered(who: User, tournamentId: number, partnerName: string): Promise<number> {
  const e = await enter(who, tournamentId, { partnerName });
  if (!e.ok) throw new Error(e.error);
  return e.value.id;
}

/** The token in the invitation email: the only place it is ever shown. */
async function emailedToken(to: string): Promise<string> {
  const row = (await getDb().prepare("SELECT params FROM messages WHERE recipient = ? AND kind = 'account_email' ORDER BY id DESC LIMIT 1").get(to)) as { params: string };
  return new URL((JSON.parse(row.params) as { link: string }).link).searchParams.get("token")!;
}

const mail = async (to: string, after = 0) =>
  (await getDb().prepare("SELECT subject, body, locale FROM messages WHERE kind = 'programme' AND recipient = ? AND id > ? ORDER BY id").all(to, after)) as { subject: string; body: string; locale: string }[];
const lastId = async () => ((await getDb().prepare("SELECT COALESCE(MAX(id), 0) AS id FROM messages").get()) as { id: number }).id;

beforeAll(async () => {
  await ensureBootstrapAdmin();
  ownerId = (await listAdmins())[0].id;
  const v = await createVenue({ name: "Dewan Beregu", area: "Ampang", address: "x", phone: "0391110002" });
  if (!v.ok) throw new Error("venue");
  venueId = v.venue.id;
  courts = [];
  for (const name of ["Court 1", "Court 2"]) {
    const c = await createCourt({ venueId, name, sport: "badminton", offPeakRate: 20, peakRate: 30 });
    if (!c.ok) throw new Error("court");
    courts.push(c.court.id);
  }
});

describe("inviting a partner", () => {
  it("never looks the address up: the same answer and the same email whoever holds it, and only hashes kept", async () => {
    const t = await tournament();
    const holder = await person("Hana Holder");
    const entry = await entered(holder, t.id, "Kim Partner");
    const known = await person("Kim Partner");
    const before = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM messages WHERE kind = 'account_email'").get()) as { n: number };
    const a = await invitePartner(holder, entry, known.email);
    const b = await invitePartner(holder, entry, "nobody-has-this@partners.test");
    expect(a).toMatchObject({ ok: true });
    expect(b).toMatchObject({ ok: true });
    if (!a.ok || !b.ok) return;
    expect(Object.keys(a.value)).toEqual(Object.keys(b.value));
    expect(a.value.accepted).toBeNull();
    const after = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM messages WHERE kind = 'account_email'").get()) as { n: number };
    expect(after.n - before.n).toBe(2);
    const kept = (await getDb().prepare("SELECT token_hash, email_hash FROM entry_partners WHERE tournament_entry_id = ?").all(entry)) as { token_hash: string; email_hash: string }[];
    expect(kept.some((k) => k.email_hash.includes("@"))).toBe(false);
    // The second invitation replaced the first: one out at a time.
    const live = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM entry_partners WHERE tournament_entry_id = ? AND cancelled_at IS NULL").get(entry)) as { n: number };
    expect(live.n).toBe(1);
    expect(await invitePartner(holder, entry, "not an address")).toMatchObject({ ok: false, code: "INVITE_EMAIL_INVALID" });
    expect(await invitePartner(holder, entry, holder.email)).toMatchObject({ ok: false, code: "INVITE_EMAIL_SELF" });
  });

  it("is for a declared adult's own pair entry, in an event not over", async () => {
    const pairs = await tournament();
    const minor = await person("Not Said", { adult: null });
    const theirs = await entered(minor, pairs.id, "Someone");
    expect(await invitePartner(minor, theirs, "x@partners.test")).toMatchObject({ ok: false, code: "PTN_ADULT_ONLY" });
    const other = await person("Other Adult");
    expect(await invitePartner(other, theirs, "x@partners.test")).toMatchObject({ ok: false, code: "PTN_NOT_YOURS" });
    const singles = await tournament({ teamSize: 1 } as Partial<TournamentInput>);
    const s = await enter(other, singles.id);
    if (!s.ok) throw new Error(s.error);
    expect(await invitePartner(other, s.value.id, "x@partners.test")).toMatchObject({ ok: false, code: "PTN_NOT_PAIRS" });
    // An entry a guardian made for a child keeps a typed partner (for now).
    const mum = await person("Puan Guardian");
    const kid = await addManaged(mum.id, { displayName: "Alya Kid", relationship: "parent", authority: true }, mum.name);
    if (!kid.ok) throw new Error(kid.error);
    const entrant = await guardianEntrant(mum, kid.person.id);
    if (isEntrantRefusal(entrant)) throw new Error(entrant.error);
    const forKid = await enterAs(entrant, pairs.id, { partnerName: "Typed Friend" });
    if (!forKid.ok) throw new Error(forKid.error);
    expect(await invitePartner(mum, forKid.value.id, "x@partners.test")).toMatchObject({ ok: false, code: "PTN_FOR_CHILD" });
  });

  it("can be withdrawn, and its link then fails like any other", async () => {
    const t = await tournament();
    const holder = await person("Withdraw Holder");
    const entry = await entered(holder, t.id, "Late Partner");
    const partner = await person("Late Partner");
    expect(await invitePartner(holder, entry, partner.email)).toMatchObject({ ok: true });
    const token = await emailedToken(partner.email);
    expect(await withdrawPartnerInvitation(holder.id, entry)).toMatchObject({ ok: true, value: { invited: null } });
    expect(await acceptPartnerInvitation(partner, token)).toMatchObject({ ok: false, code: "PTN_INVITE_INVALID" });
    // Withdrawn more than two days ago: the row (hashes only) is deleted.
    await getDb().prepare("UPDATE entry_partners SET cancelled_at = datetime('now', '-3 days') WHERE tournament_entry_id = ?").run(entry);
    expect(await partnerHousekeeping()).toBeGreaterThan(0);
    expect(((await getDb().prepare("SELECT COUNT(*)::int AS n FROM entry_partners WHERE tournament_entry_id = ?").get(entry)) as { n: number }).n).toBe(0);
  });
});

describe("accepting", () => {
  it("only the address's own account, a declared adult, accepts; then it sees the entry, gets its emails, and reports and answers results", async () => {
    const t = await tournament({ resultsBy: "players" } as Partial<TournamentInput>);
    const holder = await person("Aisyah Holder");
    const entry = await entered(holder, t.id, "Mei Ling");
    const partner = await person("Mei Ling", { locale: "ms" });
    expect(await invitePartner(holder, entry, partner.email)).toMatchObject({ ok: true });
    const token = await emailedToken(partner.email);
    // Somebody else's account, the holder's own, or the right address not declared an adult: the same refusal.
    expect(await acceptPartnerInvitation(await person("Stranger"), token)).toMatchObject({ ok: false, code: "PTN_INVITE_INVALID" });
    expect(await acceptPartnerInvitation(holder, token)).toMatchObject({ ok: false, code: "PTN_INVITE_INVALID" });
    await saveProfile(partner.id, { adult: null });
    expect(await previewPartnerInvitation(partner, token)).toMatchObject({ ok: false, code: "PTN_INVITE_INVALID" });
    await saveProfile(partner.id, { adult: true });
    expect(await previewPartnerInvitation(partner, token)).toMatchObject({ ok: true, value: { kind: "tournament", event: t.name, eventId: t.id, by: "Aisyah" } });
    const telling = await lastId();
    expect(await acceptPartnerInvitation(partner, token)).toMatchObject({ ok: true, value: { kind: "tournament", eventId: t.id } });
    // Spent: once only. The holder is told, never by name.
    expect(await acceptPartnerInvitation(partner, token)).toMatchObject({ ok: false, code: "PTN_INVITE_INVALID" });
    const told = (await mail(holder.email, telling)).filter((m) => m.subject.startsWith("Your partner accepted"));
    expect(told).toHaveLength(1);
    expect(await partnerState(entry)).toMatchObject({ accepted: { at: expect.any(String) }, invited: null });
    expect(await invitePartner(holder, entry, "another@partners.test")).toMatchObject({ ok: false, code: "PTN_HAVE" });
    expect((await partneredEntries(partner.id)).map((p) => p.entryId)).toEqual([entry]);

    // The draw's email reaches the partner too, in their own language.
    const opponent = await person("Rival Holder");
    const rival = await entered(opponent, t.id, "Rival Partner");
    const drawing = await lastId();
    expect(await makeDraw(t.id, () => 0.3)).toMatchObject({ ok: true });
    const drawn = await mail(partner.email, drawing);
    expect(drawn).toHaveLength(1);
    expect(drawn[0].locale).toBe("ms");
    expect(await mail(holder.email, drawing)).toHaveLength(1);

    // Their match is among the partner's matches, as partner.
    const final = (await tournamentDetail(t.id))!.matches.find((m) => m.a !== null && m.b !== null)!;
    const listed = (await myMatches(partner.id)).filter((m) => m.kind === "tournament");
    expect(listed).toMatchObject([{ key: `tournament-${final.id}`, asPartner: true, opponent: "Rival Holder / Rival Partner", link: `/tournaments/${t.id}#match-${final.id}` }]);

    // The partner reports on the match's day, and the other side is asked; the other side's report would be the partner's to answer too.
    await playToday(t.id);
    const reporting = await lastId();
    expect(await reportResult(partner.id, final.id, { winner: entry, score: "21-15, 21-18" })).toMatchObject({ ok: true });
    expect((await mail(opponent.email, reporting)).filter((m) => m.subject.startsWith("Confirm your result"))).toHaveLength(1);
    expect(await answerReport(opponent.id, final.id, { confirm: true })).toMatchObject({ ok: true });
    expect((await tournamentDetail(t.id))!.matches.find((m) => m.id === final.id)).toMatchObject({ status: "done", winner: entry });
    expect(rival).toBeGreaterThan(0);
  });

  it("a guardian accepts for a child they act for: told as their child's entry, and the pair is a minor's in public", async () => {
    const t = await tournament();
    const holder = await person("Farid Holder");
    const entry = await entered(holder, t.id, "Aina Lee");
    const dad = await person("Encik Lee");
    const kid = await addManaged(dad.id, { displayName: "Aina Lee", relationship: "parent", authority: true }, dad.name);
    if (!kid.ok) throw new Error(kid.error);
    expect(await invitePartner(holder, entry, dad.email)).toMatchObject({ ok: true });
    const token = await emailedToken(dad.email);
    expect(await previewPartnerInvitation(dad, token)).toMatchObject({ ok: true, value: { canActFor: [{ participantId: kid.person.id, name: "Aina Lee" }] } });
    // Not a child they act for: refused.
    expect(await acceptPartnerInvitation(dad, token, { participantId: 999999 })).toMatchObject({ ok: false, code: "PTN_NOT_YOURS" });
    expect(await acceptPartnerInvitation(dad, token, { participantId: kid.person.id })).toMatchObject({ ok: true });
    expect(await partneredEntries(dad.id)).toEqual([{ entryId: entry, tournamentId: t.id, participantId: kid.person.id, childName: "Aina Lee" }]);
    // In public, the pair is a declared minor's: both by first name and initial.
    const shown = (await namedForThePublic((await tournamentDetail(t.id))!)).entries.find((e) => e.id === entry)!;
    expect(shown.name).toBe("Farid H. / Aina L.");
    await entered(await person("Other Pair"), t.id, "Their Partner");
    const drawing = await lastId();
    expect(await makeDraw(t.id, () => 0.3)).toMatchObject({ ok: true });
    const told = await mail(dad.email, drawing);
    expect(told).toHaveLength(1);
    expect(told[0].body).toContain("This entry is for Aina Lee.");
    // Listed for the guardian, with the child's name, to them alone.
    expect((await myMatches(dad.id)).filter((m) => m.kind === "tournament")).toMatchObject([{ forName: "Aina Lee", asPartner: true }]);
  });
});

describe("ending it", () => {
  it("either side takes the partner off; the other is told, and the partner hears nothing more", async () => {
    const t = await tournament();
    const holder = await person("End Holder");
    const entry = await entered(holder, t.id, "End Partner");
    const partner = await person("End Partner");
    expect(await invitePartner(holder, entry, partner.email)).toMatchObject({ ok: true });
    expect(await acceptPartnerInvitation(partner, await emailedToken(partner.email))).toMatchObject({ ok: true });
    expect(await endPartner((await person("Nobody")).id, entry)).toMatchObject({ ok: false, code: "PTN_NONE" });
    const ending = await lastId();
    expect(await endPartner(holder.id, entry)).toMatchObject({ ok: true });
    expect((await mail(partner.email, ending)).filter((m) => m.subject.startsWith("Partner taken off"))).toHaveLength(1);
    expect(await partneredEntries(partner.id)).toEqual([]);
    expect(await endPartner(holder.id, entry)).toMatchObject({ ok: false, code: "PTN_NONE" });

    // Again, and the partner leaves of their own accord: the holder is told.
    expect(await invitePartner(holder, entry, partner.email)).toMatchObject({ ok: true });
    expect(await acceptPartnerInvitation(partner, await emailedToken(partner.email))).toMatchObject({ ok: true });
    const leaving = await lastId();
    expect(await endPartner(partner.id, entry)).toMatchObject({ ok: true });
    expect((await mail(holder.email, leaving)).filter((m) => m.subject.startsWith("Partner taken off"))).toHaveLength(1);
  });

  it("withdrawing the entry before the draw ends it, and the partner is told", async () => {
    const t = await tournament();
    const holder = await person("Leaving Holder");
    const entry = await entered(holder, t.id, "Leaving Partner");
    const partner = await person("Leaving Partner");
    expect(await invitePartner(holder, entry, partner.email)).toMatchObject({ ok: true });
    expect(await acceptPartnerInvitation(partner, await emailedToken(partner.email))).toMatchObject({ ok: true });
    const going = await lastId();
    expect(await withdraw(entry)).toMatchObject({ ok: true });
    expect((await mail(partner.email, going)).filter((m) => /was withdrawn/.test(m.body))).toHaveLength(1);
    expect(await partneredEntries(partner.id)).toEqual([]);
  });

  it("is in the partner's own copy of their data, and goes when their account is erased", async () => {
    const t = await tournament();
    const holder = await person("Erase Holder");
    const entry = await entered(holder, t.id, "Erase Partner");
    const partner = await person("Erase Partner");
    expect(await invitePartner(holder, entry, partner.email)).toMatchObject({ ok: true });
    expect(await acceptPartnerInvitation(partner, await emailedToken(partner.email))).toMatchObject({ ok: true });
    const data = (await exportCustomerData(partner.id)) as unknown as { tournamentPartners: { tournament: string }[] };
    expect(data.tournamentPartners).toMatchObject([{ tournament: t.name }]);
    expect(await eraseCustomer(partner.id)).toMatchObject({ ok: true });
    const left = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM entry_partners WHERE user_id = ?").get(partner.id)) as { n: number };
    expect(left.n).toBe(0);
  });
});
