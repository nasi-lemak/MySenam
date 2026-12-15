import { getDb, withTransaction } from "./db";
import { newPlanToken, validPlanToken } from "./group-plans";
import { isMarketplace } from "./mode";
import { distanceM } from "./geo";
import { isBlocked } from "./limits";
import { accessRefusal } from "./access";
import { releaseExpiredHolds } from "./holds";
import { withSource } from "./booking-source";
import { searchAvailability } from "./store";
import { shortAdultName } from "./short-name";
import { addDays, formatHour, installZone, slotStartsAt, todayISO, wallClock } from "./time";
import { money, shortDate } from "./region";
import { sportLabel, type T } from "./i18n";
import { toProfile, type Intensity, type ProfileRow } from "./player-profiles";
import { blockedBetween, blockPlayer, reportPlayer, type SafetyResult } from "./player-safety";
import { distanceBand, recommendGames, WEIGHTS } from "./matchmaking";
import { invitePlayer, LEVELS, MAX_NO_SHOWS, openGame, recentNoShows, suggestedShare, type Level } from "./games";
import type { PlayIntent } from "./play-intent";
import type { Sport } from "./types";

/**
 * Sessions proposed between two players who each want to play (ADR 0111; docs/features/matchmaking.md#sessions-proposed-between-two-players).
 *
 * Discovery and intent-matching that feed the one game system (ADR 0016), never a second one: two declared adults who
 * each saved a Make It Happen request and turned on *Let compatible players propose a session with me* for it may be
 * shown to each other, by published rules with the reasons beside them. One proposes a court and time found in real
 * availability at its price then; the other accepts or not. Agreed, the proposer books the court as any booking is booked
 * and opens it as a private open game for the other, invited by name (lib/games.ts `openGame`, `invitePlayer`): from then
 * on the game is the record, with its own lock, invitation, share and leaving. Nothing here books, holds or charges.
 *
 * Bounded to two people, each on a request for one: a party of more is not proposed to anybody. No learning, no hidden
 * signals, no free text; the other's schedule, point and contact are never shown, only a first name and initial, a level,
 * a distance band or the area, and the reasons.
 */

/** Proposals one person may make in a day, and have waiting for an answer at once. Withdrawing and declining are never counted. */
export const PROPOSALS_PER_DAY = 5;
export const OPEN_PROPOSALS = 3;
/** How long a proposal waits for an answer, at most: never past the session's start. */
export const PROPOSAL_HOURS = 24;
/** Players shown for one request. */
export const SHOWN_PLAYERS = 4;
/** Requests read for one ranking, at most. */
const CANDIDATES = 50;

export type PairRefusal =
  | "SAME_PERSON" | "NOT_ADULT" | "NOT_OPTED_IN" | "PARTY" | "SPORT" | "DATE" | "AREA" | "LENGTH" | "WINDOW"
  | "NO_LEVEL" | "LEVEL_GAP" | "INTENSITY" | "TOO_FAR";

export type PairReasonCode = "BOTH_FREE" | "NEAR_EACH_OTHER" | "SAME_AREA" | "LEVEL_SAME" | "LEVEL_NEXT" | "INTENSITY_SAME" | "SHARE_FITS";

export interface PairReason {
  code: PairReasonCode;
  points: number;
  vars?: Record<string, string | number>;
}

/**
 * A reason as a person is shown it: the rule met and what it names, never its points (B241). The distance's points are
 * worked from the exact distance between the two points (up to 20, fewer the further apart), so anybody handed them
 * could move their own point and read how far away the other is to a hundred metres or so; the ranking keeps them on
 * the server, and the page, the stored proposal and its view carry only the band.
 */
export type ShownReason = Pick<PairReason, "code" | "vars">;

export const shownReasons = (reasons: readonly ShownReason[]): ShownReason[] =>
  reasons.map((r) => (r.vars ? { code: r.code, vars: r.vars } : { code: r.code }));

/** One side of a possible pairing: their request and what their playing profile says, as matching needs it. */
export interface PairSide {
  userId: number;
  intent: PlayIntent;
  /** The request lets compatible players propose a session (and has not ended). */
  opted: boolean;
  adult: boolean | null;
  level: Level | undefined;
  intensity: Intensity;
  near: { lat: number; lng: number } | null;
  maxKm: number;
}

export type PairFit =
  | { ok: true; fromHour: number; toHour: number; km: number | null; score: number; reasons: PairReason[] }
  | { ok: false; refusal: PairRefusal };

const step = (a: Level, b: Level) => Math.abs(LEVELS.indexOf(a) - LEVELS.indexOf(b));

/**
 * Whether two requests may be paired, and why, by the published rules (ADR 0111). Hard constraints first: both declared
 * adults and opted in on this request, each for one person, the same activity, area, date and length, start windows that
 * overlap, a declared level for the activity no more than one step apart, intensities that do not clash, and (where both
 * gave a point) within the nearer of the two distances each will travel. Then points, each a reason: the same level 25 or
 * one step 10, the same intensity 10, up to 20 for being close (12 for the same area without points). Pure.
 */
