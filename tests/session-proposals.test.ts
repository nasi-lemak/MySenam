import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { joinReviewed } from "./helpers/game-share";

process.env.MYSENAM_DB = ":memory:";
process.env.MYSENAM_URL = "https://book.example.my";
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({ get: () => undefined }),
}));

import { NextRequest } from "next/server";
import pg from "pg";
import { createSession, registerUser, SESSION_COOKIE, type User } from "../src/lib/auth";
import { POST as proposalsRoute } from "../src/app/api/my/session-proposals/route";
import { POST as intentsRoute } from "../src/app/api/my/play-intents/route";
import { getDb } from "../src/lib/db";
import { translator } from "../src/lib/i18n";
import { gameById, openGame, setPlayerLevel, suggestedShare, type Level } from "../src/lib/games";
import { blockPlayer, related } from "../src/lib/player-safety";
import { saveProfile } from "../src/lib/player-profiles";
import { eraseCustomer } from "../src/lib/privacy";
import { myPlayIntents, prunePlayIntents, removePlayIntent, savePlayIntent } from "../src/lib/play-intents";
import {
  answerProposal, arrangeGame, blockFromProposal, myProposalConsents, reportFromProposal, myProposals, OPEN_PROPOSALS, pairFit, PROPOSALS_PER_DAY, proposeSession,
  sessionCandidates, setProposalConsent, withdrawProposal, type PairSide,
} from "../src/lib/session-proposals";
import { createBooking, createCourt, createVenue } from "../src/lib/store";
import { addDays, formatHour, todayISO } from "../src/lib/time";
import { money, shortDate } from "../src/lib/region";
import { reasonText } from "../src/components/play/session-text";

/**
 * Sessions proposed between two players who each want to play (ADR 0111, docs/features/matchmaking.md#sessions-proposed-between-two-players):
 * the published rules factor by factor and the reasons they give; declared adults only, never a minor or somebody who has
 * not said; opt-in on the request itself; blocks; consent and withdrawal never refused; expiry; one proposal per pair and
 * date, two proposing at once and two answers at once; and the path from an agreed proposal to an ordinary private game,
 * booked by the proposer in the ordinary way, with nothing booked or charged by the proposal itself.
 */

const sport = "badminton";
const area = "Pairville";
const date = addDays(todayISO(), 1);
let n = 0;
let venueId: number;
let courtId: number;

beforeAll(() => vi.stubEnv("MYSENAM_MARKETPLACE", "on"));
afterAll(() => vi.unstubAllEnvs());

async function player(opts: { adult?: boolean | null; level?: Level | null; confirmed?: boolean; intensity?: string; near?: { lat: number; lng: number }; name?: string } = {}): Promise<User> {
  n++;
  const made = await registerUser({ name: opts.name ?? `Player${n} Lim`, email: `pair${n}@example.my`, phone: `01755510${String(n).padStart(2, "0")}`, password: "an example password" });
  if (!made.ok) throw new Error(made.error);
  if (opts.confirmed !== false) await getDb().prepare("UPDATE users SET email_confirmed_at = now() WHERE id = ?").run(made.user.id);
  const adult = opts.adult === undefined ? true : opts.adult;
  if (adult !== null) {
    const saved = await saveProfile(made.user.id, { adult, ...(opts.intensity ? { intensity: opts.intensity } : {}), ...(opts.near ? { near: opts.near, maxKm: 10 } : {}) });
    if (!saved.ok) throw new Error(saved.error);
  }
  if (opts.level !== null) await setPlayerLevel(made.user.id, sport, opts.level ?? "intermediate");
  return made.user;
}

const request = (over: Partial<{ fromHour: number; toHour: number; minutes: number; people: number; maxShare: number | null; date: string }> = {}) =>
  ({ sport, area, date, fromHour: 18, toHour: 20, minutes: 60, people: 1, maxShare: null, ...over });

/** A saved request with proposals turned on. */
async function wants(u: User, over: Parameters<typeof request>[0] = {}): Promise<string> {
  const id = await savePlayIntent(u.id, request(over));
  if (!id) throw new Error("saved");
  const on = await setProposalConsent(u.id, id, true);
  if (!on.ok) throw new Error(on.code);
  return id;
}

const messagesTo = async (u: User) =>
  (await getDb().prepare("SELECT dedupe_key FROM messages WHERE recipient = ? ORDER BY id").all(u.email)) as { dedupe_key: string | null }[];

beforeAll(async () => {
  const venue = await createVenue({ name: "Pair Hall", area, address: "Test", phone: "0312345678", openHour: 8, closeHour: 23 });
  if (!venue.ok) throw new Error("venue");
  venueId = venue.venue.id;
  await getDb().prepare("UPDATE venues SET lat = 3.11, lng = 101.61 WHERE id = ?").run(venueId);
  const court = await createCourt({ venueId, name: "Court A", sport, offPeakRate: 30, peakRate: 40 });
  if (!court.ok) throw new Error("court");
  courtId = court.court.id;
});

const side = (over: Partial<Omit<PairSide, "intent">> & { intent?: Partial<PairSide["intent"]> } = {}): PairSide => ({
  userId: 1, opted: true, adult: true, level: "intermediate", intensity: "any", near: null, maxKm: 10,
  ...over, intent: { ...request(), ...over.intent },
});

