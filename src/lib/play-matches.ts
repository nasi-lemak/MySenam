import { getDb, withTransaction } from "./db";
import { newPlanToken, validPlanToken } from "./group-plans";
import { isMarketplace } from "./mode";
import { commonPlay, matchableIntent } from "./play-match-rules";
import type { PlayIntent } from "./play-intent";
import { courtFitsBudget } from "./play-intent";
import { countSearchCourts, SEARCH_COURT_LIMIT, searchAvailability } from "./store";
import { gameById, LEVELS, type Level, MAX_NO_SHOWS, recentNoShows } from "./games";
import { blockedBetween, blockedInGame } from "./player-safety";
import { phoneRefusal } from "./phone-check";
import { isBlocked } from "./limits";
import { LISTED_PUBLICLY } from "./listing";
import { isPastSlot, slotStartsAt } from "./time";
import { accountLocale, baseUrl, enqueue } from "./outbox";
import { linkIn } from "./link-locale";
import { withSource } from "./booking-source";
import { gameSpotsOn } from "./court-activities";

interface RequestRow {
  id: string; user_id: number; sport: string; area: string; play_date: string;
  from_hour: number; to_hour: number; minutes: number; people: number; max_share: string | number | null;
  phone: string; email: string; adult: number | null; intensity: string; declared_level: Level | null;
}
interface ProposalRow {
  id: string; a_intent: string; b_intent: string; venue_id: number; court_id: number;
  start_min: number; quoted_total: number | string; a_accepted: boolean; b_accepted: boolean; linked_game_id: number | null;
  venue_name: string; court_name: string;
}
const requestView = (r: RequestRow): PlayIntent => ({
  sport: r.sport, area: r.area, date: r.play_date, fromHour: r.from_hour, toHour: r.to_hour,
  minutes: r.minutes, people: r.people, maxShare: r.max_share === null ? null : Number(r.max_share),
});
const ACTIVE_REQUEST = `
  SELECT i.*, u.phone, u.email, p.adult, p.intensity, l.level AS declared_level FROM play_intents i JOIN users u ON u.id = i.user_id
    JOIN player_profiles p ON p.user_id = i.user_id
    LEFT JOIN player_levels l ON l.user_id = i.user_id AND l.sport = i.sport
  WHERE i.match_opted_at IS NOT NULL AND i.expires_at > now() AND u.email_confirmed_at IS NOT NULL AND p.adult = 1
`;
const NO_PROPOSAL = "i.match_consumed_at IS NULL AND NOT EXISTS (SELECT 1 FROM play_match_proposals m WHERE m.a_intent = i.id OR m.b_intent = i.id)";
const PREFIX = "play-match:";
const MAX_CANDIDATES = 40;

async function readActive(id: string, lock = false): Promise<RequestRow | undefined> {
  return await getDb().prepare(ACTIVE_REQUEST + " AND i.id = ?" + (lock ? " FOR UPDATE OF i" : "")).get(id) as RequestRow | undefined;
}

async function compatible(a: RequestRow, b: RequestRow): Promise<PlayIntent | null> {
  if (a.user_id === b.user_id) return null;
  const common = commonPlay(requestView(a), requestView(b));
  if (!common || await blockedBetween(a.user_id, b.user_id)) return null;
  if (a.intensity !== "any" && b.intensity !== "any" && a.intensity !== b.intensity) return null;
  if (a.declared_level && b.declared_level && Math.abs(LEVELS.indexOf(a.declared_level) - LEVELS.indexOf(b.declared_level)) > 1) return null;
  const refusals = await Promise.all([phoneRefusal(a.user_id), phoneRefusal(b.user_id), recentNoShows(a.user_id, null), recentNoShows(b.user_id, null)]);
  return refusals[0] || refusals[1] || Number(refusals[2]) >= MAX_NO_SHOWS || Number(refusals[3]) >= MAX_NO_SHOWS ? null : common;
}