export function pairFit(a: PairSide, b: PairSide): PairFit {
  const no = (refusal: PairRefusal): PairFit => ({ ok: false, refusal });
  if (a.userId === b.userId) return no("SAME_PERSON");
  if (a.adult !== true || b.adult !== true) return no("NOT_ADULT");
  if (!a.opted || !b.opted) return no("NOT_OPTED_IN");
  if (a.intent.people !== 1 || b.intent.people !== 1) return no("PARTY");
  if (a.intent.sport !== b.intent.sport) return no("SPORT");
  if (a.intent.date !== b.intent.date) return no("DATE");
  if (a.intent.area.toLowerCase() !== b.intent.area.toLowerCase()) return no("AREA");
  if (a.intent.minutes !== b.intent.minutes) return no("LENGTH");
  const fromHour = Math.max(a.intent.fromHour, b.intent.fromHour);
  const toHour = Math.min(a.intent.toHour, b.intent.toHour);
  if (fromHour > toHour) return no("WINDOW");
  if (!a.level || !b.level) return no("NO_LEVEL");
  const apart = step(a.level, b.level);
  if (apart > 1) return no("LEVEL_GAP");
  if (a.intensity !== "any" && b.intensity !== "any" && a.intensity !== b.intensity) return no("INTENSITY");
  let km: number | null = null;
  if (a.near && b.near) {
    km = Math.round(distanceM(a.near, b.near) / 100) / 10;
    if (km > Math.min(a.maxKm, b.maxKm)) return no("TOO_FAR");
  }
  const reasons: PairReason[] = [{ code: "BOTH_FREE", points: 0, vars: { date: a.intent.date, from: fromHour, to: toHour } }];
  if (km !== null)
    reasons.push({ code: "NEAR_EACH_OTHER", points: Math.round(WEIGHTS.distanceMax * (1 - km / Math.min(a.maxKm, b.maxKm))), vars: { km: distanceBand(km) } });
  else reasons.push({ code: "SAME_AREA", points: WEIGHTS.area, vars: { area: a.intent.area } });
  reasons.push(apart === 0
    ? { code: "LEVEL_SAME", points: WEIGHTS.levelExact, vars: { level: a.level } }
    : { code: "LEVEL_NEXT", points: WEIGHTS.levelAdjacent, vars: { mine: a.level, theirs: b.level } });
  if (a.intensity !== "any" && a.intensity === b.intensity) reasons.push({ code: "INTENSITY_SAME", points: WEIGHTS.intensity, vars: { intensity: a.intensity } });
  return { ok: true, fromHour, toHour, km, score: reasons.reduce((s, r) => s + r.points, 0), reasons };
}

// ------------------------------------------------------------ reading requests and courts

interface IntentRow {
  id: string; user_id: number; sport: string; area: string; play_date: string; from_hour: number; to_hour: number;
  minutes: number; people: number; max_share: number | string | null; proposals_opted_at: string | Date | null;
  expires_at: string | Date; created_at: string | Date;
}

const intentOf = (r: IntentRow): PlayIntent => ({
  sport: r.sport, area: r.area, date: r.play_date, fromHour: r.from_hour, toHour: r.to_hour, minutes: r.minutes, people: r.people,
  maxShare: r.max_share === null ? null : Number(r.max_share),
});

/** Their sides, read in three queries: requests, profiles and levels for the activity. */
async function sidesOf(rows: IntentRow[]): Promise<Map<string, PairSide>> {
  if (rows.length === 0) return new Map();
  const db = getDb();
  const ids = [...new Set(rows.map((r) => r.user_id))];
  const marks = ids.map(() => "?").join(",");
  const profiles = new Map(((await db.prepare(`SELECT * FROM player_profiles WHERE user_id IN (${marks})`).all(...ids)) as ProfileRow[]).map((p) => [Number(p.user_id), toProfile(p)]));
  const sports = [...new Set(rows.map((r) => r.sport))];
  const levels = (await db.prepare(`SELECT user_id, sport, level FROM player_levels WHERE user_id IN (${marks}) AND sport IN (${sports.map(() => "?").join(",")})`)
    .all(...ids, ...sports)) as { user_id: number; sport: string; level: Level }[];
  const levelOf = new Map(levels.map((l) => [`${l.user_id}|${l.sport}`, l.level]));
  const now = Date.now();
  return new Map(rows.map((r) => {
    const profile = toProfile(undefined);
    const p = profiles.get(Number(r.user_id)) ?? profile;
    return [r.id, {
      userId: Number(r.user_id), intent: intentOf(r),
      opted: r.proposals_opted_at !== null && new Date(r.expires_at).getTime() > now,
      adult: p.adult, level: levelOf.get(`${r.user_id}|${r.sport}`), intensity: p.intensity, near: p.near, maxKm: p.maxKm,
    }];
  }));
}

export interface SuggestedSession {
  venueId: number; venue: string; courtId: number; court: string; startMin: number; minutes: number;
  /** The court's total now, mandatory fees and lights included, and each one's half of it to the 50 sen. */
  price: number; share: number;
}

/** Whether the venue takes this account: its number not refused, its access, and fewer than the most missed games there. */
async function venueTakes(venueId: number, userId: number): Promise<boolean> {
  const user = (await getDb().prepare("SELECT phone FROM users WHERE id = ?").get(userId)) as { phone: string } | undefined;
  if (!user) return false;
  return !(await isBlocked(venueId, user.phone)) && !(await accessRefusal(venueId, userId)) && (await recentNoShows(userId, venueId)) < MAX_NO_SHOWS;
}

/**
 * A court for the two, from court search as anybody sees it now (`searchAvailability`: the board's availability and
 * `priceBooking`'s total, lights and fees included), cheapest first: a public, ordinary court (not one needing a sign-off,
 * sold by the game or by lane) free for the length in the hours both are free, whose half fits each one's budget, at a
 * venue within each one's travel distance and taking both. Null when there is none: then nothing is proposed.
 */