describe("the rules that pair two requests", () => {
  it("pairs on the overlap of the windows, the same area, the same level and intensity, each a reason with its points", () => {
    const fit = pairFit(side({ intensity: "casual", intent: { fromHour: 18, toHour: 20 } }), side({ userId: 2, intensity: "casual", intent: { fromHour: 19, toHour: 21 } }));
    expect(fit).toEqual({
      ok: true, fromHour: 19, toHour: 20, km: null, score: 12 + 25 + 10,
      reasons: [
        { code: "BOTH_FREE", points: 0, vars: { date, from: 19, to: 20 } },
        { code: "SAME_AREA", points: 12, vars: { area } },
        { code: "LEVEL_SAME", points: 25, vars: { level: "intermediate" } },
        { code: "INTENSITY_SAME", points: 10, vars: { intensity: "casual" } },
      ],
    });
  });

  it("gives a distance band between two points, never the points, and refuses beyond the nearer of their distances", () => {
    const a = side({ near: { lat: 3.1, lng: 101.6 }, maxKm: 10 });
    const fit = pairFit(a, side({ userId: 2, near: { lat: 3.12, lng: 101.61 }, maxKm: 5 }));
    if (!fit.ok) throw new Error(fit.refusal);
    expect(fit.reasons.find((r) => r.code === "NEAR_EACH_OTHER")).toEqual({ code: "NEAR_EACH_OTHER", points: expect.any(Number), vars: { km: 5 } });
    expect(JSON.stringify(fit.reasons)).not.toContain("101.6");
    expect(pairFit(a, side({ userId: 2, near: { lat: 3.2, lng: 101.7 }, maxKm: 5 }))).toEqual({ ok: false, refusal: "TOO_FAR" });
  });

  it("says one level apart, and refuses two", () => {
    const fit = pairFit(side(), side({ userId: 2, level: "advanced" }));
    expect(fit.ok && fit.reasons.find((r) => r.code === "LEVEL_NEXT")).toEqual({ code: "LEVEL_NEXT", points: 10, vars: { mine: "intermediate", theirs: "advanced" } });
    expect(pairFit(side({ level: "beginner" }), side({ userId: 2, level: "advanced" }))).toEqual({ ok: false, refusal: "LEVEL_GAP" });
  });

  it("refuses each hard constraint, a minor and somebody who has not said first", () => {
    const b = (over: Parameters<typeof side>[0]) => pairFit(side(), side({ userId: 2, ...over }));
    expect(pairFit(side(), side())).toEqual({ ok: false, refusal: "SAME_PERSON" });
    expect(b({ adult: false })).toEqual({ ok: false, refusal: "NOT_ADULT" });
    expect(b({ adult: null })).toEqual({ ok: false, refusal: "NOT_ADULT" });
    expect(pairFit(side({ adult: false }), side({ userId: 2 }))).toEqual({ ok: false, refusal: "NOT_ADULT" });
    expect(b({ opted: false })).toEqual({ ok: false, refusal: "NOT_OPTED_IN" });
    expect(b({ intent: { people: 2 } })).toEqual({ ok: false, refusal: "PARTY" });
    expect(b({ intent: { sport: "tennis" } })).toEqual({ ok: false, refusal: "SPORT" });
    expect(b({ intent: { date: addDays(date, 1) } })).toEqual({ ok: false, refusal: "DATE" });
    expect(b({ intent: { area: "Subang Jaya" } })).toEqual({ ok: false, refusal: "AREA" });
    expect(b({ intent: { minutes: 90 } })).toEqual({ ok: false, refusal: "LENGTH" });
    expect(b({ intent: { fromHour: 21, toHour: 22 } })).toEqual({ ok: false, refusal: "WINDOW" });
    expect(b({ level: undefined })).toEqual({ ok: false, refusal: "NO_LEVEL" });
    expect(pairFit(side({ intensity: "casual" }), side({ userId: 2, intensity: "competitive" }))).toEqual({ ok: false, refusal: "INTENSITY" });
    // Either one not minding is no clash.
    expect(pairFit(side({ intensity: "casual" }), side({ userId: 2, intensity: "any" })).ok).toBe(true);
  });

  it("says each reason in words that claim no more than the rule", () => {
    const t = translator("en");
    expect(reasonText(t, { code: "BOTH_FREE", vars: { date, from: 19, to: 21 } }))
      .toBe(`Both free to start ${shortDate(date, "en", true)}, ${formatHour(19, "en")}–${formatHour(21, "en")}`);
    expect(reasonText(t, { code: "NEAR_EACH_OTHER", vars: { km: 5 } })).toBe("Within 5 km of each other");
    expect(reasonText(t, { code: "SAME_AREA", vars: { area } })).toBe("Both looking in Pairville");
    expect(reasonText(t, { code: "LEVEL_SAME", vars: { level: "intermediate" } })).toBe("Both intermediate");
    expect(reasonText(t, { code: "LEVEL_NEXT", vars: { mine: "intermediate", theirs: "advanced" } })).toBe("Intermediate and advanced: one level apart");
    expect(reasonText(t, { code: "INTENSITY_SAME", vars: { intensity: "casual" } })).toBe("Both want a casual game");
    expect(reasonText(t, { code: "SHARE_FITS", vars: { share: 20 } })).toBe(`About ${money(20)} each, within your budgets`);
  });
});