/** Separate, revocable consent; saving a request alone does not enable matching. */
export async function setPlayMatchConsent(userId: number, id: string, on: boolean): Promise<boolean> {
  if (!validPlanToken(id) || (!isMarketplace() && on)) return false;
  return withTransaction(async () => {
    const db = getDb();
    const user = await db.prepare("SELECT id, email_confirmed_at IS NOT NULL AS verified FROM users WHERE id = ? FOR UPDATE").get(userId) as { verified: boolean } | undefined;
    if (!user) return false;
    const req = await db.prepare("SELECT * FROM play_intents WHERE id = ? AND user_id = ? FOR UPDATE").get(id, userId) as RequestRow & { match_opted_at: string | null; expires_at: string } | undefined;
    if (!req) return false;
    if (!on) {
      await db.prepare("DELETE FROM play_match_proposals WHERE a_intent = ? OR b_intent = ?").run(id, id);
      await db.prepare("UPDATE play_intents SET match_opted_at = NULL, match_checked_at = NULL, match_consumed_at = NULL WHERE id = ?").run(id);
      return true;
    }
    if (!user.verified || !matchableIntent(requestView(req)) || new Date(req.expires_at).getTime() <= Date.now() ||
        await phoneRefusal(userId) || await recentNoShows(userId, null) >= MAX_NO_SHOWS) return false;
    if (!await db.prepare("SELECT 1 FROM player_profiles WHERE user_id = ? AND adult = 1").get(userId)) return false;
    if (req.match_opted_at !== null) return true;
    await db.prepare("DELETE FROM play_intents WHERE user_id = ? AND expires_at <= now()").run(userId);
    if (await db.prepare("SELECT 1 FROM play_intents WHERE user_id = ? AND match_opted_at IS NOT NULL").get(userId)) return false;
    await db.prepare("UPDATE play_intents SET match_opted_at = now(), match_checked_at = NULL, match_consumed_at = NULL WHERE id = ?").run(id);
    return true;
  });
}

async function venueAllowed(a: RequestRow, b: RequestRow, venueId: number): Promise<boolean> {
  const [x, y, m, n] = await Promise.all([
    isBlocked(venueId, a.phone), isBlocked(venueId, b.phone),
    recentNoShows(a.user_id, venueId), recentNoShows(b.user_id, venueId),
  ]);
  return !x && !y && m < MAX_NO_SHOWS && n < MAX_NO_SHOWS;
}

/** Avoid proposing the same overlapping court time to multiple pairs. This is not a booking hold. */
async function alreadySuggested(courtId: number, date: string, startMin: number, minutes: number): Promise<boolean> {
  return !!await getDb().prepare(`SELECT 1 FROM play_match_proposals m JOIN play_intents i ON i.id = m.a_intent
    WHERE m.court_id = ? AND i.play_date = ? AND m.expires_at > now()
      AND m.start_min < ? AND m.start_min + i.minutes > ? LIMIT 1`).get(courtId, date, startMin + minutes, startMin);
}