async function sessionCourt(a: PairSide, b: PairSide, fit: Extract<PairFit, { ok: true }>, venueIds?: number[]): Promise<SuggestedSession | null> {
  await releaseExpiredHolds();
  const found = await searchAvailability({ sport: a.intent.sport as Sport, area: a.intent.area, date: a.intent.date, fromHour: fit.fromHour, toHour: fit.toHour,
    minutes: a.intent.minutes, places: 2, sort: "cheapest", limit: 60, venueIds });
  const takes = new Map<string, boolean>();
  for (const r of found) {
    if (r.venue.access !== "public") continue;
    if (r.games || r.laneOnArrival || r.needs) continue;
    const share = suggestedShare(r.totalPrice, 1);
    if ([a, b].some((s) => s.intent.maxShare !== null && share > s.intent.maxShare)) continue;
    const at = r.venue.lat !== null && r.venue.lng !== null ? { lat: Number(r.venue.lat), lng: Number(r.venue.lng) } : null;
    if (at && [a, b].some((s) => s.near && distanceM(s.near, at) / 1000 > s.maxKm)) continue;
    let ok = true;
    for (const s of [a, b]) {
      const key = `${r.venue.id}|${s.userId}`;
      if (!takes.has(key)) takes.set(key, await venueTakes(r.venue.id, s.userId));
      ok &&= takes.get(key)!;
    }
    if (!ok) continue;
    return { venueId: r.venue.id, venue: r.venue.name, courtId: r.court.id, court: r.court.name, startMin: r.startMin, minutes: a.intent.minutes, price: r.totalPrice, share };
  }
  return null;
}

export interface SessionCandidate {
  userId: number;
  /** First name and initial only. */
  name: string;
  level: Level;
  /** A band of how far apart the two are, where both gave a point; otherwise the area both named. */
  distance: { km: number } | { area: string };
  /** The rules met, in the order they were weighed; never their points (B241). Best first is the order of the list. */
  reasons: ShownReason[];
  session: SuggestedSession;
  /** The hours both are free to start in. */
  fromHour: number;
  toHour: number;
}

export type CandidatesResult =
  | { ok: true; players: SessionCandidate[]; gameFirst: boolean }
  | { ok: false; code: "PROPOSAL_REQUEST_GONE" | "PROPOSAL_NOT_ON" };

async function ownIntent(userId: number, intentId: string): Promise<IntentRow | null> {
  if (!validPlanToken(intentId)) return null;
  return ((await getDb().prepare("SELECT * FROM play_intents WHERE id = ? AND user_id = ? AND expires_at > now()").get(intentId, userId)) as IntentRow | undefined) ?? null;
}

/**
 * Players a proposal could go to for one of the person's own requests, best first (at most four), each with a court that
 * suits both. Only on the marketplace, for a request they turned proposals on for; never anybody across a block either
 * way, with an email not confirmed, with a proposal already between them for the date or one declined, or with three
 * missed games counted, nor anybody (this person included) with a session agreed for the activity that day. Where a
 * public open game suits the request for two, it comes first: nobody is shown
 * (`gameFirst`), and Make It Happen shows the game.
 */
export async function sessionCandidates(userId: number, intentId: string, opts: { venueIds?: number[]; limit?: number } = {}): Promise<CandidatesResult> {
  const mine = await ownIntent(userId, intentId);
  if (!mine) return { ok: false, code: "PROPOSAL_REQUEST_GONE" };
  if (mine.proposals_opted_at === null || !isMarketplace()) return { ok: false, code: "PROPOSAL_NOT_ON" };
  const own = intentOf(mine);
  const me = (await sidesOf([mine])).get(mine.id)!;
  if (me.adult !== true || own.people !== 1 || (await recentNoShows(userId, null)) >= MAX_NO_SHOWS) return { ok: true, players: [], gameFirst: false };
  // A session already agreed for the activity that day is this request's: nobody more is shown.
  if (await getDb().prepare("SELECT 1 FROM session_proposals WHERE (proposer_id = ? OR invitee_id = ?) AND sport = ? AND play_date = ? AND status IN ('agreed', 'arranged') LIMIT 1")
    .get(userId, userId, own.sport, own.date)) return { ok: true, players: [], gameFirst: false };
  const games = await recommendGames(userId, { sport: own.sport as Sport, venueIds: opts.venueIds, intent: { ...own, people: 2 }, limit: 1 });
  if (games.games.length > 0) return { ok: true, players: [], gameFirst: true };
  const rows = (await getDb().prepare(`
    SELECT i.* FROM play_intents i
      JOIN users u ON u.id = i.user_id AND u.email_confirmed_at IS NOT NULL
      JOIN player_profiles p ON p.user_id = i.user_id AND p.adult = 1
     WHERE i.proposals_opted_at IS NOT NULL AND i.expires_at > now() AND i.user_id <> ?
       AND i.sport = ? AND lower(i.area) = lower(?) AND i.play_date = ? AND i.people = 1 AND i.minutes = ?
       AND i.from_hour <= ? AND i.to_hour >= ?
       AND NOT EXISTS (SELECT 1 FROM player_blocks k WHERE (k.blocker_id = ? AND k.blocked_id = i.user_id) OR (k.blocker_id = i.user_id AND k.blocked_id = ?))
       AND NOT EXISTS (SELECT 1 FROM session_proposals s WHERE s.pair_low = LEAST(i.user_id, ?) AND s.pair_high = GREATEST(i.user_id, ?)
                         AND s.sport = i.sport AND s.play_date = i.play_date AND s.status IN ('proposed', 'agreed', 'arranged', 'declined'))
       -- Somebody with a session agreed for the activity that day has theirs: they are not shown to anybody else.
       AND NOT EXISTS (SELECT 1 FROM session_proposals s WHERE (s.proposer_id = i.user_id OR s.invitee_id = i.user_id)
                         AND s.sport = i.sport AND s.play_date = i.play_date AND s.status IN ('agreed', 'arranged'))
     ORDER BY i.created_at, i.id LIMIT ${CANDIDATES}
  `).all(userId, own.sport, own.area, own.date, own.minutes, own.toHour, own.fromHour, userId, userId, userId, userId)) as IntentRow[];
  // One request per person: their oldest that suits.
  const seen = new Set<number>();
  const theirs = rows.filter((r) => !seen.has(Number(r.user_id)) && seen.add(Number(r.user_id)));
  const sides = await sidesOf(theirs);
  const fits: { side: PairSide; fit: Extract<PairFit, { ok: true }>; order: number }[] = [];
  for (const [i, r] of theirs.entries()) {
    const side = sides.get(r.id)!;
    const fit = pairFit(me, side);
    if (!fit.ok) continue;
    if ((await recentNoShows(side.userId, null)) >= MAX_NO_SHOWS) continue;
    fits.push({ side, fit, order: i });
  }
  // Best first; then the request waiting longest, then the account, so the order never wobbles.
  fits.sort((x, y) => y.fit.score - x.fit.score || x.order - y.order || x.side.userId - y.side.userId);
  const names = new Map(((await getDb().prepare(`SELECT id, name FROM users WHERE id IN (${fits.map(() => "?").join(",") || "NULL"})`)
    .all(...fits.map((f) => f.side.userId))) as { id: number; name: string }[]).map((u) => [Number(u.id), u.name]));
  const limit = Math.min(Math.max(opts.limit ?? SHOWN_PLAYERS, 1), SHOWN_PLAYERS);
  const players: SessionCandidate[] = [];
  for (const { side, fit } of fits) {
    if (players.length >= limit) break;
    const session = await sessionCourt(me, side, fit, opts.venueIds);
    if (!session) continue;
    const reasons = [...fit.reasons];
    if (own.maxShare !== null || side.intent.maxShare !== null) reasons.push({ code: "SHARE_FITS", points: WEIGHTS.withinBudget, vars: { share: session.share } });
    players.push({
      userId: side.userId, name: shortAdultName(names.get(side.userId) ?? ""), level: side.level!,
      distance: fit.km !== null ? { km: distanceBand(fit.km) } : { area: own.area },
      reasons: shownReasons(reasons), session, fromHour: fit.fromHour, toHour: fit.toHour,
    });
  }
  return { ok: true, players, gameFirst: false };
}