describe("who can be proposed to", () => {
  it("shows a compatible opted-in adult by first name and initial, with the reasons and a court free now at its price", async () => {
    const a = await player({ name: "Aina Binti Rahman" });
    const b = await player({ name: "Bee Lim" });
    const mine = await wants(a, { maxShare: 25 });
    await wants(b, { fromHour: 19, toHour: 21 });
    const found = await sessionCandidates(a.id, mine);
    if (!found.ok) throw new Error(found.code);
    expect(found.gameFirst).toBe(false);
    expect(found.players).toHaveLength(1);
    const p = found.players[0];
    expect(p).toMatchObject({ userId: b.id, name: "Bee L.", level: "intermediate", distance: { area }, fromHour: 19, toHour: 20 });
    expect(p.session).toMatchObject({ venueId, courtId, minutes: 60 });
    expect(p.session.startMin).toBeGreaterThanOrEqual(19 * 60);
    expect(p.session.startMin).toBeLessThanOrEqual(20 * 60);
    expect(p.session.share).toBe(suggestedShare(p.session.price, 1));
    expect(p.reasons.map((r) => r.code)).toEqual(["BOTH_FREE", "SAME_AREA", "LEVEL_SAME", "SHARE_FITS"]);
    // Nothing of theirs beyond that: no email, phone, surname or their own window.
    const said = JSON.stringify(found);
    for (const secret of [b.email, b.phone, "Lim", '"toHour":21']) expect(said).not.toContain(secret);
    // Proposals on, then off, as the request's own choice.
    expect(await myProposalConsents(a.id)).toEqual([mine]);
  });

  it("says how far apart only as a band: no points or score that would give the distance to a stranger who moves their own point (B241)", async () => {
    // Both gave a point, 3.1 km apart; the one asking sets the shortest travel distance there is, as a prober would.
    // Morning, so that nobody another test asks for on this day is found as well.
    const day = { date: addDays(date, 9), fromHour: 8, toHour: 10 };
    const a = await player({ near: { lat: 3.1, lng: 101.6 } });
    const b = await player({ near: { lat: 3.1, lng: 101.63 } });
    const saved = await saveProfile(a.id, { maxKm: 5 });
    if (!saved.ok) throw new Error(saved.error);
    const mine = await wants(a, day);
    await wants(b, day);
    const found = await sessionCandidates(a.id, mine);
    if (!found.ok) throw new Error(found.code);
    expect(found.players).toHaveLength(1);
    const p = found.players[0];
    // What the page is handed for the player (the whole of it goes to the browser): the band and the rule, nothing finer.
    expect(p.distance).toEqual({ km: 5 });
    expect(p.reasons.find((r) => r.code === "NEAR_EACH_OTHER")).toEqual({ code: "NEAR_EACH_OTHER", vars: { km: 5 } });
    for (const r of p.reasons) expect(r).not.toHaveProperty("points");
    expect(p).not.toHaveProperty("score");
    // The same for the proposal both of them see afterwards, as stored and as read.
    const made = await proposeSession(a.id, mine, b.id);
    if (!made.ok) throw new Error(made.code);
    const stored = (await getDb().prepare("SELECT reasons FROM session_proposals WHERE id = ?").get(made.id)) as { reasons: unknown };
    expect(JSON.stringify(stored.reasons)).not.toContain("points");
    for (const u of [a, b]) {
      const view = (await myProposals(u.id)).find((v) => v.id === made.id)!;
      expect(view.reasons.find((r) => r.code === "NEAR_EACH_OTHER")).toEqual({ code: "NEAR_EACH_OTHER", vars: { km: 5 } });
      expect(JSON.stringify(view)).not.toContain("points");
    }
  });

  it("never pairs a declared minor, somebody who has not said, an unconfirmed email, a request without the yes, or a party of two", async () => {
    const a = await player();
    const mine = await wants(a, { date: addDays(date, 1) });
    const day = { date: addDays(date, 1) };
    // A minor and somebody who has not said cannot turn it on.
    const minor = await player({ adult: false });
    const minorReq = (await savePlayIntent(minor.id, request(day)))!;
    expect(await setProposalConsent(minor.id, minorReq, true)).toEqual({ ok: false, code: "PROPOSAL_ADULTS" });
    const unsaid = await player({ adult: null });
    const unsaidReq = (await savePlayIntent(unsaid.id, request(day)))!;
    expect(await setProposalConsent(unsaid.id, unsaidReq, true)).toEqual({ ok: false, code: "PROPOSAL_ADULTS" });
    const unconfirmed = await player({ confirmed: false });
    const unconfirmedReq = (await savePlayIntent(unconfirmed.id, request(day)))!;
    expect(await setProposalConsent(unconfirmed.id, unconfirmedReq, true)).toEqual({ ok: false, code: "PROPOSAL_ADULTS" });
    const two = await player();
    const twoReq = (await savePlayIntent(two.id, request({ ...day, people: 2 })))!;
    expect(await setProposalConsent(two.id, twoReq, true)).toEqual({ ok: false, code: "PROPOSAL_PARTY" });
    // Even with the yes forced on in the database, none of them is shown.
    await getDb().prepare("UPDATE play_intents SET proposals_opted_at = now() WHERE id IN (?, ?, ?, ?)").run(minorReq, unsaidReq, unconfirmedReq, twoReq);
    const silent = await player();
    await savePlayIntent(silent.id, request(day));
    const found = await sessionCandidates(a.id, mine);
    expect(found.ok && found.players).toEqual([]);
    // A declared adult who later says they are under 18 is no longer shown.
    const later = await player();
    await wants(later, day);
    expect((await sessionCandidates(a.id, mine)).ok && (await sessionCandidates(a.id, mine) as { players: { userId: number }[] }).players.map((p) => p.userId)).toEqual([later.id]);
    await getDb().prepare("UPDATE player_profiles SET adult = 0 WHERE user_id = ?").run(later.id);
    expect(((await sessionCandidates(a.id, mine)) as { players: unknown[] }).players).toEqual([]);
    // A minor asking for players gets nobody either.
    const asks = await sessionCandidates(minor.id, minorReq);
    expect(asks.ok && asks.players).toEqual([]);
  });

  it("never across a block either way, and a block ends a proposal between them quietly", async () => {
    const day = { date: addDays(date, 2) };
    const a = await player();
    const b = await player();
    const mine = await wants(a, day);
    await wants(b, day);
    const made = await proposeSession(a.id, mine, b.id);
    if (!made.ok) throw new Error(made.code);
    // A proposal not yet agreed is not "having come across each other": the proposal's own block is used.
    expect(await related(a.id, b.id)).toBe(false);
    expect((await blockPlayer(b.id, a.id, { related: true })).ok).toBe(true);
    expect(((await getDb().prepare("SELECT status FROM session_proposals WHERE id = ?").get(made.id)) as { status: string }).status).toBe("ended");
    expect(((await sessionCandidates(a.id, mine)) as { players: unknown[] }).players).toEqual([]);
    expect(await proposeSession(a.id, mine, b.id)).toMatchObject({ ok: false, code: "PROPOSAL_NOT_AVAILABLE" });
    expect(await answerProposal(b.id, made.id, "accept")).toMatchObject({ ok: false, code: "PROPOSAL_GONE" });
  });

  it("lets either side of a proposal block or report the other, and nobody else", async () => {
    const day = { date: addDays(date, 3) };
    const a = await player();
    const b = await player();
    const stranger = await player();
    const ai = await wants(a, day);
    await wants(b, day);
    const made = await proposeSession(a.id, ai, b.id);
    if (!made.ok) throw new Error(made.code);
    expect(await reportFromProposal(stranger.id, made.id, "spam")).toMatchObject({ ok: false, status: 404 });
    expect(await blockFromProposal(stranger.id, made.id)).toMatchObject({ ok: false, status: 404 });
    expect(await reportFromProposal(b.id, made.id, "spam", "Kept proposing")).toEqual({ ok: true });
    const report = (await getDb().prepare("SELECT reporter_id, reported_id, reason, note FROM player_reports WHERE reporter_id = ?").get(b.id)) as Record<string, unknown>;
    expect(report).toEqual({ reporter_id: b.id, reported_id: a.id, reason: "spam", note: "Kept proposing" });
    expect(await blockFromProposal(b.id, made.id)).toEqual({ ok: true });
    expect(await getDb().prepare("SELECT 1 FROM player_blocks WHERE blocker_id = ? AND blocked_id = ?").get(b.id, a.id)).toBeTruthy();
    expect((await myProposals(b.id))[0].status).toBe("ended");
  });

  it("puts a suitable open game first: nobody is proposed while one has places for both", async () => {
    const day = { date: addDays(date, 4) };
    const a = await player();
    const b = await player();
    const host = await player();
    const mine = await wants(a, day);
    await wants(b, day);
    const booked = await createBooking({ courtId, date: day.date, start: 19 * 60, minutes: 60, name: host.name, phone: host.phone, email: host.email, userId: host.id });
    if (!booked.ok) throw new Error(JSON.stringify(booked));
    const game = await openGame(host.id, { bookingCode: booked.booking.code, spots: 3, level: null, share: 5, autoAccept: true, visibility: "public" });
    if (!game.ok) throw new Error(game.error);
    expect(await sessionCandidates(a.id, mine)).toEqual({ ok: true, players: [], gameFirst: true });
    expect(await proposeSession(a.id, mine, b.id)).toMatchObject({ ok: false, code: "PROPOSAL_GAME_FIRST" });
  });
});