/** Bounded first-fit proposal search. No money, booking, place hold, or identity is shared. */
export async function proposePlayMatches(): Promise<number> {
  if (!isMarketplace()) return 0;
  const db = getDb();
  await db.prepare("DELETE FROM play_match_proposals WHERE expires_at <= now()").run();
  const candidates = await db.prepare(ACTIVE_REQUEST + " AND " + NO_PROPOSAL + " ORDER BY i.match_checked_at NULLS FIRST, i.match_opted_at, i.id LIMIT " + MAX_CANDIDATES).all() as RequestRow[];
  let created = 0;
  const used = new Set<string>();
  // A bounded batch; each compatible pair searches at most one area/date and 30 court results.
  let searches = 0;
  let checked = 0;
  for (const a of candidates) {
    if (searches >= 8 || checked >= 24) break;
    if (used.has(a.id)) continue;
    await db.prepare("UPDATE play_intents SET match_checked_at = now() WHERE id = ? AND match_opted_at IS NOT NULL").run(a.id);
    const partners = await db.prepare(ACTIVE_REQUEST + " AND " + NO_PROPOSAL +
      " AND i.user_id <> ? AND i.sport = ? AND i.area = ? AND i.play_date = ? AND i.minutes = ? AND i.people = 1 AND i.max_share IS NOT NULL" +
      " AND i.from_hour <= ? AND i.to_hour >= ? ORDER BY i.match_opted_at, i.id LIMIT 12")
      .all(a.user_id, a.sport, a.area, a.play_date, a.minutes, a.to_hour, a.from_hour) as RequestRow[];
    for (const b of partners) {
      if (searches >= 8 || checked >= 24) break;
      if (used.has(b.id)) continue;
      checked++;
      const common = await compatible(a, b);
      if (!common) continue;
      searches++;
      if (await countSearchCourts({ sport: common.sport, area: common.area }) > SEARCH_COURT_LIMIT) continue;
      const options = await searchAvailability({ sport: common.sport, area: common.area, date: common.date,
        fromHour: common.fromHour, toHour: common.toHour, minutes: common.minutes, places: 2, sort: "cheapest", limit: 30 });
      let chosen: typeof options[number] | undefined;
      for (const option of options) {
        if (option.venue.access !== "public" || option.needs || option.games || option.laneOnArrival ||
            option.court.capacity !== 1 || option.court.perPlayer || option.court.unmanned || gameSpotsOn(option.court, common.sport, 2) < 1 || !courtFitsBudget(option.totalPrice, common) ||
            option.startMin > 1380 || isPastSlot(common.date, option.startHour, option.venue.timeZone) ||
            slotStartsAt(common.date, option.startHour, option.venue.timeZone).getTime() - Date.now() < 60 * 60_000) continue;
        if (!await alreadySuggested(option.court.id, common.date, option.startMin, common.minutes) &&
            await venueAllowed(a, b, option.venue.id)) { chosen = option; break; }
      }
      if (!chosen) continue;
      const slot = chosen;
      const made = await withTransaction(async () => {
        // Lock in deterministic order; SERIALIZABLE + recheck prevents cross-side duplicate allocation.
        const ids = [a.id, b.id].sort();
        const first = await readActive(ids[0], true);
        const second = await readActive(ids[1], true);
        if (!first || !second) return false;
        const left = first.id === a.id ? first : second;
        const right = first.id === a.id ? second : first;
        const current = await compatible(left, right);
        if (!current || !courtFitsBudget(slot.totalPrice, current) || !await venueAllowed(left, right, slot.venue.id) ||
            await alreadySuggested(slot.court.id, current.date, slot.startMin, current.minutes)) return false;
        if (await db.prepare("SELECT 1 FROM play_intents WHERE id IN (?, ?) AND match_consumed_at IS NOT NULL").get(...ids)) return false;
        if (await db.prepare("SELECT 1 FROM play_match_proposals WHERE a_intent IN (?, ?) OR b_intent IN (?, ?)").get(...ids, ...ids)) return false;
        const expiry = new Date(Math.min(Date.now() + 24 * 3600_000, slotStartsAt(current.date, slot.startHour, slot.venue.timeZone).getTime() - 30 * 60_000));
        if (expiry.getTime() <= Date.now()) return false;
        const id = newPlanToken();
        await db.prepare(`INSERT INTO play_match_proposals (id, a_intent, b_intent, venue_id, court_id, start_min, quoted_total, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, left.id, right.id, slot.venue.id, slot.court.id, slot.startMin, slot.totalPrice, expiry.toISOString());
        await db.prepare("UPDATE play_intents SET match_consumed_at = now() WHERE id IN (?, ?)").run(...ids);
        for (const [side, req] of [["a", left], ["b", right]] as const) await queueNotice(id, side, req, "proposal");
        return true;
      });
      if (made) { created++; used.add(a.id); used.add(b.id); break; }
    }
  }
  return created;
}

async function liveProposal(id: string, lock = false) {
  if (!validPlanToken(id) || !isMarketplace()) return null;
  const p = await getDb().prepare(`
    SELECT m.*, v.name AS venue_name, c.name AS court_name FROM play_match_proposals m
      JOIN venues v ON v.id = m.venue_id JOIN courts c ON c.id = m.court_id AND c.venue_id = v.id
    WHERE m.id = ? AND m.expires_at > now() AND ${LISTED_PUBLICLY} AND v.access = 'public'
    ` + (lock ? " FOR UPDATE OF m" : "")).get(id) as ProposalRow | undefined;
  if (!p) return null;
  const a = await readActive(p.a_intent);
  const b = await readActive(p.b_intent);
  if (!a || !b) return null;
  const common = await compatible(a, b);
  if (!common || isPastSlot(common.date, p.start_min / 60) || !await venueAllowed(a, b, p.venue_id)) return null;
  return { p, a, b, common };
}

type LiveProposal = NonNullable<Awaited<ReturnType<typeof liveProposal>>>;

async function suitableGame(live: LiveProposal, gameId: number, requireRoom: boolean) {
  const { p, a, b, common } = live;
  const exists = await getDb().prepare(`
    SELECT 1 FROM open_games g JOIN bookings k ON k.id = g.booking_id JOIN courts c ON c.id = k.court_id
      JOIN venues v ON v.id = c.venue_id
    WHERE g.id = ? AND g.host_id = ? AND k.user_id = ? AND k.status = 'confirmed' AND k.test IS NOT TRUE
      AND (k.payment_status = 'paid' OR k.deposit_paid > 0 OR (k.hold_until IS NULL AND (k.total_price = 0 OR EXISTS (
        SELECT 1 FROM booking_attempt_bookings l JOIN booking_attempts t ON t.key = l.attempt_key WHERE l.booking_id = k.id AND t.settled_at IS NOT NULL))))
      AND NOT EXISTS (SELECT 1 FROM booking_attempt_bookings l JOIN booking_attempts t ON t.key = l.attempt_key WHERE l.booking_id = k.id AND t.settled_at IS NULL)
      AND g.was_date IS NULL AND g.status = 'open' AND g.visibility = 'public'
      AND c.id = ? AND v.id = ? AND ${LISTED_PUBLICLY} AND v.access = 'public'
  `).get(gameId, a.user_id, a.user_id, p.court_id, p.venue_id);
  if (!exists) return null;
  const g = await gameById(gameId);
  if (!g || g.sport !== common.sport || g.date !== common.date || Math.round(g.startHour * 60) !== p.start_min ||
      Math.round((g.endHour - g.startHour) * 60) !== common.minutes || g.who !== "anyone" || g.level !== null ||
      (requireRoom && g.spots - g.joined - g.held < 1) || (g.courtPaid ? 0 : g.share) > Math.min(Number(b.max_share), Number(p.quoted_total) / 2) ||
      await blockedInGame(b.user_id, gameId)) return null;
  return g;
}

export interface PlayMatchView {
  id: string; sport: string; area: string; date: string; startMin: number; minutes: number;
  venue: string; court: string; quotedTotal: number; accepted: boolean; bothAccepted: boolean; organiser: boolean;
  bookHref: string | null; gameHref: string | null; eligibleGames: { id: number; name: string }[];
}

export async function myPlayMatches(userId: number): Promise<PlayMatchView[]> {
  const rows = await getDb().prepare(`SELECT m.id FROM play_match_proposals m
    JOIN play_intents a ON a.id = m.a_intent JOIN play_intents b ON b.id = m.b_intent
    WHERE (a.user_id = ? OR b.user_id = ?) AND m.expires_at > now() LIMIT 1`).all(userId, userId) as { id: string }[];
  const result: PlayMatchView[] = [];
  for (const row of rows) {
    const live = await liveProposal(row.id);
    if (!live) continue;
    const { p, a, b, common } = live;
    if (a.user_id !== userId && b.user_id !== userId) continue;
    const organiser = a.user_id === userId;
    const both = p.a_accepted && p.b_accepted;
    const linked = both && p.linked_game_id !== null ? await suitableGame(live, p.linked_game_id, false) : null;
    const eligibleGames: { id: number; name: string }[] = [];
    if (both && organiser && !linked) {
      const rows = await getDb().prepare(`SELECT g.id FROM open_games g JOIN bookings k ON k.id = g.booking_id
        WHERE g.host_id = ? AND k.court_id = ? AND k.date = ? AND k.start_min = ? AND g.status = 'open' LIMIT 5`)
        .all(a.user_id, p.court_id, common.date, p.start_min) as { id: number }[];
      for (const row of rows) {
        const game = await suitableGame(live, row.id, true);
        if (game) eligibleGames.push({ id: game.id, name: game.title || game.courtName });
      }
    }
    result.push({ id: p.id, sport: common.sport, area: common.area, date: common.date, startMin: p.start_min, minutes: common.minutes,
      venue: p.venue_name, court: p.court_name, quotedTotal: Number(p.quoted_total), accepted: organiser ? p.a_accepted : p.b_accepted,
      bothAccepted: both, organiser,
      bookHref: both && organiser && !linked ? withSource(`/venue/${p.venue_id}?` + new URLSearchParams({
        sport: common.sport, date: common.date, court: String(p.court_id), start: String(p.start_min),
        minutes: String(common.minutes), host: "1",
      }), "marketplace") : null,
      gameHref: linked ? `/games?game=${linked.id}` : null, eligibleGames });
  }
  return result;
}

/** Accept only for yourself; the proposed court is rechecked before the second acceptance. */
export async function acceptPlayMatch(userId: number, id: string): Promise<boolean> {
  return withTransaction(async () => {
    const live = await liveProposal(id, true);
    if (!live) return false;
    const { p, a, b, common } = live;
    if (userId !== a.user_id && userId !== b.user_id) return false;
    if (p.a_accepted && p.b_accepted) return true;
    const mine = userId === a.user_id ? "a_accepted" : "b_accepted";
    if (p[mine]) return true;
    const available = await searchAvailability({ sport: common.sport, date: common.date, venueIds: [p.venue_id],
      fromMin: p.start_min, toMin: p.start_min, minutes: common.minutes, places: 2, limit: 10 });
    const exact = available.find(c => c.court.id === p.court_id && c.startMin === p.start_min &&
      c.venue.access === "public" && !c.needs && !c.games && !c.laneOnArrival && c.court.capacity === 1 &&
      !c.court.perPlayer && !c.court.unmanned && gameSpotsOn(c.court, common.sport, 2) >= 1 && courtFitsBudget(c.totalPrice, common));
    if (!exact || Math.round(exact.totalPrice * 100) !== Math.round(Number(p.quoted_total) * 100)) return false;
    const otherAccepted = userId === a.user_id ? p.b_accepted : p.a_accepted;
    if (otherAccepted) {
      await getDb().prepare(`UPDATE play_match_proposals SET ${mine} = true, expires_at = ? WHERE id = ?`)
        .run(slotStartsAt(common.date, p.start_min / 60, exact.venue.timeZone).toISOString(), id);
      await queueNotice(id, userId === a.user_id ? "b" : "a", userId === a.user_id ? b : a, "accepted");
    } else {
      await getDb().prepare(`UPDATE play_match_proposals SET ${mine} = true WHERE id = ?`).run(id);
    }
    return true;
  });
}

/** Only the designated organiser may publish a matching ordinary public game. */
export async function linkPlayMatchGame(userId: number, id: string, gameId: number): Promise<boolean> {
  if (!Number.isSafeInteger(gameId) || gameId < 1) return false;
  return withTransaction(async () => {
    const live = await liveProposal(id, true);
    if (!live || live.a.user_id !== userId || !live.p.a_accepted || !live.p.b_accepted) return false;
    if (live.p.linked_game_id === gameId) return !!await suitableGame(live, gameId, false);
    if (!await suitableGame(live, gameId, true)) return false;
    await getDb().prepare("UPDATE play_match_proposals SET linked_game_id = ? WHERE id = ?").run(gameId, id);
    await queueNotice(id, "b", live.b, "game");
    return true;
  });
}

async function queueNotice(id: string, side: "a" | "b", req: RequestRow, stage: "proposal" | "accepted" | "game") {
  const locale = await accountLocale(req.user_id);
  await enqueue({ venueId: null, kind: "programme", channel: "email", recipient: req.email, locale,
    subject: stage === "proposal" ? "pmatch.mailSubject" : "pmatch.updateSubject", body: "pmatch.mailBody",
    vars: { link: linkIn(baseUrl() + "/make-it-happen#matches", locale) }, dedupeKey: PREFIX + id + ":" + side + ":" + stage });
}

export async function myMatchConsent(userId: number): Promise<{ id: string; consumed: boolean } | null> {
  const row = await getDb().prepare("SELECT id, match_consumed_at IS NOT NULL AS consumed FROM play_intents WHERE user_id = ? AND match_opted_at IS NOT NULL AND expires_at > now()").get(userId) as { id: string; consumed: boolean } | undefined;
  return row ?? null;
}

export async function playMatchNoticeStillAllowed(key: string, recipient: string): Promise<boolean> {
  const match = /^play-match:([a-f0-9]{36}):(a|b):(proposal|accepted|game)$/.exec(key);
  if (!match) return false;
  const live = await liveProposal(match[1]);
  if (!live) return false;
  const req = match[2] === "a" ? live.a : live.b;
  if (req.email.toLowerCase() !== recipient.toLowerCase()) return false;
  if (match[3] === "proposal") return !(match[2] === "a" ? live.p.a_accepted : live.p.b_accepted);
  if (!live.p.a_accepted || !live.p.b_accepted) return false;
  if (match[3] === "accepted") return live.p.linked_game_id === null;
  return live.p.linked_game_id !== null && !!await suitableGame(live, live.p.linked_game_id, false);
}