// ------------------------------------------------------------ consent

/**
 * Turn on, or off, letting compatible players propose a session on one saved request. On: marketplace only, a declared
 * adult with a confirmed email, a request for one person still to come. Off is never refused (and never counted by a
 * limit): it withdraws every proposal still waiting or agreed that the request allowed.
 */
export async function setProposalConsent(userId: number, intentId: string, on: boolean): Promise<{ ok: true } | { ok: false; code: "PROPOSAL_REQUEST_GONE" | "PROPOSAL_ADULTS" | "PROPOSAL_PARTY" }> {
  if (!validPlanToken(intentId)) return { ok: false, code: "PROPOSAL_REQUEST_GONE" };
  const db = getDb();
  if (!on) {
    await withTransaction(async () => {
      await db.prepare("UPDATE play_intents SET proposals_opted_at = NULL WHERE id = ? AND user_id = ?").run(intentId, userId);
      await endProposalsOfIntent(userId, intentId);
    });
    return { ok: true };
  }
  const intent = await ownIntent(userId, intentId);
  if (!intent || !isMarketplace()) return { ok: false, code: "PROPOSAL_REQUEST_GONE" };
  if (intent.people !== 1) return { ok: false, code: "PROPOSAL_PARTY" };
  const who = (await db.prepare("SELECT u.email_confirmed_at, p.adult FROM users u LEFT JOIN player_profiles p ON p.user_id = u.id WHERE u.id = ?").get(userId)) as
    | { email_confirmed_at: string | null; adult: number | null } | undefined;
  if (!who || who.email_confirmed_at === null || who.adult !== 1) return { ok: false, code: "PROPOSAL_ADULTS" };
  await db.prepare("UPDATE play_intents SET proposals_opted_at = COALESCE(proposals_opted_at, now()) WHERE id = ? AND user_id = ?").run(intentId, userId);
  return { ok: true };
}

export async function myProposalConsents(userId: number): Promise<string[]> {
  const rows = (await getDb().prepare("SELECT id FROM play_intents WHERE user_id = ? AND expires_at > now() AND proposals_opted_at IS NOT NULL").all(userId)) as { id: string }[];
  return rows.map((r) => r.id);
}

// ------------------------------------------------------------ proposing, answering, withdrawing

interface ProposalRow {
  id: string; proposer_id: number; invitee_id: number; proposer_intent: string | null; invitee_intent: string | null;
  sport: string; area: string; play_date: string; from_hour: number; to_hour: number; venue_id: number; court_id: number;
  start_min: number; minutes: number; price: number | string; share: number | string; reasons: ShownReason[] | string;
  status: ProposalStatus; ended_by: number | null; game_id: number | null; expires_at: string | Date; created_at: string | Date;
}

export type ProposalStatus = "proposed" | "agreed" | "arranged" | "declined" | "withdrawn" | "expired" | "ended";

export type ProposalCode =
  | "PROPOSAL_NOT_FOUND" | "PROPOSAL_NOT_AVAILABLE" | "PROPOSAL_GAME_FIRST" | "PROPOSAL_LIMIT" | "PROPOSAL_OPEN_LIMIT"
  | "PROPOSAL_GONE" | "PROPOSAL_ARRANGED" | "PROPOSAL_NOT_AGREED" | "PROPOSAL_BOOKING" | "PROPOSAL_REQUEST_GONE" | "PROPOSAL_NOT_ON";

export type ProposalResult =
  | { ok: true; id: string; status: ProposalStatus; gameId?: number }
  | { ok: false; code: ProposalCode; status: number; error?: string };

const refuse = (code: ProposalCode, status: number, error?: string): ProposalResult => ({ ok: false, code, status, ...(error ? { error } : {}) });

const sessionStart = (p: { play_date: string; start_min: number }) => slotStartsAt(p.play_date, p.start_min / 60);

/** Both still declared adults, both requests still on, no block either way, fewer than the most missed games: or why not. */
async function stillPairable(p: ProposalRow): Promise<boolean> {
  if (sessionStart(p).getTime() <= Date.now()) return false;
  const db = getDb();
  const live = (await db.prepare(`
    SELECT COUNT(*)::int AS n FROM play_intents i JOIN player_profiles pp ON pp.user_id = i.user_id AND pp.adult = 1
     WHERE i.id IN (?, ?) AND i.expires_at > now() AND i.proposals_opted_at IS NOT NULL
  `).get(p.proposer_intent, p.invitee_intent)) as { n: number };
  if (Number(live.n) !== 2) return false;
  if (await blockedBetween(p.proposer_id, p.invitee_id)) return false;
  for (const id of [p.proposer_id, p.invitee_id]) if ((await recentNoShows(id, null)) >= MAX_NO_SHOWS) return false;
  return true;
}