describe("proposing, answering and withdrawing", () => {
  it("tells the other once, keeps one proposal per pair and date, and books or charges nothing", async () => {
    const day = { date: addDays(date, 5) };
    const a = await player();
    const b = await player();
    const mine = await wants(a, day);
    await wants(b, day);
    const made = await proposeSession(a.id, mine, b.id);
    expect(made).toMatchObject({ ok: true, status: "proposed" });
    if (!made.ok) return;
    expect(await proposeSession(a.id, mine, b.id)).toEqual({ ok: true, id: made.id, status: "proposed" });
    expect((await messagesTo(b)).map((m) => m.dedupe_key)).toEqual([`session-proposal:${made.id}:proposed`]);
    const seen = await myProposals(b.id);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ id: made.id, role: "invitee", status: "proposed", other: { name: expect.stringMatching(/^Player\d+ L\.$/), level: "intermediate" } });
    expect(seen[0].bookHref).toBeUndefined();
    expect(await answerProposal(b.id, made.id, "accept")).toEqual({ ok: true, id: made.id, status: "agreed" });
    expect((await messagesTo(a)).map((m) => m.dedupe_key)).toEqual([`session-proposal:${made.id}:agreed`]);
    // Agreed: the proposer books, so only the proposer sees where; still nothing booked by anybody.
    const mineNow = (await myProposals(a.id))[0];
    expect(mineNow.bookHref).toContain(`/venue/${venueId}?`);
    expect(mineNow.bookHref).toContain(`court=${courtId}`);
    expect(mineNow.bookHref).toContain("places=2");
    expect(mineNow.bookings).toEqual([]);
    const bookings = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM bookings WHERE user_id IN (?, ?)").get(a.id, b.id)) as { n: number };
    expect(bookings.n).toBe(0);
    expect(await related(a.id, b.id)).toBe(true);
  });

  it("makes two proposing to each other at once one agreed proposal, and two answers at once one yes", async () => {
    const day = { date: addDays(date, 6) };
    const a = await player();
    const b = await player();
    const ai = await wants(a, day);
    const bi = await wants(b, day);
    const [x, y] = await Promise.all([proposeSession(a.id, ai, b.id), proposeSession(b.id, bi, a.id)]);
    expect(x.ok && y.ok).toBe(true);
    const rows = (await getDb().prepare("SELECT id, status FROM session_proposals WHERE pair_low = ? AND pair_high = ?").all(Math.min(a.id, b.id), Math.max(a.id, b.id))) as { id: string; status: string }[];
    expect(rows).toEqual([{ id: expect.any(String), status: "agreed" }]);

    const c = await player();
    const d = await player();
    const ci = await wants(c, day);
    await wants(d, day);
    const made = await proposeSession(c.id, ci, d.id);
    if (!made.ok) throw new Error(made.code);
    const answers = await Promise.all([answerProposal(d.id, made.id, "accept"), answerProposal(d.id, made.id, "accept")]);
    expect(answers).toEqual([{ ok: true, id: made.id, status: "agreed" }, { ok: true, id: made.id, status: "agreed" }]);
    expect((await messagesTo(c)).filter((m) => m.dedupe_key?.endsWith(":agreed"))).toHaveLength(1);
    // Only the one proposed to answers; the proposer cannot say yes for them.
    const e = await player();
    const f = await player();
    const ei = await wants(e, day);
    await wants(f, day);
    const other = await proposeSession(e.id, ei, f.id);
    if (!other.ok) throw new Error(other.code);
    expect(await answerProposal(e.id, other.id, "accept")).toMatchObject({ ok: false, code: "PROPOSAL_NOT_FOUND" });
  });

  it("holds a declined proposal: no second proposal that day from either side", async () => {
    const day = { date: addDays(date, 7) };
    const a = await player();
    const b = await player();
    const ai = await wants(a, day);
    const bi = await wants(b, day);
    const made = await proposeSession(a.id, ai, b.id);
    if (!made.ok) throw new Error(made.code);
    expect(await answerProposal(b.id, made.id, "decline")).toEqual({ ok: true, id: made.id, status: "declined" });
    expect(await messagesTo(a)).toEqual([]);
    expect(await proposeSession(a.id, ai, b.id)).toMatchObject({ ok: false, code: "PROPOSAL_NOT_AVAILABLE" });
    expect(await proposeSession(b.id, bi, a.id)).toMatchObject({ ok: false, code: "PROPOSAL_NOT_AVAILABLE" });
    expect(await answerProposal(b.id, made.id, "accept")).toMatchObject({ ok: false, code: "PROPOSAL_GONE" });
  });

  it("limits proposals made, never withdrawing; withdrawal after a yes tells the other", async () => {
    const day = { date: addDays(date, 8) };
    const a = await player();
    const ai = await wants(a, day);
    const others: User[] = [];
    for (let i = 0; i < PROPOSALS_PER_DAY + 1; i++) {
      const o = await player();
      await wants(o, day);
      others.push(o);
    }
    const made: string[] = [];
    for (let i = 0; i < OPEN_PROPOSALS; i++) {
      const r = await proposeSession(a.id, ai, others[i].id);
      if (!r.ok) throw new Error(r.code);
      made.push(r.id);
    }
    expect(await proposeSession(a.id, ai, others[OPEN_PROPOSALS].id)).toMatchObject({ ok: false, code: "PROPOSAL_OPEN_LIMIT", status: 429 });
    expect(await withdrawProposal(a.id, made[0])).toEqual({ ok: true, id: made[0], status: "withdrawn" });
    expect(await withdrawProposal(a.id, made[0])).toEqual({ ok: true, id: made[0], status: "withdrawn" });
    expect(await withdrawProposal(a.id, made[1])).toMatchObject({ ok: true, status: "withdrawn" });
    for (let i = OPEN_PROPOSALS; i < PROPOSALS_PER_DAY; i++) expect(await proposeSession(a.id, ai, others[i].id)).toMatchObject({ ok: true });
    expect(await proposeSession(a.id, ai, others[PROPOSALS_PER_DAY].id)).toMatchObject({ ok: false, code: "PROPOSAL_LIMIT", status: 429 });
    // Over the limit, withdrawing and declining still work; a withdrawal after a yes tells the one who said it.
    const agreed = made[2];
    expect(await answerProposal(others[2].id, agreed, "accept")).toMatchObject({ ok: true, status: "agreed" });
    expect(await withdrawProposal(a.id, agreed)).toMatchObject({ ok: true, status: "withdrawn" });
    expect((await messagesTo(others[2])).map((m) => m.dedupe_key)).toContain(`session-proposal:${agreed}:off`);
    // Somebody else's proposal is not theirs to withdraw.
    expect(await withdrawProposal(others[0].id, made[3] ?? made[2])).toMatchObject({ ok: false, code: "PROPOSAL_NOT_FOUND" });
  });

  it("runs out: unanswered past its time is gone, and the scheduler marks it so", async () => {
    const day = { date: addDays(date, 9) };
    const a = await player();
    const b = await player();
    const ai = await wants(a, day);
    await wants(b, day);
    const made = await proposeSession(a.id, ai, b.id);
    if (!made.ok) throw new Error(made.code);
    const row = (await getDb().prepare("SELECT expires_at, created_at FROM session_proposals WHERE id = ?").get(made.id)) as { expires_at: string; created_at: string };
    expect(new Date(row.expires_at).getTime() - new Date(row.created_at).getTime()).toBeLessThanOrEqual(24 * 3_600_000 + 60_000);
    await getDb().prepare("UPDATE session_proposals SET expires_at = now() - INTERVAL '1 minute' WHERE id = ?").run(made.id);
    expect((await myProposals(b.id))[0].status).toBe("expired");
    expect(await answerProposal(b.id, made.id, "accept")).toMatchObject({ ok: false, code: "PROPOSAL_GONE" });
    const c = await player();
    const d = await player();
    const ci = await wants(c, day);
    await wants(d, day);
    const other = await proposeSession(c.id, ci, d.id);
    if (!other.ok) throw new Error(other.code);
    await getDb().prepare("UPDATE session_proposals SET expires_at = now() - INTERVAL '1 minute' WHERE id = ?").run(other.id);
    await prunePlayIntents();
    expect(((await getDb().prepare("SELECT status FROM session_proposals WHERE id = ?").get(other.id)) as { status: string }).status).toBe("expired");
    // Expired, the pair may be proposed again.
    expect(await proposeSession(c.id, ci, d.id)).toMatchObject({ ok: true, status: "proposed" });
  });

  it("ends what a request allowed when proposals are turned off, the request is removed or an account closes", async () => {
    const day = { date: addDays(date, 10) };
    const a = await player();
    const b = await player();
    const c = await player();
    const ai = await wants(a, day);
    const bi = await wants(b, day);
    await wants(c, day);
    const toB = await proposeSession(a.id, ai, b.id);
    const toC = await proposeSession(a.id, ai, c.id);
    if (!toB.ok || !toC.ok) throw new Error("proposed");
    await answerProposal(b.id, toB.id, "accept");
    // b turns proposals off: the agreed one is withdrawn by b, a told.
    expect(await setProposalConsent(b.id, bi, false)).toEqual({ ok: true });
    expect(((await getDb().prepare("SELECT status, ended_by FROM session_proposals WHERE id = ?").get(toB.id)) as { status: string; ended_by: number }))
      .toEqual({ status: "withdrawn", ended_by: b.id });
    expect((await messagesTo(a)).map((m) => m.dedupe_key)).toContain(`session-proposal:${toB.id}:off`);
    // a removes the request: the one waiting on c is withdrawn.
    await removePlayIntent(a.id, ai);
    expect(await myPlayIntents(a.id)).toEqual([]);
    expect(((await getDb().prepare("SELECT status FROM session_proposals WHERE id = ?").get(toC.id)) as { status: string }).status).toBe("withdrawn");
    // An account closing withdraws what is open and tells the other.
    const d = await player();
    const e = await player();
    const di = await wants(d, day);
    await wants(e, day);
    const toE = await proposeSession(d.id, di, e.id);
    if (!toE.ok) throw new Error(toE.code);
    await answerProposal(e.id, toE.id, "accept");
    expect((await eraseCustomer(d.id)).ok).toBe(true);
    expect((await messagesTo(e)).map((m) => m.dedupe_key)).toContain(`session-proposal:${toE.id}:off`);
    expect(await getDb().prepare("SELECT 1 FROM session_proposals WHERE id = ?").get(toE.id)).toBeUndefined();
  });
});