/**
 * Propose a session to a player shown for one of the person's requests: re-found now by the same rules, with a court free
 * now at its current price (`sessionCandidates`). At most PROPOSALS_PER_DAY a day and OPEN_PROPOSALS waiting at once. One
 * proposal per pair, activity and date: proposing again gives the one there is; two proposing to each other at once is
 * both saying yes, so the second agrees to the first. Refused in one answer (`PROPOSAL_NOT_AVAILABLE`) whatever the
 * reason the player cannot be proposed to (a block, a declined proposal, their request gone), so none can be told apart.
 */
/** Whether this person has made as many proposals as a day allows, or has as many waiting as may be open at once. */
async function proposerLimit(userId: number): Promise<ProposalResult | null> {
  const counts = (await getDb().prepare(`
    SELECT COUNT(*) FILTER (WHERE created_at > now() - INTERVAL '1 day')::int AS today,
           COUNT(*) FILTER (WHERE status = 'proposed' AND expires_at > now())::int AS open
      FROM session_proposals WHERE proposer_id = ?
  `).get(userId)) as { today: number; open: number };
  if (Number(counts.today) >= PROPOSALS_PER_DAY) return refuse("PROPOSAL_LIMIT", 429);
  if (Number(counts.open) >= OPEN_PROPOSALS) return refuse("PROPOSAL_OPEN_LIMIT", 429);
  return null;
}

export async function proposeSession(userId: number, intentId: string, otherId: number, opts: { venueIds?: number[] } = {}): Promise<ProposalResult> {
  const db = getDb();
  const mine = await ownIntent(userId, intentId);
  if (!mine) return refuse("PROPOSAL_REQUEST_GONE", 404);
  const [low, high] = userId < otherId ? [userId, otherId] : [otherId, userId];
  const existing = (await db.prepare("SELECT * FROM session_proposals WHERE pair_low = ? AND pair_high = ? AND sport = ? AND play_date = ? AND status IN ('proposed', 'agreed', 'arranged')")
    .get(low, high, mine.sport, mine.play_date)) as ProposalRow | undefined;
  if (existing && Number(existing.proposer_id) === otherId && existing.status === "proposed") return answerProposal(userId, existing.id, "accept");
  if (existing) return { ok: true, id: existing.id, status: existing.status };
  // Counted here to refuse early, and again in the transaction that makes it (B212): two at once must not both pass.
  const overLimit = await proposerLimit(userId);
  if (overLimit) return overLimit;
  const found = await sessionCandidates(userId, intentId, { venueIds: opts.venueIds });
  if (!found.ok) return refuse(found.code, 409);
  if (found.gameFirst) return refuse("PROPOSAL_GAME_FIRST", 409);
  const them = found.players.find((p) => p.userId === otherId);
  if (!them) return refuse("PROPOSAL_NOT_AVAILABLE", 404);
  const theirIntent = (await db.prepare(`
    SELECT id FROM play_intents WHERE user_id = ? AND proposals_opted_at IS NOT NULL AND expires_at > now() AND sport = ? AND lower(area) = lower(?)
       AND play_date = ? AND people = 1 AND minutes = ? AND from_hour <= ? AND to_hour >= ? ORDER BY created_at, id LIMIT 1
  `).get(otherId, mine.sport, mine.area, mine.play_date, mine.minutes, them.toHour, them.fromHour)) as { id: string } | undefined;
  if (!theirIntent) return refuse("PROPOSAL_NOT_AVAILABLE", 404);
  const s = them.session;
  const expires = new Date(Math.min(Date.now() + PROPOSAL_HOURS * 3_600_000, sessionStart({ play_date: mine.play_date, start_min: s.startMin }).getTime()));
  const id = newPlanToken();
  const made = await withTransaction(async (): Promise<ProposalResult | "accept"> => {
    // Both requests under their row lock, in one order, so a request turned off or removed meanwhile is seen.
    const locked = (await db.prepare("SELECT id FROM play_intents WHERE id IN (?, ?) AND expires_at > now() AND proposals_opted_at IS NOT NULL ORDER BY id FOR UPDATE")
      .all(mine.id, theirIntent.id)) as { id: string }[];
    if (locked.length !== 2) return refuse("PROPOSAL_NOT_AVAILABLE", 404);
    // Read in the serializable transaction that inserts: two proposals by one person at once (to two people) cannot both
    // pass on the same count, since the one that read before the other's insert is run again (B212).
    const over = await proposerLimit(userId);
    if (over) return over;
    const inserted = await db.prepare(`
      INSERT INTO session_proposals (id, proposer_id, invitee_id, pair_low, pair_high, proposer_intent, invitee_intent, sport, area, play_date,
                                     from_hour, to_hour, venue_id, court_id, start_min, minutes, price, share, reasons, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?)
      ON CONFLICT DO NOTHING
    `).run(id, userId, otherId, low, high, mine.id, theirIntent.id, mine.sport, mine.area, mine.play_date, them.fromHour, them.toHour,
      s.venueId, s.courtId, s.startMin, s.minutes, s.price, s.share, JSON.stringify(them.reasons), expires.toISOString());
    if (inserted.changes === 0) {
      // Made meanwhile: by the other, to this person (then this is a yes), or by this person already.
      const now = (await db.prepare("SELECT * FROM session_proposals WHERE pair_low = ? AND pair_high = ? AND sport = ? AND play_date = ? AND status IN ('proposed', 'agreed', 'arranged')")
        .get(low, high, mine.sport, mine.play_date)) as ProposalRow | undefined;
      if (!now) return refuse("PROPOSAL_NOT_AVAILABLE", 404);
      if (Number(now.proposer_id) === otherId && now.status === "proposed") return "accept";
      return { ok: true, id: now.id, status: now.status };
    }
    const p = (await db.prepare("SELECT * FROM session_proposals WHERE id = ?").get(id)) as ProposalRow;
    await tell(otherId, p, "proposed", userId);
    return { ok: true, id, status: "proposed" };
  });
  if (made === "accept") {
    const again = (await db.prepare("SELECT id FROM session_proposals WHERE pair_low = ? AND pair_high = ? AND sport = ? AND play_date = ? AND status = 'proposed'")
      .get(low, high, mine.sport, mine.play_date)) as { id: string } | undefined;
    return again ? answerProposal(userId, again.id, "accept") : refuse("PROPOSAL_NOT_AVAILABLE", 404);
  }
  return made;
}

async function lockProposal(id: string): Promise<ProposalRow | undefined> {
  if (!validPlanToken(id)) return undefined;
  return (await getDb().prepare("SELECT * FROM session_proposals WHERE id = ? FOR UPDATE").get(id)) as ProposalRow | undefined;
}

const party = (p: ProposalRow, userId: number) => Number(p.proposer_id) === userId || Number(p.invitee_id) === userId;
const otherOf = (p: ProposalRow, userId: number) => (Number(p.proposer_id) === userId ? Number(p.invitee_id) : Number(p.proposer_id));
const lapsed = (p: ProposalRow) => (p.status === "proposed" || p.status === "agreed") && new Date(p.expires_at).getTime() <= Date.now();

/**
 * The invitee's answer, under the proposal's row lock: yes (both said yes: agreed, waiting for the proposer to book until
 * the session's start, the proposer told) or not this time (the proposer sees it on the page; no email). Answering yes
 * again gives the same answer; a proposal no longer waiting, run out, or whose pair can no longer be paired (a block, a
 * request turned off, an age said differently) is `PROPOSAL_GONE`.
 */
export async function answerProposal(userId: number, id: string, answer: "accept" | "decline"): Promise<ProposalResult> {
  return withTransaction(async (): Promise<ProposalResult> => {
    const db = getDb();
    const p = await lockProposal(id);
    if (!p || Number(p.invitee_id) !== userId) return refuse("PROPOSAL_NOT_FOUND", 404);
    if (p.status === "agreed" && answer === "accept") return { ok: true, id, status: "agreed" };
    if (p.status === "declined" && answer === "decline") return { ok: true, id, status: "declined" };
    if (p.status !== "proposed") return refuse("PROPOSAL_GONE", 409);
    if (lapsed(p)) {
      await db.prepare("UPDATE session_proposals SET status = 'expired', ended_at = now() WHERE id = ?").run(id);
      return refuse("PROPOSAL_GONE", 409);
    }
    if (answer === "decline") {
      await db.prepare("UPDATE session_proposals SET status = 'declined', answered_at = now(), ended_by = ? WHERE id = ?").run(userId, id);
      return { ok: true, id, status: "declined" };
    }
    if (!(await stillPairable(p))) {
      await db.prepare("UPDATE session_proposals SET status = 'ended', ended_at = now() WHERE id = ?").run(id);
      return refuse("PROPOSAL_GONE", 409);
    }
    await db.prepare("UPDATE session_proposals SET status = 'agreed', answered_at = now(), expires_at = ? WHERE id = ?").run(sessionStart(p).toISOString(), id);
    await tell(Number(p.proposer_id), p, "agreed", userId);
    return { ok: true, id, status: "agreed" };
  });
}

/**
 * Either side withdraws, at any time before it is a game, under the proposal's row lock: never limited, never refused for
 * being done already. The other is told only where they had said yes. Once it is a game, leaving is the game's own.
 */
export async function withdrawProposal(userId: number, id: string): Promise<ProposalResult> {
  return withTransaction(async (): Promise<ProposalResult> => {
    const p = await lockProposal(id);
    if (!p || !party(p, userId)) return refuse("PROPOSAL_NOT_FOUND", 404);
    if (p.status === "arranged") return refuse("PROPOSAL_ARRANGED", 409, "It is a game now: leave the game, or call it off, from Games.");
    if (p.status !== "proposed" && p.status !== "agreed") return { ok: true, id, status: p.status };
    await endOne(p, userId, "withdrawn");
    return { ok: true, id, status: "withdrawn" };
  });
}

async function endOne(p: ProposalRow, by: number, status: "withdrawn" | "ended"): Promise<void> {
  await getDb().prepare("UPDATE session_proposals SET status = ?, ended_by = ?, ended_at = now() WHERE id = ?").run(status, by, p.id);
  if (p.status === "agreed" && !lapsed(p)) await tell(otherOf(p, by), p, "off", by);
}

/** A request turned off or removed: what it allowed and still waits, or is agreed, is withdrawn by its owner. */
export async function endProposalsOfIntent(userId: number, intentId: string): Promise<void> {
  await withTransaction(async () => {
    const rows = (await getDb().prepare(`SELECT * FROM session_proposals WHERE (proposer_intent = ? OR invitee_intent = ?) AND status IN ('proposed', 'agreed') FOR UPDATE`)
      .all(intentId, intentId)) as ProposalRow[];
    for (const p of rows) if (party(p, userId)) await endOne(p, userId, "withdrawn");
  });
}

/** An account closing: every proposal of theirs still waiting or agreed is withdrawn, the other told where they had said yes. */
export async function forgetProposalsOfUser(userId: number): Promise<void> {
  await withTransaction(async () => {
    const rows = (await getDb().prepare("SELECT * FROM session_proposals WHERE (proposer_id = ? OR invitee_id = ?) AND status IN ('proposed', 'agreed') FOR UPDATE")
      .all(userId, userId)) as ProposalRow[];
    for (const p of rows) await endOne(p, userId, "withdrawn");
  });
}