describe("at the same moment (B212)", () => {
  /** One person with as many proposals waiting as may be open, but one, and two more people who suit. */
  async function nearTheLimit(day: Parameters<typeof request>[0]) {
    const a = await player();
    const ai = await wants(a, day);
    const others: User[] = [];
    for (let i = 0; i < OPEN_PROPOSALS + 1; i++) {
      const o = await player();
      await wants(o, day);
      others.push(o);
    }
    for (let i = 0; i < OPEN_PROPOSALS - 1; i++) {
      const r = await proposeSession(a.id, ai, others[i].id);
      if (!r.ok) throw new Error(r.code);
    }
    return { a, ai, last: others.slice(OPEN_PROPOSALS - 1) };
  }
  const open = async (u: User) =>
    ((await getDb().prepare("SELECT COUNT(*)::int AS n FROM session_proposals WHERE proposer_id = ? AND status = 'proposed'").get(u.id)) as { n: number }).n;

  it("lets one person's two proposals at once past the open limit only once", async () => {
    const { a, ai, last } = await nearTheLimit({ date: addDays(date, 8), fromHour: 8, toHour: 10 });
    const results = await Promise.all(last.map((o) => proposeSession(a.id, ai, o.id)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toEqual([expect.objectContaining({ code: "PROPOSAL_OPEN_LIMIT", status: 429 })]);
    expect(await open(a)).toBe(OPEN_PROPOSALS);
  });

  /**
   * On PostgreSQL every transaction has a connection of its own, so the calls really overlap: a separate connection holds
   * the row lock they need until every one of them is waiting on it, then lets go, so all of them meet at the lock at once
   * (PGlite runs one transaction at a time, so the races above interleave without this).
   */
  const onPostgres = it.skipIf(!process.env.TEST_DATABASE_URL);
  async function allAtTheLock<T>(lock: { sql: string; params: unknown[] }, calls: (() => Promise<T>)[]): Promise<T[]> {
    const holder = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await holder.connect();
    try {
      await holder.query("BEGIN");
      expect((await holder.query(lock.sql, lock.params)).rowCount).toBeGreaterThan(0);
      const running = calls.map((c) => c());
      const deadline = Date.now() + 20_000;
      let waiting = 0;
      while (waiting < calls.length) {
        if (Date.now() > deadline) throw new Error(`only ${waiting} of ${calls.length} reached the lock`);
        await new Promise((resolve) => setTimeout(resolve, 25));
        waiting = Number((await holder.query(
          "SELECT COUNT(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND pid <> pg_backend_pid()"
        )).rows[0].n);
      }
      await holder.query("COMMIT");
      return await Promise.all(running);
    } finally {
      await holder.end();
    }
  }

  onPostgres("on PostgreSQL, two proposing to each other at once on separate connections make one agreed proposal", async () => {
    // Three rounds on one day, in windows that do not meet (nor the evening the other tests use), so no round's players are another's candidates.
    for (const [fromHour, toHour] of [[8, 10], [11, 13], [14, 16]]) {
      const day = { date: addDays(date, 6), fromHour, toHour };
      const a = await player();
      const b = await player();
      const ai = await wants(a, day);
      const bi = await wants(b, day);
      const [x, y] = await allAtTheLock({ sql: "SELECT id FROM play_intents WHERE id IN ($1, $2) ORDER BY id FOR UPDATE", params: [ai, bi] }, [
        () => proposeSession(a.id, ai, b.id),
        () => proposeSession(b.id, bi, a.id),
      ]);
      // One proposal between them: the call that made it answers "proposed" if the other's yes came after, the other "agreed".
      expect(x.ok && y.ok && x.id === y.id).toBe(true);
      expect([x, y].map((r) => (r.ok ? r.status : r.code))).toContain("agreed");
      const rows = await getDb().prepare("SELECT status FROM session_proposals WHERE pair_low = ? AND pair_high = ?").all(Math.min(a.id, b.id), Math.max(a.id, b.id));
      expect(rows).toEqual([{ status: "agreed" }]);
    }
  });

  onPostgres("on PostgreSQL, answers at once on separate connections: every yes is one yes, told once; a yes and a no, one of them", async () => {
    const day = { date: addDays(date, 9), fromHour: 8, toHour: 10 };
    const c = await player();
    const d = await player();
    const ci = await wants(c, day);
    await wants(d, day);
    const made = await proposeSession(c.id, ci, d.id);
    if (!made.ok) throw new Error(made.code);
    const lock = { sql: "SELECT id FROM session_proposals WHERE id = $1 FOR UPDATE", params: [made.id] };
    const answers = await allAtTheLock(lock, Array.from({ length: 6 }, () => () => answerProposal(d.id, made.id, "accept")));
    expect(answers).toEqual(Array.from({ length: 6 }, () => ({ ok: true, id: made.id, status: "agreed" })));
    expect((await messagesTo(c)).filter((m) => m.dedupe_key?.endsWith(":agreed"))).toHaveLength(1);

    const e = await player();
    const f = await player();
    const ei = await wants(e, day);
    await wants(f, day);
    const other = await proposeSession(e.id, ei, f.id);
    if (!other.ok) throw new Error(other.code);
    const [yes, no] = await allAtTheLock({ ...lock, params: [other.id] }, [() => answerProposal(f.id, other.id, "accept"), () => answerProposal(f.id, other.id, "decline")]);
    const status = ((await getDb().prepare("SELECT status FROM session_proposals WHERE id = ?").get(other.id)) as { status: string }).status;
    expect([yes, no].filter((r) => r.ok)).toEqual([{ ok: true, id: other.id, status }]);
    expect([yes, no].filter((r) => !r.ok)).toEqual([expect.objectContaining({ code: "PROPOSAL_GONE" })]);
  });

  onPostgres("on PostgreSQL, one person's two proposals at once on separate connections pass the open limit only once", async () => {
    const { a, ai, last } = await nearTheLimit({ date: addDays(date, 10), fromHour: 8, toHour: 10 });
    const results = await allAtTheLock({ sql: "SELECT id FROM play_intents WHERE id = $1 FOR UPDATE", params: [ai] }, last.map((o) => () => proposeSession(a.id, ai, o.id)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toEqual([expect.objectContaining({ code: "PROPOSAL_OPEN_LIMIT" })]);
    expect(await open(a)).toBe(OPEN_PROPOSALS);
  });
});

describe("from an agreed proposal to an ordinary game", () => {
  it("the proposer books in the ordinary way and opens it as a private game for the other, invited by name", async () => {
    const day = addDays(date, 11);
    const a = await player();
    const b = await player();
    const ai = await wants(a, { date: day });
    await wants(b, { date: day });
    const made = await proposeSession(a.id, ai, b.id);
    if (!made.ok) throw new Error(made.code);
    // Before a yes there is nothing to arrange.
    expect(await arrangeGame(a.id, made.id, "NOPE")).toMatchObject({ ok: false, code: "PROPOSAL_NOT_AGREED" });
    await answerProposal(b.id, made.id, "accept");
    const p = (await myProposals(a.id))[0];
    // A booking that is not this session (another sport's court, another time) is refused.
    const tennis = await createCourt({ venueId, name: "Tennis 1", sport: "tennis", offPeakRate: 20, peakRate: 20 });
    if (!tennis.ok) throw new Error("tennis");
    const wrong = await createBooking({ courtId: tennis.court.id, date: day, start: p.session.startMin, minutes: 60, name: a.name, phone: a.phone, email: a.email, userId: a.id });
    if (!wrong.ok) throw new Error(JSON.stringify(wrong));
    expect(await arrangeGame(a.id, made.id, wrong.booking.code)).toMatchObject({ ok: false, code: "PROPOSAL_BOOKING" });
    const booked = await createBooking({ courtId: p.session.courtId, date: day, start: p.session.startMin, minutes: 60, name: a.name, phone: a.phone, email: a.email, userId: a.id });
    if (!booked.ok) throw new Error(JSON.stringify(booked));
    expect((await myProposals(a.id))[0].bookings).toEqual([booked.booking.code]);
    // Only the proposer opens it.
    expect(await arrangeGame(b.id, made.id, booked.booking.code)).toMatchObject({ ok: false, code: "PROPOSAL_NOT_AGREED" });
    const done = await arrangeGame(a.id, made.id, booked.booking.code);
    expect(done).toMatchObject({ ok: true, status: "arranged", gameId: expect.any(Number) });
    if (!done.ok) return;
    expect(await arrangeGame(a.id, made.id, booked.booking.code)).toEqual(done);
    const game = (await gameById(done.gameId!))!;
    expect(game).toMatchObject({ hostId: a.id, visibility: "private", spots: 1, adultsOnly: true, share: suggestedShare(booked.booking.totalPrice, 1) });
    const place = (await getDb().prepare("SELECT status, invited_by FROM open_game_players WHERE game_id = ? AND user_id = ?").get(game.id, b.id)) as { status: string; invited_by: number };
    expect(place).toEqual({ status: "invited", invited_by: a.id });
    expect((await messagesTo(b)).some((m) => m.dedupe_key?.startsWith("game-invite:"))).toBe(true);
    expect((await myProposals(b.id))[0]).toMatchObject({ status: "arranged", gameHref: `/games?game=${game.id}` });
    // From here on it is the game's: withdrawing the proposal is refused, joining is the invitation's own path.
    expect(await withdrawProposal(b.id, made.id)).toMatchObject({ ok: false, code: "PROPOSAL_ARRANGED" });
    const joined = await joinReviewed({ id: b.id, phone: b.phone }, game.id);
    expect(joined.ok).toBe(true);
    expect(((await getDb().prepare("SELECT status FROM open_game_players WHERE game_id = ? AND user_id = ?").get(game.id, b.id)) as { status: string }).status).toBe("accepted");
  });

  it("leaves no game when the invitation is refused: a block meanwhile", async () => {
    const day = addDays(date, 12);
    const a = await player();
    const b = await player();
    const ai = await wants(a, { date: day });
    await wants(b, { date: day });
    const made = await proposeSession(a.id, ai, b.id);
    if (!made.ok) throw new Error(made.code);
    await answerProposal(b.id, made.id, "accept");
    const p = (await myProposals(a.id))[0];
    const booked = await createBooking({ courtId: p.session.courtId, date: day, start: p.session.startMin, minutes: 60, name: a.name, phone: a.phone, email: a.email, userId: a.id });
    if (!booked.ok) throw new Error(JSON.stringify(booked));
    await getDb().prepare("INSERT INTO player_blocks (blocker_id, blocked_id) VALUES (?, ?)").run(b.id, a.id);
    expect(await arrangeGame(a.id, made.id, booked.booking.code)).toMatchObject({ ok: false, code: "PROPOSAL_GONE" });
    expect(await getDb().prepare("SELECT 1 FROM open_games WHERE booking_id = ?").get(booked.booking.id)).toBeUndefined();
  });
});

describe("the routes", () => {
  it("counts proposing and turning proposals on, never turning them off, declining or withdrawing", async () => {
    const day = { date: addDays(date, 13) };
    const a = await player();
    const b = await player();
    const cookie = `${SESSION_COOKIE}=${(await createSession(a.id)).token}`;
    const post = (route: typeof proposalsRoute, url: string, body: unknown) => route(new NextRequest(`http://localhost${url}`, {
      method: "POST", headers: { "content-type": "application/json", cookie }, body: JSON.stringify(body),
    }));
    const ai = (await savePlayIntent(a.id, request(day)))!;
    await wants(b, day);
    expect((await post(intentsRoute, "/api/my/play-intents", { action: "proposals", id: ai, on: true })).status).toBe(200);
    const proposed = await post(proposalsRoute, "/api/my/session-proposals", { action: "propose", intentId: ai, userId: b.id });
    expect(proposed.status).toBe(201);
    const { id } = await proposed.json() as { id: string };
    for (let i = 0; i < 8; i++) await post(intentsRoute, "/api/my/play-intents", { action: "proposals", id: ai, on: true });
    expect((await post(intentsRoute, "/api/my/play-intents", { action: "proposals", id: ai, on: true })).status).toBe(429);
    expect((await post(proposalsRoute, "/api/my/session-proposals", { action: "propose", intentId: ai, userId: b.id })).status).toBe(429);
    // Withdrawing, and turning proposals off, are never refused by the limit.
    for (let i = 0; i < 3; i++) expect((await post(proposalsRoute, "/api/my/session-proposals", { action: "withdraw", id })).status).toBe(200);
    expect((await post(intentsRoute, "/api/my/play-intents", { action: "proposals", id: ai, on: false })).status).toBe(200);
    expect(await myProposalConsents(a.id)).toEqual([]);
    // Signed out: nothing.
    const out = await proposalsRoute(new NextRequest("http://localhost/api/my/session-proposals", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }));
    expect(out.status).toBe(401);
  });
});