/** Proposals past their time are marked so, and those for sessions over a month gone are deleted (the outbox tick). */
export async function pruneProposals(): Promise<void> {
  const db = getDb();
  await db.prepare("UPDATE session_proposals SET status = 'expired', ended_at = now() WHERE status IN ('proposed', 'agreed') AND expires_at <= now()").run();
  await db.prepare("DELETE FROM session_proposals WHERE play_date < ?").run(addDays(todayISO(), -30));
}

// ------------------------------------------------------------ from an agreed proposal to an ordinary game

/**
 * The proposer, having booked a court in the ordinary way, opens it as the session: a private open game for one more
 * player, for adults only, the share half the court (none on a court paid in full), and the other invited by name
 * (`openGame`, `invitePlayer`: their checks, lock, limits and email). All or nothing, under the proposal's row lock: an
 * invitation refused leaves no game. The booking must be theirs, of the activity, on the date, in the area, for the
 * length, starting in the hours both are free; nothing here books or charges.
 */
export async function arrangeGame(userId: number, id: string, bookingCode: unknown): Promise<ProposalResult> {
  if (typeof bookingCode !== "string" || !bookingCode.trim()) return refuse("PROPOSAL_BOOKING", 400);
  class Refused extends Error { constructor(readonly result: ProposalResult) { super("refused"); } }
  try {
    return await withTransaction(async (): Promise<ProposalResult> => {
      const db = getDb();
      const p = await lockProposal(id);
      if (!p || !party(p, userId)) return refuse("PROPOSAL_NOT_FOUND", 404);
      if (p.status === "arranged") return { ok: true, id, status: "arranged", gameId: p.game_id ?? undefined };
      if (Number(p.proposer_id) !== userId || p.status !== "agreed" || lapsed(p)) return refuse("PROPOSAL_NOT_AGREED", 409);
      const booking = (await db.prepare(`
        SELECT b.total_price::float AS total, b.payment_status FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
         WHERE UPPER(b.code) = UPPER(?) AND b.user_id = ? AND b.status = 'confirmed' AND b.sport = ? AND b.date = ? AND lower(v.area) = lower(?)
           AND b.start_min BETWEEN ? AND ? AND b.end_min - b.start_min = ?
      `).get(bookingCode.trim(), userId, p.sport, p.play_date, p.area, p.from_hour * 60, p.to_hour * 60, p.minutes)) as { total: number; payment_status: string } | undefined;
      if (!booking) return refuse("PROPOSAL_BOOKING", 409);
      if (!(await stillPairable(p))) return refuse("PROPOSAL_GONE", 409);
      const share = booking.payment_status === "paid" ? 0 : suggestedShare(booking.total, 1);
      const game = await openGame(userId, { bookingCode: bookingCode.trim(), spots: 1, level: null, share, autoAccept: false, visibility: "private", adultsOnly: true });
      if (!game.ok) throw new Refused(refuse("PROPOSAL_BOOKING", game.status ?? 409, game.error));
      const invited = await invitePlayer(userId, game.game.id, Number(p.invitee_id));
      if (!invited.ok) throw new Refused(refuse("PROPOSAL_GONE", invited.status ?? 409, invited.error));
      await db.prepare("UPDATE session_proposals SET status = 'arranged', game_id = ?, ended_at = now() WHERE id = ?").run(game.game.id, id);
      return { ok: true, id, status: "arranged", gameId: game.game.id };
    });
  } catch (e) {
    if (e instanceof Refused) return e.result;
    throw e;
  }
}

/** Block the other side of a proposal they share (which counts as having come across each other): it ends every proposal between them. */
export async function blockFromProposal(userId: number, id: string): Promise<SafetyResult> {
  const p = validPlanToken(id) ? ((await getDb().prepare("SELECT * FROM session_proposals WHERE id = ?").get(id)) as ProposalRow | undefined) : undefined;
  if (!p || !party(p, userId)) return { ok: false, error: "Not found.", status: 404 };
  return blockPlayer(userId, otherOf(p, userId), { related: true });
}

/** Report the other side of a proposal they share to the platform's owners. */
export async function reportFromProposal(userId: number, id: string, reason: unknown, note?: unknown): Promise<SafetyResult> {
  const p = validPlanToken(id) ? ((await getDb().prepare("SELECT * FROM session_proposals WHERE id = ?").get(id)) as ProposalRow | undefined) : undefined;
  if (!p || !party(p, userId)) return { ok: false, error: "Not found.", status: 404 };
  return reportPlayer(userId, { userId: otherOf(p, userId), reason, note }, { related: true });
}

// ------------------------------------------------------------ what each side sees

export interface ProposalView {
  id: string;
  /** Whether this person proposed it (and so books it), or was proposed to. */
  role: "proposer" | "invitee";
  status: ProposalStatus;
  other: { name: string; level: Level | null };
  sport: string; area: string; date: string; fromHour: number; toHour: number;
  session: SuggestedSession;
  reasons: ShownReason[];
  expiresAt: string;
  /** The same, on the install's clock: the day and minute an answer is waited for until. */
  expires: { date: string; minute: number };
  /** For the proposer, once agreed: the venue's booking page with the court, time and two places filled in. */
  bookHref?: string;
  /** For the proposer, once agreed: their own bookings that could be opened as this session. */
  bookings?: string[];
  gameHref?: string;
}

function clockOf(at: Date): { date: string; minute: number } {
  const c = wallClock(at, installZone());
  return { date: `${c.y}-${String(c.m).padStart(2, "0")}-${String(c.d).padStart(2, "0")}`, minute: c.h * 60 + c.min };
}

/** A person's proposals for sessions still to come, either way, newest first: those waiting or agreed, and those ended in the last week. */
export async function myProposals(userId: number): Promise<ProposalView[]> {
  const db = getDb();
  const rows = (await db.prepare(`
    SELECT s.*, v.name AS venue_name, c.name AS court_name, u.name AS other_name, pl.level AS other_level
      FROM session_proposals s JOIN venues v ON v.id = s.venue_id JOIN courts c ON c.id = s.court_id
      JOIN users u ON u.id = CASE WHEN s.proposer_id = ? THEN s.invitee_id ELSE s.proposer_id END
      LEFT JOIN player_levels pl ON pl.user_id = u.id AND pl.sport = s.sport
     WHERE (s.proposer_id = ? OR s.invitee_id = ?) AND s.play_date >= ?
       AND (s.status IN ('proposed', 'agreed', 'arranged') OR COALESCE(s.ended_at, s.answered_at, s.created_at) > now() - INTERVAL '7 days')
     ORDER BY s.created_at DESC, s.id LIMIT 20
  `).all(userId, userId, userId, todayISO())) as (ProposalRow & { venue_name: string; court_name: string; other_name: string; other_level: Level | null })[];
  const agreedMine = rows.filter((r) => Number(r.proposer_id) === userId && r.status === "agreed" && !lapsed(r));
  const bookings = agreedMine.length === 0 ? [] : (await db.prepare(`
    SELECT b.code, b.sport, b.date, b.start_min, b.end_min, v.area FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
     LEFT JOIN open_games g ON g.booking_id = b.id
     WHERE b.user_id = ? AND b.status = 'confirmed' AND b.class_id IS NULL AND b.date >= ? AND g.id IS NULL ORDER BY b.date, b.start_min LIMIT 50
  `).all(userId, todayISO())) as { code: string; sport: string; date: string; start_min: number; end_min: number; area: string }[];
  return rows.map((r) => {
    const status: ProposalStatus = lapsed(r) ? "expired" : r.status;
    const session: SuggestedSession = { venueId: Number(r.venue_id), venue: r.venue_name, courtId: Number(r.court_id), court: r.court_name,
      startMin: r.start_min, minutes: r.minutes, price: Number(r.price), share: Number(r.share) };
    const proposer = Number(r.proposer_id) === userId;
    const view: ProposalView = {
      id: r.id, role: proposer ? "proposer" : "invitee", status,
      other: { name: shortAdultName(r.other_name), level: r.other_level },
      sport: r.sport, area: r.area, date: r.play_date, fromHour: r.from_hour, toHour: r.to_hour, session,
      reasons: shownReasons(typeof r.reasons === "string" ? JSON.parse(r.reasons) as ShownReason[] : r.reasons),
      expiresAt: new Date(r.expires_at).toISOString(),
      expires: clockOf(new Date(r.expires_at)),
    };
    if (proposer && status === "agreed") {
      view.bookHref = withSource(`/venue/${r.venue_id}?` + new URLSearchParams({ sport: r.sport, date: r.play_date, court: String(r.court_id),
        start: String(r.start_min), minutes: String(r.minutes), places: "2" }), "marketplace");
      view.bookings = bookings.filter((b) => b.sport === r.sport && b.date === r.play_date && b.area.toLowerCase() === r.area.toLowerCase() &&
        b.start_min >= r.from_hour * 60 && b.start_min <= r.to_hour * 60 && b.end_min - b.start_min === r.minutes).map((b) => b.code);
    }
    if (status === "arranged" && r.game_id) view.gameHref = `/games?game=${r.game_id}`;
    return view;
  });
}

/** The account's proposals for its data export: what was proposed and how it stands, never the other person. */
export async function proposalsExport(userId: number): Promise<unknown[]> {
  return (await getDb().prepare(`
    SELECT CASE WHEN s.proposer_id = ? THEN 'proposed' ELSE 'received' END AS role, s.sport, s.area, s.play_date, s.start_min, s.minutes,
           v.name AS venue, s.price, s.share, s.status, s.created_at, s.answered_at, s.ended_at
      FROM session_proposals s JOIN venues v ON v.id = s.venue_id WHERE s.proposer_id = ? OR s.invitee_id = ? ORDER BY s.created_at
  `).all(userId, userId, userId)) as unknown[];
}

// ------------------------------------------------------------ emails

/** An email about a proposal, in the reader's language, through the outbox, keyed so it goes once. */
async function tell(userId: number, p: ProposalRow, what: "proposed" | "agreed" | "off", fromId: number): Promise<void> {
  const db = getDb();
  const from = (await db.prepare("SELECT name FROM users WHERE id = ?").get(fromId)) as { name: string } | undefined;
  const place = (await db.prepare("SELECT v.name AS venue, c.name AS court FROM courts c JOIN venues v ON v.id = c.venue_id WHERE c.id = ?").get(p.court_id)) as
    | { venue: string; court: string } | undefined;
  const { baseUrl, emailPlayer } = await import("./outbox");
  const vars = (tr: T) => ({
    name: shortAdultName(from?.name ?? ""), sport: sportLabel(tr, p.sport), area: p.area,
    when: `${shortDate(p.play_date, tr.locale, true)} ${formatHour(p.start_min / 60, tr.locale)}`,
    venue: place?.venue ?? "", court: place?.court ?? "", share: money(Number(p.share).toFixed(2)),
  });
  const lines = {
    proposed: [(tr: T) => tr("mail.session.proposed.s", vars(tr)), (tr: T) => tr("mail.session.proposed.b", vars(tr))],
    agreed: [(tr: T) => tr("mail.session.agreed.s", vars(tr)), (tr: T) => tr("mail.session.agreed.b", vars(tr))],
    off: [(tr: T) => tr("mail.session.off.s", vars(tr)), (tr: T) => tr("mail.session.off.b", vars(tr))],
  } as const;
  const [subject, body] = lines[what];
  await emailPlayer({ venueId: Number(p.venue_id), userId, subject, body, link: `${baseUrl()}/make-it-happen#proposals`, dedupeKey: `session-proposal:${p.id}:${what}` });
}
