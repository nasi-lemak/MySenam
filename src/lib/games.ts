import { locationCredit, storedIndependentLocation, type LocationCredit } from "./independent-location";
import crypto from "node:crypto";
import { getDb, withTransaction } from "./db";
import { proposedGameWithdrawalCutoff } from "./game-withdrawal-cutoff";
import { hostFinancialExposureOf, type HostFinancialExposure } from "./game-financial-exposure";
import { hostRecruitmentTargets, type RecruitmentTargets } from "./game-recruitment-targets";
import { hoursOf } from "./interval";
import { venueZoneOf } from "./zones";
import { isBlocked } from "./limits";
import { accessRefusal } from "./access";
import { listRule, OPEN_TO_CUSTOMERS } from "./listing";
import { distanceM } from "./geo";
import { baseUrl, drainOutbox, emailPlayer, sentences, type Written } from "./outbox";
import type { ErrorCode, T } from "./i18n";
import { addDays, formatHour, isPastSlot, slotStartsAt, todayISO } from "./time";
import type { Near } from "./store";
import { isWho, whoRefusal, type Who } from "./who";
import type { Refusal, Sport } from "./types";
import { COUNTER_METHODS } from "./types";
import { money, region, momentText, shortDate } from "./region";
import { paidGamePolicyRefusal } from "./game-payment-policy";
import { newGamePaymentWindow } from "./game-payment-window";
import { signOffHolds } from "./sign-offs";
import { NAMES_PARTICIPANTS } from "./participants";
import { blockedBetween, blockedInGame, related } from "./player-safety";
import { declaredAdult, type Intensity } from "./player-profiles";
import { contactDetail } from "./messages";
import { gameSpotsOn, OPEN_GAME_SPOTS } from "./court-activities";
import { cleanTitle, GAME_TITLE_MAX, LINK_MAX_HOURS, PAIR_HOLD_HOURS, gameFormatsFor, gameKitFor, isGameFormat, isGameKit, type GameDetails, type GameFormat, type GameKit } from "./game-details";
import {
  claimInvitation,
  EMAIL_INVITES_TODAY,
  FROM_EMAIL_INVITATION,
  forgetOldInvitations,
  invitationAddress,
  invitationInvalid,
  invitationMailKey,
  invitationNotFound,
  issueInvitation,
  newInvitationToken,
  openEmailInvitationCount,
  openEmailInvitations,
  ageToDeclare,
  ownAddressRefusal,
  tellInvitationWithdrawn,
  withdrawPlayerInvitation,
  type EmailInvitation,
  type InvitationRow,
  type PlayerAcceptResult,
  type GameInvitationPreview,
  type WithdrawResult,
} from "./player-invitations";

/**
 * Player matching: open games.
 *
 * A player who has booked a court can open it to others — "two more for
 * doubles, intermediate, RM8 each". Others find it by sport, day, level and
 * distance, and ask to join; the host says yes or no, or lets everybody in.
 * Whoever joins pays their share to the venue, online, towards the host's
 * booking, so the platform still never holds anybody's money and the host
 * is not left chasing three people for RM8.
 *
 * Nobody sees anybody's phone number: a first name and a level, and the
 * court, the time and the booking it is under. Somebody who joins and does
 * not come is marked so by the host; three in ninety days, and they cannot
 * join games until those age out.
 *
 * Everything here needs an account — a player is who they say they are only
 * as far as an account and its email make them, which is as far as anything
 * here can.
 *
 * Each person has one row per game, and its status is where they stand:
 *
 *   invited     asked in by the host or a player, until the invitation expires
 *   requested   asked to join; waiting for the host
 *   accepted    in the game
 *   declined    the host said no (or turned them down by blocking them)
 *   left        dropped out, or turned down an invitation or a freed place
 *   removed     taken out by the host, or an invitation withdrawn
 *   waitlisted  asked when the game was full; in line for a place
 *   offered     a freed place held for them until it expires
 *   expired     an invitation or a held place that ran out
 *
 * A place is taken by somebody accepted or offered one, and nobody else gets
 * it: every change that could take or free a place runs in one transaction
 * that locks the game's row first, so two people answering at once cannot
 * both have the last place. A freed place goes to whoever has waited longest:
 * held for them for OFFER_MINUTES where the host lets everybody in, or put to
 * the host as an ordinary request where the host decides. Joining never
 * books a court; the game is the host's booking, and only that.
 *
 * A private game is never listed: only its host's invitations and links
 * (game_links, which keep only a hash of their secret) lead to it.
 */

export const LEVELS = ["beginner", "intermediate", "advanced", "competitive"] as const;
export type Level = (typeof LEVELS)[number];
/** Players a game can look for, unless its activity or the court lets one booking take more (`mostSpots`). */
export const MAX_SPOTS = OPEN_GAME_SPOTS;
/** Joining stops after this many no-shows in NO_SHOW_DAYS that count where the game is (lib/no-show-marks.ts). */
export const MAX_NO_SHOWS = 3;
export const NO_SHOW_DAYS = 90;

/**
 * What makes a no-show mark count (ADR 0072): a mark that stands (in force, or kept by a reviewer), not one the player has answered
 * and is waiting for a review, nor one taken back; made within NO_SHOW_DAYS of its game. One parameter: the first day it counts from.
 * A mark from before statuses (`no_show_status` NULL) is read as in force and platform-wide, as it always was.
 */
export const NO_SHOW_COUNTS = (p: string, b: string) =>
  `${p}.no_show = 1 AND COALESCE(${p}.no_show_status, 'in_force') IN ('in_force', 'upheld') AND ${b}.date >= ?`;
/** ...and where it counts: a venue-scoped mark only at its own venue; the other scopes everywhere. One parameter: the venue. */
export const NO_SHOW_HERE = (p: string) => `(COALESCE(${p}.no_show_scope, 'legacy_platform') <> 'venue' OR ${p}.no_show_venue_id = ?)`;

export type GameStatus = "open" | "closed" | "cancelled";
export type PlayerStatus = "requested" | "accepted" | "declined" | "left" | "removed" | "invited" | "waitlisted" | "offered" | "expired";
export type Visibility = "public" | "private";
/** Where somebody stands who is still part of a game, or waiting to be. */
export const ACTIVE: PlayerStatus[] = ["invited", "requested", "accepted", "waitlisted", "offered"];
const ACTIVE_SQL = ACTIVE.map((s) => `'${s}'`).join(", ");
/** How long a freed place is held for the next in line. */
export const OFFER_MINUTES = 120;
/** How long an invitation stands. */
export const INVITE_HOURS = 48;
/** Invitations one person can send in a day, to games and groups together. */
export const INVITES_PER_DAY = 30;
/** Invitations waiting for an answer in one game, at most, per place in it. */
export const OPEN_INVITES_PER_SPOT = 3;
/** The longest a shareable link lasts, in lib/game-details.ts so the host's page offers the same. */
export { LINK_MAX_HOURS };
/** How long a friend's place is kept for them, joining a game with somebody (`joinWithFriend`), in lib/game-details.ts. */
export { PAIR_HOLD_HOURS };

export interface GamePlayer {
  id: number;
  userId: number;
  /** First name only. */
  name: string;
  level: Level | null;
  status: PlayerStatus;
  paid: boolean;
  noShow: boolean;
  /** For the host: where the mark stands (lib/no-show-marks.ts); null where there is none. */
  noShowStatus?: "in_force" | "disputed" | "upheld" | "reversed" | "withdrawn" | null;
  /** An invitation or a held place: when it runs out. */
  expiresAt: string | null;
  /** Payment deadline of an accepted place, where applicable. */
  paymentDeadline?: string | null;
  /** Invited, rather than asking. */
  invited: boolean;
  /** In the game, and not yet answered a change of its time (lib/game-moves.ts). */
  toConfirm: boolean;
  /** Asked to join with this player (their row's id), joining with a friend: the two are one request to the host. */
  pairOf?: number | null;
}

/** A change of a game's time: one waiting for its players, or the venue's, still to be confirmed by some. */
export interface GameMove {
  id: number;
  /** "proposal": the host's, waiting for the players; "venue": made by the venue, with its reason. */
  kind: "proposal" | "venue";
  status: "pending" | "applied" | "withdrawn" | "expired" | "failed";
  from: { date: string; startMin: number; endMin: number; courtName: string };
  to: { date: string; startMin: number; endMin: number; courtName: string };
  reason: string | null;
  /** A proposal's hold on the new time lasts until then. */
  expiresAt: string | null;
  /** Players in the game still to answer. */
  waitingFor: number;
}

export interface OpenGame {
  locationCredit?: LocationCredit | null;
  id: number;
  bookingId: number;
  bookingCode: string;
  hostId: number;
  hostName: string;
  hostLevel: Level | null;
  venueId: number;
  venueName: string;
  area: string;
  /** The venue's time zone, which the game's times are in. */
  timeZone: string;
  courtName: string;
  sport: Sport;
  date: string;
  startHour: number;
  endHour: number;
  level: Level | null;
  /** Anyone, women only, or men only (lib/who.ts). */
  who: Who;
  spots: number;
  /** Accepted so far. */
  joined: number;
  /** Places held for somebody, not yet taken up: a freed place offered, or a place kept for a player's friend. */
  held: number;
  /** In line for a place. */
  waiting: number;
  visibility: Visibility;
  /** A full game takes a waiting list. */
  waitlist: boolean;
  intensity: Intensity;
  /** Open only to players who say they are 18 or over. */
  adultsOnly: boolean;
  seriesId: number | null;
  share: number;
  autoAccept: boolean;
  note: string | null;
  /** The host's own name for it ("Friday night casual badminton"), or null (lib/game-details.ts). */
  title?: string | null;
  /** Singles, doubles, a friendly rotation, half court..., as the activity offers them; null: not said. */
  format?: GameFormat | null;
  /** What to bring, or what is there, as the activity offers them; empty: not said. */
  equipment?: GameKit[];
  status: GameStatus;
  distanceKm?: number;
  /** For whoever is asking: their place in it, if any; `toConfirm` while a change of time waits for their answer. */
  mine?: {
    playerId: number;
    status: PlayerStatus;
    paid: boolean;
    expiresAt: string | null;
    paymentDeadline?: string | null;
    toConfirm?: boolean;
    /**
     * The friend they asked to join with them (joinWithFriend), as far as they have answered: `kept`, invited and their
     * place kept (`expiresAt`); `asked`, invited, the host still to answer the pair; `in` or `confirmed` (said yes, the
     * host to answer); `ended`, turned down, withdrawn, run out or left. Never who the friend is.
     */
    friend?: { invitationId: number; state: "kept" | "asked" | "confirmed" | "in" | "ended"; expiresAt: string } | null;
  } | null;
  /** A change of time its players are being asked about (for the host and those in it). */
  move?: GameMove | null;
  /** For whoever is asking: it is their own game. */
  yours?: boolean;
  /** Only attached on the authenticated host’s own game view. */
  financialExposure?: HostFinancialExposure;
  /** Advisory targets, only attached to the host’s own view. */
  recruitmentTargets?: RecruitmentTargets;
  /** For its host: everybody who asked. */
  players?: GamePlayer[];
  /** For its host: invitations by email not yet accepted, shown as "invited (email)", never who. */
  emailInvites?: EmailInvitation[];
  /**
   * For its host, on a court priced per player: a game opened before B151 with more places stored than the booking's
   * players beyond the host (`places`, as stored; `booked`, the booking's players, the host included; `inGame`, the host
   * and those in it or holding a place). Shown so it can be put right; nobody is taken out and nothing is charged.
   */
  overCap?: { places: number; booked: number; inGame: number } | null;
  /** Whether the venue takes shares online. */
  payOnline: boolean;
  /** Optional disclosed payment window after acceptance; only applies when online shares are payable. */
  sharePaymentMinutes?: number | null;
  /** Current terms fingerprint, not an access token. */
  joinTermsVersion?: string;
  /**
   * The court is paid in full (by the host, at the counter, or by shares that covered it): a game with a share takes no
   * more of them through the app, and says so (B113). Nothing is asked of the players still to pay, and nobody is told
   * to pay the host.
   */
  courtPaid?: boolean;
  /**
   * For its host and those it invited: the community group its roll call goes to, and when it went (null: not yet).
   * Never on a listed game: a private group's name is for its members (lib/roll-call.ts).
   */
  rollCall?: { groupId: number; groupName: string; groupPublic: boolean; sentAt: string | null; nudgedAt?: string | null } | null;
}

interface GameRow {
  independent_location?: string | null;
  id: number;
  booking_id: number;
  booking_code: string;
  host_id: number;
  host_name: string;
  host_level: Level | null;
  venue_id: number;
  venue_name: string;
  area: string;
  lat: number | null;
  lng: number | null;
  time_zone: string | null;
  court_name: string;
  sport: Sport;
  date: string;
  start_min: number;
  end_min: number;
  level: Level | null;
  who: Who;
  spots: number;
  joined: number;
  held: number;
  waiting: number;
  visibility: Visibility;
  waitlist: number;
  intensity: Intensity;
  adults_only: number;
  series_id: number | null;
  share: number;
  auto_accept: number;
  note: string | null;
  title: string | null;
  format: string | null;
  equipment: string[] | null;
  status: GameStatus;
  pay_online: boolean;
  court_paid: boolean;
  share_payment_minutes: number | null;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/**
 * The places a game looks for now, in SQL over `g` (open_games), `b` (its booking) and `c` (the booking's court): as
 * stored, except on a court priced per player, where never more than the players the booking was priced for beyond the
 * host (B151, `gameSpotsOn`). A game opened before that rule with more keeps everybody already in it, and takes nobody
 * beyond the booking's players.
 */
const OPEN_SPOTS_SQL = "CASE WHEN c.per_player = 1 AND c.capacity <= 1 THEN LEAST(g.spots, GREATEST(b.players - 1, 0)) ELSE g.spots END";

/**
 * Friends' places kept in a game (`game`: an SQL expression for its id): an invitation by email that goes with a player
 * in the game, joining with a friend (`joinWithFriend`), not yet accepted, withdrawn, turned down or run out. It keeps
 * a place only while the player it goes with is in: where the host decides, from the host's yes.
 */
const pairHeld = (game: string) =>
  `(SELECT COUNT(*)::int FROM player_invitations i JOIN open_game_players q ON q.id = i.pair_player_id
     WHERE i.game_id = ${game} AND q.status = 'accepted' AND i.used_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at > datetime('now'))`;

/**
 * The places taken in a game now, in SQL over `g`, counted as `lockPlaces` counts them under the game's lock: those in,
 * places held for somebody that have not run out, and friends' places kept. Not a request, nor anybody waiting.
 */
const TAKEN_SQL = `((SELECT COUNT(*)::int FROM open_game_players p WHERE p.game_id = g.id
     AND (p.status = 'accepted' OR (p.status = 'offered' AND p.expires_at >= datetime('now')))) + ${pairHeld("g.id")})`;

/** What joining a game costs each player now, in SQL over `g` and `b`: its share, or nothing where the court is paid in full and the game takes no shares (B113). */
const JOIN_PRICE_SQL = "(CASE WHEN b.payment_status = 'paid' THEN 0 ELSE g.share END)";

/** Where GAME_SELECT's columns end and its tables begin: a search adds columns of its own here (`openGamesMatching`). */
const GAME_FROM_LINE = "\n    FROM open_games g\n";

const GAME_SELECT = `
  SELECT g.id, g.booking_id, b.code AS booking_code, g.host_id, u.name AS host_name, hl.level AS host_level,
         v.id AS venue_id, v.name AS venue_name, v.area, v.lat, v.lng, v.time_zone, v.independent_location, COALESCE(wc.name, c.name) AS court_name, b.sport,
         COALESCE(g.was_date, b.date) AS date, COALESCE(g.was_start_min, b.start_min) AS start_min,
         COALESCE(g.was_end_min, b.end_min) AS end_min, g.level, g.who, ${OPEN_SPOTS_SQL} AS spots,
         (SELECT COUNT(*)::int FROM open_game_players p WHERE p.game_id = g.id AND p.status = 'accepted') AS joined,
         (SELECT COUNT(*)::int FROM open_game_players p WHERE p.game_id = g.id AND p.status = 'offered') + ${pairHeld("g.id")} AS held,
         (SELECT COUNT(*)::int FROM open_game_players p WHERE p.game_id = g.id AND p.status = 'waitlisted') AS waiting,
         g.visibility, g.waitlist, g.intensity, g.adults_only, g.series_id,
         g.share::float AS share, g.auto_accept, g.note, g.title, g.format, g.equipment, g.status, g.share_payment_minutes,
         EXISTS (SELECT 1 FROM venue_payment_accounts a WHERE a.venue_id = v.id AND a.enabled = 1) AS pay_online,
         (b.payment_status = 'paid') AS court_paid
    FROM open_games g
    JOIN bookings b ON b.id = g.booking_id
    JOIN courts c ON c.id = b.court_id
    JOIN venues v ON v.id = c.venue_id
    JOIN users u ON u.id = g.host_id
    -- Where a called-off game was, if its booking has moved since (migration 0109).
    LEFT JOIN courts wc ON wc.id = g.was_court_id
    LEFT JOIN player_levels hl ON hl.user_id = g.host_id AND hl.sport = b.sport`;

function toGame(r: GameRow): OpenGame {
  const game: OpenGame = {
    id: r.id,
    bookingId: r.booking_id,
    bookingCode: r.booking_code,
    hostId: r.host_id,
    hostName: firstName(r.host_name),
    hostLevel: r.host_level,
    venueId: r.venue_id,
    venueName: r.venue_name,
    ...(r.independent_location ? { locationCredit: locationCredit(storedIndependentLocation(r.independent_location)) } : {}),
    area: r.area,
    timeZone: venueZoneOf(r),
    courtName: r.court_name,
    sport: r.sport,
    date: r.date,
    startHour: hoursOf(r.start_min),
    endHour: hoursOf(r.end_min),
    level: r.level,
    who: r.who,
    spots: r.spots,
    joined: r.joined,
    held: r.held,
    waiting: r.waiting,
    visibility: r.visibility,
    waitlist: r.waitlist === 1,
    intensity: r.intensity,
    adultsOnly: r.adults_only === 1,
    seriesId: r.series_id,
    share: Number(r.share),
    autoAccept: r.auto_accept === 1,
    note: r.note,
    title: r.title ?? null,
    // A format or kit no longer known is left out rather than shown as a key.
    format: isGameFormat(r.format) ? r.format : null,
    equipment: (r.equipment ?? []).filter(isGameKit),
    status: r.status,
    payOnline: Boolean(r.pay_online),
    courtPaid: Boolean(r.court_paid),
    sharePaymentMinutes: r.share_payment_minutes == null ? null : Number(r.share_payment_minutes),
  };
  game.joinTermsVersion = gameJoinTermsVersion(game);
  return game;
}

/** Version of what the player is about to join; changes to availability alone do not invalidate it. */
function gameJoinTermsVersion(g: OpenGame): string {
  const share = g.courtPaid ? 0 : g.share;
  return crypto.createHash("sha256").update(JSON.stringify(["game-join-v1", g.id, g.venueId, g.courtName, g.date, g.startHour, g.endHour, g.timeZone, share, g.courtPaid, share > 0 && g.payOnline, share > 0 && g.payOnline ? g.sharePaymentMinutes ?? null : null, g.autoAccept])).digest("hex");
}

const JOIN_TERMS_CHANGED = { error: "The game terms have changed or need review. Review them before joining.", code: "GAME_JOIN_TERMS_CHANGED", status: 409 } as const;
type JoinReview = { termsVersion?: unknown };
/**
 * Joining a game with a share to pay needs the terms the player saw (`joinTermsVersion`), whoever calls: every
 * way in, the roll call's "back in" among them. A free game needs none, but a version given is still checked.
 */
function joinTermsChanged(g: OpenGame, review: JoinReview): boolean {
  return (review.termsVersion !== undefined || (g.share > 0 && !g.courtPaid)) && review.termsVersion !== gameJoinTermsVersion(g);
}

/** The game open on a booking, where one is (not called off): its players pay their shares there, not by a split. */
export async function openGameOn(bookingId: number): Promise<number | null> {
  const row = (await getDb().prepare("SELECT id FROM open_games WHERE booking_id = ? AND status <> 'cancelled' ORDER BY id DESC LIMIT 1").get(bookingId)) as
    | { id: number }
    | undefined;
  return row ? Number(row.id) : null;
}

export async function gameById(id: number): Promise<OpenGame | null> {
  const row = (await getDb().prepare(`${GAME_SELECT} WHERE g.id = ?`).get(id)) as GameRow | undefined;
  return row ? toGame(row) : null;
}

/** Several games in one query, in the order of `ids`. */
export async function gamesByIds(ids: number[]): Promise<OpenGame[]> {
  if (ids.length === 0) return [];
  const rows = (await getDb().prepare(`${GAME_SELECT} WHERE g.id IN (${ids.map(() => "?").join(",")})`).all(...ids)) as GameRow[];
  const byId = new Map(rows.map((r) => [r.id, toGame(r)]));
  return ids.map((id) => byId.get(id)).filter((g): g is OpenGame => g !== undefined);
}

// ------------------------------------------------------------ levels

export async function playerLevels(userId: number): Promise<Partial<Record<Sport, Level>>> {
  const rows = (await getDb()
    .prepare("SELECT sport, level FROM player_levels WHERE user_id = ?")
    .all(userId)) as { sport: Sport; level: Level }[];
  return Object.fromEntries(rows.map((r) => [r.sport, r.level]));
}

export async function setPlayerLevel(userId: number, sport: Sport, level: Level | null): Promise<void> {
  if (level === null) {
    await getDb().prepare("DELETE FROM player_levels WHERE user_id = ? AND sport = ?").run(userId, sport);
    return;
  }
  await getDb()
    .prepare(
      `INSERT INTO player_levels (user_id, sport, level) VALUES (?, ?, ?)
       ON CONFLICT (user_id, sport) DO UPDATE SET level = excluded.level, updated_at = datetime('now')`
    )
    .run(userId, sport, level);
}

// ------------------------------------------------------------ hosting

export type GameResult = { ok: true; game: OpenGame } | { ok: false; error: string; status?: number; code?: string; vars?: Record<string, string | number> };

/**
 * A note that carries a phone number or an email address is refused, as a message is (lib/messages.ts `contactDetail`): on
 * opening a game and on changing its note, and on a booking looking for an opponent (lib/opponents.ts), in the same words.
 * Notes written before this rule are left as they are (the team's decision of 23 November 2026).
 */
export const NOTE_CONTACT = "Leave phone numbers and email addresses out of the note: once you play together, you can talk in the app.";
const noteRefusal = (note: string | null | undefined): GameResult | null =>
  note && contactDetail(note) ? { ok: false, error: NOTE_CONTACT, code: "NOTE_CONTACT", status: 400 } : null;

export const GAME_TITLE_CONTACT = "Leave phone numbers and email addresses out of the title: once you play together, you can talk in the app.";
const KIT_REFUSAL = "Choose what to bring from the list offered for this game.";

/**
 * A game's title, format and kit as the host gives them, checked for its activity (lib/game-details.ts): the title one
 * line of at most GAME_TITLE_MAX characters, refused if it carries a phone number or an email address, by the rule a
 * note has (`contactDetail`); the format one the activity offers; each thing to bring one it offers, said once and kept
 * in the activity's order. Each is optional: nothing given is nothing kept.
 */
export function readGameDetails(
  sport: Sport,
  input: { title?: unknown; format?: unknown; equipment?: unknown }
): { ok: true; details: GameDetails } | Extract<GameResult, { ok: false }> {
  if (input.title !== undefined && input.title !== null && typeof input.title !== "string")
    return { ok: false, error: `Keep the title to ${GAME_TITLE_MAX} characters.`, code: "GAME_TITLE", status: 400, vars: { most: GAME_TITLE_MAX } };
  const title = cleanTitle(input.title);
  if (title && title.length > GAME_TITLE_MAX)
    return { ok: false, error: `Keep the title to ${GAME_TITLE_MAX} characters.`, code: "GAME_TITLE", status: 400, vars: { most: GAME_TITLE_MAX } };
  if (title && contactDetail(title)) return { ok: false, error: GAME_TITLE_CONTACT, code: "GAME_TITLE_CONTACT", status: 400 };
  const format = input.format === undefined || input.format === null || input.format === "" ? null : input.format;
  if (format !== null && (!isGameFormat(format) || !gameFormatsFor(sport).includes(format)))
    return { ok: false, error: "Choose one of the formats offered for this game.", code: "GAME_FORMAT", status: 400 };
  const raw = input.equipment === undefined || input.equipment === null ? [] : input.equipment;
  if (!Array.isArray(raw)) return { ok: false, error: KIT_REFUSAL, code: "GAME_KIT", status: 400 };
  const offered = gameKitFor(sport);
  const equipment: GameKit[] = [];
  for (const k of raw) {
    if (!isGameKit(k) || !offered.includes(k)) return { ok: false, error: KIT_REFUSAL, code: "GAME_KIT", status: 400 };
    if (!equipment.includes(k)) equipment.push(k);
  }
  equipment.sort((a, b) => offered.indexOf(a) - offered.indexOf(b));
  return { ok: true, details: { title, format: format as GameFormat | null, equipment } };
}

/**
 * On a resource with places, each player in a game takes one of the places the booking holds (B114,
 * lib/court-activities.ts `gameSpotsOn`): a booking holding only the host's own has none for anybody else.
 */
export const GAME_ONE_PLACE = "Each player in a game here takes one of your booking's places, and it holds only your own: book more places to host a game.";
/**
 * On a court priced per player, a game has at most the players the booking was priced for, the host included (B151,
 * decided by the owner on 11 December 2026): a booking for the host alone has nobody else to look for. Nothing is
 * charged again for those who join.
 */
export const GAME_ONE_PLAYER = "Your booking is for you alone, and a game here has only the players your booking is for: book for more players to host a game.";

/** How a booking's court counts a game's players: by its places, by the players it was priced for, or neither. */
type SpotsBasis = { capacity: number; per_player: number; players: number };

/** Nobody beyond the host to look for: said in the terms of the resource with places or the court priced per player. */
function oneOnlyRefusal(b: SpotsBasis): Extract<GameResult, { ok: false }> {
  return b.capacity <= 1 && b.per_player === 1
    ? { ok: false, error: GAME_ONE_PLAYER, code: "GAME_ONE_PLAYER", status: 409 }
    : { ok: false, error: GAME_ONE_PLACE, code: "GAME_ONE_PLACE", status: 409 };
}

/** Too many players asked for: on a resource with places, or a court priced per player, said in its terms. */
function spotsRefusal(most: number, b: SpotsBasis): Extract<GameResult, { ok: false }> {
  const booked = Number(b.players);
  if (b.capacity > 1)
    return {
      ok: false,
      error: `Your booking holds ${booked} places: a game here looks for 1 to ${most} players, one for each place beyond your own.`,
      code: "GAME_PLACES_HELD",
      vars: { places: booked, most },
    };
  if (b.per_player === 1)
    return {
      ok: false,
      error: `Your booking is for ${booked} players, you included: a game here looks for 1 to ${most} players, no more than your booking is for.`,
      code: "GAME_PLAYERS_BOOKED",
      vars: { players: booked, most },
    };
  return { ok: false, error: `Look for 1 to ${most} players.` };
}

/**
 * A booking already paid in full takes no shares through the app (B113, decided by the owner on 11 December 2026): there
 * is no supported way to settle a share once the court is paid, and nothing moves between players (ADR 0016). A game on
 * it is free to join; a share above nothing is refused, on opening the game and on changing it.
 */
export const GAME_COURT_PAID = "The court is paid already, so the app takes no shares for this game: open it with the share at 0.";

/** A share that splits the court evenly among everybody playing, to the 50 sen. */
export function suggestedShare(totalPrice: number, spots: number): number {
  return Math.ceil((totalPrice / (spots + 1)) * 2) / 2;
}

/** A booking as opening a game on it is decided: whose it is, its state, and what else it is already used for. */
type HostableRow = {
  id: number; code: string; user_id: number | null; date: string; start_min: number; status: string; class_id: number | null;
  total_price: number; open: boolean; time_zone: string | null; lat: number | null; lng: number | null;
  hold_until: string | null; payment_status: string;
  /** The places the booking holds (on a resource with places; one elsewhere). */
  players: number;
  capacity: number; per_player: number; max_players: number | null; participant_id: number | null; sport: Sport;
  /** Already a game (even one called off), looking for an opposing team, or split with friends. */
  has_game: boolean; listed: boolean; split: boolean;
};

const HOSTABLE_SELECT = `
  SELECT b.id, b.code, b.user_id, b.date, b.start_min, b.status, b.class_id, b.total_price::float AS total_price,
         b.hold_until, b.payment_status, b.players, v.time_zone, v.lat, v.lng, (${OPEN_TO_CUSTOMERS}) AS open,
         CASE WHEN ${NAMES_PARTICIPANTS("b")} THEN 1 END AS participant_id,
         c.capacity, c.per_player, c.max_players, b.sport,
         EXISTS (SELECT 1 FROM open_games og WHERE og.booking_id = b.id) AS has_game,
         EXISTS (SELECT 1 FROM opponent_listings ol WHERE ol.booking_id = b.id AND ol.status IN ('open', 'matched')) AS listed,
         EXISTS (SELECT 1 FROM booking_splits bs WHERE bs.booking_id = b.id AND bs.closed_at IS NULL) AS split
    FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id`;

/** Why this booking, as it stands, cannot be opened to players by `hostId`, whatever the game would be; null when it can. */
function bookingRefusal(booking: HostableRow | undefined, hostId: number): Extract<GameResult, { ok: false }> | null {
  if (!booking || booking.user_id !== hostId) return { ok: false, error: "That is not one of your bookings.", status: 404 };
  // Booked for somebody other than the host (a child, a participant): never opened to strangers (ADR 0016, 0022, 0023).
  if (booking.participant_id !== null && booking.participant_id !== undefined)
    return { ok: false, error: "A booking for somebody you manage is not opened to other players.", code: "GUARD_NO_OPEN_GAME", status: 403 };
  if (booking.status !== "confirmed") return { ok: false, error: "That booking is cancelled." };
  if (booking.class_id !== null) return { ok: false, error: "A class place cannot be shared." };
  if (isPastSlot(booking.date, hoursOf(booking.start_min), venueZoneOf(booking))) return { ok: false, error: "That booking has already started." };
  if (!booking.open) return { ok: false, error: "That venue is not taking bookings at the moment." };
  // Held only until paid: players' shares could arrive after it was let go.
  if (booking.hold_until && booking.payment_status === "unpaid")
    return { ok: false, error: "Pay for the court first: this venue holds it only until it is paid." };
  // On a resource with places each player takes one of the booking's own (B114), and on a court priced per player is one
  // of the players it was priced for (B151): one for the host alone has nobody else to look for.
  if (gameSpotsOn({ capacity: booking.capacity, perPlayer: booking.per_player === 1, maxPlayers: booking.max_players }, booking.sport, Number(booking.players)) < 1)
    return oneOnlyRefusal(booking);
  return null;
}

/**
 * Why this booking is already used another way: a game of its own, a team looking for an opponent, or friends paying
 * their share through a split (lib/splits.ts), which in turn refuses a booking with a game (B112).
 */
function bookingInUse(booking: HostableRow): Extract<GameResult, { ok: false }> | null {
  if (booking.has_game) return { ok: false, error: "That booking is already open to other players." };
  // A booking looking for an opposing team is a match between two teams, not a game to fill (lib/opponents.ts).
  if (booking.listed)
    return { ok: false, error: "That booking is looking for an opposing team, so it cannot also be an open game.", code: "OPP_IS_LISTED", status: 409 };
  // Friends pay their part through the split's own link; a game's players would pay shares of the same court again.
  if (booking.split)
    return { ok: false, error: "That booking is split with friends already, so it cannot also be an open game.", code: "GAME_BOOKING_SPLIT", status: 409 };
  return null;
}

/**
 * The codes of the person's bookings still to come that a game could be opened on now, by the same rules `openGame`
 * applies to the booking itself (what the game would be is checked when it is opened): for "Open this booking to
 * players" wherever their bookings are listed. One query, bounded by their own bookings from yesterday on.
 */
export async function hostableBookings(userId: number): Promise<string[]> {
  const rows = (await getDb()
    .prepare(`${HOSTABLE_SELECT} WHERE b.user_id = ? AND b.status = 'confirmed' AND b.class_id IS NULL AND b.date >= ? ORDER BY b.date, b.start_min`)
    .all(userId, addDays(todayISO(), -1))) as HostableRow[];
  return rows.filter((b) => !bookingRefusal(b, userId) && !bookingInUse(b)).map((b) => b.code);
}

/**
 * The person's bookings still to come that a game cannot be opened on, each with why, in the words opening one would
 * refuse it with (`error`, and `code` where the refusal has one): so "Host a game" with no booking to use says why each
 * cannot take a game, rather than nothing. Bookings already begun are left out. The same one query as `hostableBookings`.
 */
export async function notHostable(userId: number): Promise<{ code: string; error: string; errorCode?: string }[]> {
  const rows = (await getDb()
    .prepare(`${HOSTABLE_SELECT} WHERE b.user_id = ? AND b.status = 'confirmed' AND b.class_id IS NULL AND b.date >= ? ORDER BY b.date, b.start_min LIMIT 20`)
    .all(userId, addDays(todayISO(), -1))) as HostableRow[];
  const out: { code: string; error: string; errorCode?: string }[] = [];
  for (const b of rows) {
    if (isPastSlot(b.date, hoursOf(b.start_min), venueZoneOf(b))) continue;
    const no = bookingRefusal(b, userId) ?? bookingInUse(b);
    if (no) out.push({ code: b.code, error: no.error, ...(no.code ? { errorCode: no.code } : {}) });
  }
  return out;
}

export async function openGame(
  hostId: number,
  input: {
    bookingCode: string;
    spots: number;
    level: Level | null;
    share: number;
    autoAccept: boolean;
    note?: string;
    who?: Who;
    visibility?: Visibility;
    waitlist?: boolean;
    intensity?: Intensity;
    adultsOnly?: boolean;
    seriesId?: number | null;
    /** A community group of the host's whose members are each invited and answer in or out (lib/roll-call.ts). */
    rollCallGroupId?: number | null;
    /** The host's own name for it, its format and what to bring (lib/game-details.ts); each optional. */
    title?: string | null;
    format?: string | null;
    equipment?: string[];
  }
): Promise<GameResult> {
  const db = getDb();
  const found = (await db.prepare(`${HOSTABLE_SELECT} WHERE UPPER(b.code) = UPPER(?)`).get(input.bookingCode.trim())) as HostableRow | undefined;
  const refused = bookingRefusal(found, hostId);
  if (refused) return refused;
  const booking = found!;
  // Ten, or more where the activity's game takes more (futsal, football) or the venue lets one booking here take more;
  // on a resource with places, the places the booking holds beyond the host's own (B114); on a court priced per player,
  // the players the booking was priced for beyond the host (B151).
  const countsBooked = booking.capacity > 1 || booking.per_player === 1;
  const most = gameSpotsOn({ capacity: booking.capacity, perPlayer: booking.per_player === 1, maxPlayers: booking.max_players }, booking.sport, Number(booking.players));
  if (!Number.isInteger(input.spots) || input.spots < 1 || input.spots > most) return spotsRefusal(most, booking);
  if (input.level !== null && !LEVELS.includes(input.level)) return { ok: false, error: "Unknown level." };
  {
    const badNote = noteRefusal(input.note);
    if (badNote) return badNote;
  }
  const said = readGameDetails(booking.sport, { title: input.title, format: input.format, equipment: input.equipment });
  if (!said.ok) return said;
  const details = said.details;
  if (!Number.isFinite(input.share) || input.share < 0 || input.share > booking.total_price)
    return { ok: false, error: `Each share must be between ${money(0)} and the court's ${money(booking.total_price)}.` };
  if (booking.payment_status === "paid" && input.share > 0) return { ok: false, error: GAME_COURT_PAID, code: "GAME_COURT_PAID", status: 409 };
  const inUse = bookingInUse(booking);
  if (inUse) return inUse;
  const who = input.who ?? "anyone";
  if (!isWho(who)) return { ok: false, error: "Anyone, women only or men only." };
  // The host plays too: a women-only game is opened by a woman, so nobody can
  // use the label to draw people in.
  const notFor = await whoRefusal(hostId, who);
  if (notFor) return { ok: false, error: notFor.error, code: notFor.code, status: 403 };
  const visibility = input.visibility ?? "public";
  if (visibility !== "public" && visibility !== "private") return { ok: false, error: "Public or private." };
  const intensity = input.intensity ?? "any";
  if (!["casual", "competitive", "any"].includes(intensity)) return { ok: false, error: "Casual, competitive or either." };
  const rollCall = await import("./roll-call");
  const groupId = input.rollCallGroupId ?? null;
  if (groupId !== null && !(await rollCall.groupForRollCall(hostId, groupId))) return { ok: false, error: rollCall.NOT_YOUR_GROUP, status: 404 };

  // Under the booking's row lock, as taking a person off it is (lib/place-withdrawals.ts, which refuses a booking with a
  // game): the places it holds and whether it is paid are read again, so neither changes between the checks and the game.
  const made = await withTransaction(async (): Promise<{ id: number } | Extract<GameResult, { ok: false }>> => {
    const now = (await db.prepare("SELECT players, payment_status FROM bookings WHERE id = ? FOR UPDATE").get(booking.id)) as
      | { players: number; payment_status: string }
      | undefined;
    if (!now) return { ok: false, error: "That is not one of your bookings.", status: 404 };
    if (countsBooked) {
      const held = gameSpotsOn({ capacity: booking.capacity, perPlayer: booking.per_player === 1, maxPlayers: booking.max_players }, booking.sport, Number(now.players));
      if (held < 1) return oneOnlyRefusal({ ...booking, players: Number(now.players) });
      if (input.spots > held) return spotsRefusal(held, { ...booking, players: Number(now.players) });
    }
    if (now.payment_status === "paid" && input.share > 0) return { ok: false, error: GAME_COURT_PAID, code: "GAME_COURT_PAID", status: 409 };
    const venuePolicy = await paidGamePolicyRefusal(booking.id, input.share);
    if (venuePolicy) return { ok: false, ...venuePolicy };
    if (await db.prepare("SELECT 1 FROM open_games WHERE booking_id = ?").get(booking.id)) return { ok: false, error: "That booking is already open to other players." };
    const paymentWindow = await newGamePaymentWindow(booking.id, Math.round(input.share * 100) / 100, groupId !== null);
    const proposedCutoff = await proposedGameWithdrawalCutoff(booking.id, Math.round(input.share * 100) / 100, groupId !== null);
    const info = await db
      .prepare(
        `INSERT INTO open_games (booking_id, host_id, level, who, spots, share, auto_accept, note, visibility, waitlist, intensity, adults_only, series_id,
                                 roll_call_group_id, title, format, equipment, share_payment_minutes, proposed_withdrawal_cutoff_minutes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::text[], ?, ?)`
      )
      .run(
        booking.id,
        hostId,
        input.level,
        who,
        input.spots,
        Math.round(input.share * 100) / 100,
        input.autoAccept ? 1 : 0,
        input.note?.trim().slice(0, 300) || null,
        visibility,
        input.waitlist ? 1 : 0,
        intensity,
        input.adultsOnly ? 1 : 0,
        input.seriesId ?? null,
        groupId,
        details.title,
        details.format,
        details.equipment,
        paymentWindow,
        proposedCutoff
      );
    return { id: info.lastInsertRowid as number };
  });
  if (!("id" in made)) return made;
  const id = made.id;
  // A one-off game's roll call goes now; a weekly game's dates each get theirs once they are near (lib/roll-call.ts).
  if (groupId !== null && !input.seriesId) await rollCall.sendRollCall(id);
  return { ok: true, game: (await gameById(id))! };
}

/** The host's view of a game: everybody who asked, and how they stand. */
export async function gamePlayers(gameId: number): Promise<GamePlayer[]> {
  return (await playersOf([gameId])).get(gameId) ?? [];
}

/** The host's view of several games, by game, in one query. */
async function playersOf(gameIds: number[]): Promise<Map<number, GamePlayer[]>> {
  const out = new Map<number, GamePlayer[]>();
  if (gameIds.length === 0) return out;
  const rows = (await getDb()
    .prepare(
      `SELECT p.id, p.game_id, p.user_id, u.name, pl.level, p.status, p.paid_at, p.no_show, p.no_show_status, p.expires_at, p.invited_by, p.move_id, p.pair_of, p.share_payment_deadline
         FROM open_game_players p
         JOIN users u ON u.id = p.user_id
         JOIN open_games g ON g.id = p.game_id
         JOIN bookings b ON b.id = g.booking_id
         JOIN courts c ON c.id = b.court_id
         LEFT JOIN player_levels pl ON pl.user_id = p.user_id AND pl.sport = b.sport
        WHERE p.game_id IN (${gameIds.map(() => "?").join(",")}) ORDER BY p.id`
    )
    .all(...gameIds)) as {
    id: number; game_id: number; user_id: number; name: string; level: Level | null; status: PlayerStatus; paid_at: string | null; no_show: number;
    no_show_status: GamePlayer["noShowStatus"]; share_payment_deadline: string | Date | null; expires_at: string | null; invited_by: number | null; move_id: number | null; pair_of: number | null;
  }[];
  for (const r of rows) {
    const list = out.get(Number(r.game_id)) ?? [];
    list.push({
      id: r.id,
      userId: r.user_id,
      name: firstName(r.name),
      level: r.level,
      status: r.status,
      paid: r.paid_at !== null,
      noShow: r.no_show === 1,
      noShowStatus: r.no_show_status,
      expiresAt: r.expires_at,
      paymentDeadline: r.status === "accepted" && r.paid_at === null && r.share_payment_deadline != null ? new Date(r.share_payment_deadline).toISOString() : null,
      invited: r.invited_by !== null,
      toConfirm: r.status === "accepted" && r.move_id !== null,
      pairOf: r.pair_of === null ? null : Number(r.pair_of),
    });
    out.set(Number(r.game_id), list);
  }
  return out;
}

export type PlayerAction = "accept" | "decline" | "remove" | "no_show";

/** Joining and accepting wait while the players are asked about a new time, so nobody is moved without being asked. */
const MOVING = "The host is moving this game to another time. Try again once its players have answered.";

/** The change of time a game's players are being asked about, if any. */
export async function pendingMove(gameId: number): Promise<number | null> {
  const row = (await getDb().prepare("SELECT id FROM game_moves WHERE game_id = ? AND status = 'pending'").get(gameId)) as { id: number } | undefined;
  return row?.id ?? null;
}

/**
 * A game's row, locked until the transaction ends, with its places counted (`taken`: those in, places held that have not
 * run out, and friends' places kept). `spots` is what it looks for now
 * (`OPEN_SPOTS_SQL`): on a court priced per player never more than its booking's players beyond the host (B151), so
 * every way a place is taken (joining, an invitation, the host accepting, a place passed on) stops there.
 */
async function lockPlaces(gameId: number): Promise<{ spots: number; taken: number; requested: number; status: GameStatus; autoAccept: boolean; waitlist: boolean } | undefined> {
  const db = getDb();
  const g = (await db
    .prepare(
      `SELECT (SELECT ${OPEN_SPOTS_SQL} FROM bookings b JOIN courts c ON c.id = b.court_id WHERE b.id = g.booking_id) AS spots, g.status, g.auto_accept, g.waitlist
         FROM open_games g WHERE g.id = ? FOR UPDATE`
    )
    .get(gameId)) as
    | { spots: number; status: GameStatus; auto_accept: number; waitlist: number }
    | undefined;
  if (!g) return undefined;
  // A held place that has run out no longer counts, before anybody has tidied it up.
  const c = (await db
    .prepare(
      `SELECT COUNT(*) FILTER (WHERE status = 'accepted' OR (status = 'offered' AND expires_at >= datetime('now')))::int AS taken,
              COUNT(*) FILTER (WHERE status = 'requested')::int AS requested, ${pairHeld("?")} AS kept
         FROM open_game_players WHERE game_id = ?`
    )
    .get(gameId, gameId)) as { taken: number; requested: number; kept: number };
  // A friend's place kept by an invitation that goes with a player in the game counts as taken (joinWithFriend).
  return { spots: Number(g.spots), taken: c.taken + Number(c.kept), requested: c.requested, status: g.status, autoAccept: g.auto_accept === 1, waitlist: g.waitlist === 1 };
}

/** `minutes` from now, or the game's start if that is sooner, as stored. */
function untilAtMost(game: OpenGame, minutes: number): string {
  const start = slotStartsAt(game.date, game.startHour, game.timeZone).getTime();
  return new Date(Math.min(Date.now() + minutes * 60_000, start)).toISOString().slice(0, 19).replace("T", " ");
}

/** Assign a deadline only when a new place is accepted and the game's opt-in policy applies.
 * Called under the game lock. No public writer enables the policy yet.
 */
async function setShareDeadline(gameId: number, userId: number): Promise<void> {
  const db = getDb();
  const policy = (await db.prepare("SELECT share_payment_minutes FROM open_games WHERE id = ?").get(gameId)) as { share_payment_minutes: number | null } | undefined;
  const game = policy?.share_payment_minutes ? await gameById(gameId) : null;
  const deadline = game && game.payOnline && !game.courtPaid && game.share > 0
    ? new Date(Math.min(Date.now() + Number(policy!.share_payment_minutes) * 60_000, slotStartsAt(game.date, game.startHour, game.timeZone).getTime())).toISOString()
    : null;
  const place = (await db.prepare("UPDATE open_game_players SET share_payment_deadline = ? WHERE game_id = ? AND user_id = ? AND status = 'accepted' RETURNING id").get(deadline, gameId, userId)) as { id: number } | undefined;
  if (place && game && deadline) {
    const booking = await db.prepare("SELECT 1 FROM bookings WHERE id = ? AND demo = 0 AND status = 'confirmed'").get(game.bookingId);
    if (booking) await sendShareDeadlineNotice(game, place.id, userId, deadline, "due");
  }
}

/**
 * Freed places to whoever has waited longest. Called inside the transaction
 * that freed them. Where the host lets everybody in, the place is held for
 * them until OFFER_MINUTES pass (or the game starts); where the host decides,
 * they become an ordinary request, as many as there are places not already
 * asked for. Somebody blocked by, or blocking, a player now in the game is
 * passed over and keeps their place in line.
 */
async function fillPlaces(game: OpenGame): Promise<void> {
  const places = await lockPlaces(game.id);
  if (!places || places.status !== "open" || isPastSlot(game.date, game.startHour, game.timeZone)) return;
  // Passed on once the players have answered (lib/game-moves.ts, endMove).
  if ((await pendingMove(game.id)) !== null) return;
  let room = places.spots - places.taken - (places.autoAccept ? 0 : places.requested);
  if (room <= 0) return;
  const db = getDb();
  const line = (await db
    .prepare("SELECT id, user_id FROM open_game_players WHERE game_id = ? AND status = 'waitlisted' ORDER BY created_at, id LIMIT 50")
    .all(game.id)) as { id: number; user_id: number }[];
  for (const p of line) {
    if (room <= 0) break;
    if (await blockedInGame(p.user_id, game.id)) continue;
    room--;
    if (places.autoAccept) {
      const until = untilAtMost(game, OFFER_MINUTES);
      await db.prepare("UPDATE open_game_players SET status = 'offered', expires_at = ?, decided_at = datetime('now') WHERE id = ?").run(until, p.id);
      await tellPlayer(p.user_id, game, "offered", { dedupeKey: `game-offer:${p.id}:${until}` });
    } else {
      await db.prepare("UPDATE open_game_players SET status = 'requested', decided_at = NULL WHERE id = ?").run(p.id);
      await tellHost(game, "asked", { player: p.user_id });
    }
  }
}

/** The host deciding about one player: in, not this time, out, or did not come. */
export async function decide(hostId: number, playerId: number, action: PlayerAction, opts: { reason?: unknown } = {}): Promise<GameResult> {
  const db = getDb();
  const row = (await db
    .prepare("SELECT p.status, g.id AS game_id, g.host_id FROM open_game_players p JOIN open_games g ON g.id = p.game_id WHERE p.id = ?")
    .get(playerId)) as { status: PlayerStatus; game_id: number; host_id: number } | undefined;
  if (!row || row.host_id !== hostId) return { ok: false, error: "Not found.", status: 404 };
  const game = (await gameById(row.game_id))!;

  if (action === "no_show") {
    if (row.status !== "accepted") return { ok: false, error: "Only somebody who was in the game can miss it." };
    if (!isPastSlot(game.date, game.startHour, game.timeZone)) return { ok: false, error: "Only once the game has started." };
    // A mark has a reason, a venue and a notice to the player, and can be answered and reviewed (lib/no-show-marks.ts, ADR 0072).
    const marked = await (await import("./no-show-marks")).markNoShow(hostId, playerId, opts.reason);
    if (!marked.ok) return marked;
    return { ok: true, game: (await gameById(game.id))! };
  }
  if (game.status !== "open") return { ok: false, error: "That game is closed." };
  if (isPastSlot(game.date, game.startHour, game.timeZone)) return { ok: false, error: "That game has started." };

  const refused = await withTransaction(async (): Promise<string | null> => {
    const places = (await lockPlaces(game.id))!;
    const p = (await db.prepare("SELECT status, user_id FROM open_game_players WHERE id = ?").get(playerId)) as { status: PlayerStatus; user_id: number };
    const set = (status: PlayerStatus) =>
      db.prepare("UPDATE open_game_players SET status = ?, decided_at = datetime('now'), expires_at = NULL WHERE id = ?").run(status, playerId);
    if (action === "accept") {
      if (p.status !== "requested" && p.status !== "waitlisted") return "They are not waiting for an answer.";
      // Two asking together (joinWithFriend) are one request: both in, the friend's place kept if they have not yet said
      // yes, or neither.
      const pair = await pairOf(playerId);
      const need = pair.rows.length + (pair.invitationOut && pair.rows.some((r) => r.id === pair.lead) ? 1 : 0);
      if (places.taken + Math.max(need, 1) > places.spots) return need > 1 ? PAIR_NO_ROOM_HOST : "The game is full.";
      if ((await pendingMove(game.id)) !== null) return MOVING;
      for (const r of pair.rows.length > 0 ? pair.rows : [{ id: playerId, user_id: p.user_id }]) {
        await db.prepare("UPDATE open_game_players SET status = 'accepted', decided_at = datetime('now'), expires_at = NULL WHERE id = ?").run(r.id);
        await setShareDeadline(game.id, r.user_id);
        await tellPlayer(r.user_id, game, "accepted");
      }
    } else if (action === "decline") {
      if (p.status !== "requested" && p.status !== "waitlisted") return "They are not waiting for an answer.";
      const pair = await pairOf(playerId);
      for (const r of pair.rows.length > 0 ? pair.rows : [{ id: playerId, user_id: p.user_id }]) {
        await db.prepare("UPDATE open_game_players SET status = 'declined', decided_at = datetime('now'), expires_at = NULL WHERE id = ?").run(r.id);
        await tellPlayer(r.user_id, game, "declined");
      }
      await endPairInvitation(pair.lead, game);
      await fillPlaces(game);
    } else {
      if (!ACTIVE.includes(p.status)) return "They are not in the game.";
      await set("removed");
      await answeredByLeaving(playerId);
      // A friend's place kept with theirs goes too; a friend already in stays, as their own player.
      await endPairInvitation(playerId, game);
      // A withdrawn invitation goes quietly; anybody who asked or was in hears.
      if (p.status === "accepted") await shareOwedBack(playerId);
      if (p.status !== "invited") await tellPlayer(p.user_id, game, "removed");
      await fillPlaces(game);
    }
    return null;
  });
  if (refused) return { ok: false, error: refused };
  if (action === "remove") await (await import("./game-moves")).settleMove(game.id);
  return { ok: true, game: (await gameById(game.id))! };
}

/** Places waiting while a change of time was asked about, passed on now that it has ended. */
export async function resumeGame(gameId: number): Promise<void> {
  const game = await gameById(gameId);
  if (!game || game.status !== "open") return;
  await withTransaction(() => fillPlaces(game));
}

/** No more requests. Whoever is in stays in. */
export async function closeGame(hostId: number, gameId: number): Promise<GameResult> {
  const done = await getDb()
    .prepare("UPDATE open_games SET status = 'closed' WHERE id = ? AND host_id = ? AND status = 'open'")
    .run(gameId, hostId);
  if (done.changes === 0) return { ok: false, error: "That game is not open.", status: 404 };
  return { ok: true, game: (await gameById(gameId))! };
}

/**
 * The host taking players again on a game they stopped (closeGame, or closeIfReady): until it starts, never once it is
 * called off. Under the game's row lock, as every change that takes or frees a place, so it cannot cross a call-off or
 * a place being taken; a place that freed while it was stopped goes to whoever waits, as a freed place would. A game
 * already taking players is left as it is. Its links and invitations are as they were: stopping withdrew none.
 */
export async function reopenGame(hostId: number, gameId: number): Promise<GameResult> {
  const game = await gameById(gameId);
  if (!game || game.hostId !== hostId) return { ok: false, error: "Not found.", status: 404 };
  const refused = await withTransaction(async (): Promise<string | null> => {
    const places = await lockPlaces(gameId);
    if (!places || places.status === "cancelled") return "That game is already called off.";
    if (isPastSlot(game.date, game.startHour, game.timeZone)) return "That game has started.";
    if (places.status === "open") return null;
    await getDb().prepare("UPDATE open_games SET status = 'open' WHERE id = ? AND host_id = ? AND status = 'closed'").run(gameId, hostId);
    await fillPlaces({ ...game, status: "open" });
    return null;
  });
  if (refused) return { ok: false, error: refused };
  return { ok: true, game: (await gameById(gameId))! };
}

/**
 * The host calling the game off while keeping the court: everybody in it, or
 * waiting, hears; shares paid are owed back by the venue, and the booking owes
 * them again, as when a player leaves.
 */
export async function cancelGame(hostId: number, gameId: number): Promise<GameResult> {
  const game = await gameById(gameId);
  if (!game || game.hostId !== hostId) return { ok: false, error: "Not found.", status: 404 };
  if (game.status === "cancelled") return { ok: false, error: "That game is already called off." };
  if (isPastSlot(game.date, game.startHour, game.timeZone)) return { ok: false, error: "That game has started." };
  await withTransaction(async () => {
    const db = getDb();
    await db.prepare("SELECT id FROM open_games WHERE id = ? FOR UPDATE").get(gameId);
    await db.prepare("UPDATE open_games SET status = 'cancelled' WHERE id = ?").run(gameId);
    await (await import("./game-moves")).endMove(gameId, "withdrawn", "The game was called off.", { quiet: true });
    const players = (await db
      .prepare(`SELECT id, user_id, status FROM open_game_players WHERE game_id = ? AND status IN (${ACTIVE_SQL})`)
      .all(gameId)) as { id: number; user_id: number; status: PlayerStatus }[];
    for (const p of players) {
      if (p.status === "accepted") await shareOwedBack(p.id);
      if (p.status !== "invited") await tellPlayer(p.user_id, game, "calledOff");
    }
    await db.prepare("UPDATE game_links SET revoked_at = datetime('now') WHERE game_id = ? AND revoked_at IS NULL").run(gameId);
  });
  return { ok: true, game: (await gameById(gameId))! };
}

/** What a host may change in a game once it is open (editGame). Anything left out stays as it is. */
export type GameChanges = {
  spots?: number;
  share?: number;
  level?: Level | null;
  note?: string | null;
  /** The game's title, format and what to bring (lib/game-details.ts): null or empty clears each. */
  title?: string | null;
  format?: string | null;
  equipment?: string[];
};

export type EditResult =
  | { ok: true; game: OpenGame; later: { changed: number; skipped: { date: string; reason: string }[] } }
  | { ok: false; error: string; status?: number; code?: string; vars?: Record<string, string | number> };

/**
 * The host changing an open game's places, share, level or note, until it starts; for a weekly game's date, with
 * `later`, every later date of it still to come as well, each checked on its own (and those refused skipped and said).
 *
 * Under the game's row lock, as anything that takes or frees a place: fewer places than are taken (in, or held for
 * somebody) is refused, and more pass the new places to whoever waits, as a freed one would be. A share is never
 * changed once anybody has paid theirs, or has a payment of it under way: refused, so every player in a game pays the
 * same share and nobody's payment is left at a price the game no longer has (what a share already paid comes to is the
 * venue's to settle, never this). Those in the game, asking, waiting or holding a place hear of a new share by email;
 * places, level and note change nothing they agreed to pay, and are shown on the game.
 */
export async function editGame(hostId: number, gameId: number, changes: GameChanges, opts: { later?: boolean } = {}): Promise<EditResult> {
  const game = await gameById(gameId);
  if (!game || game.hostId !== hostId) return { ok: false, error: "Not found.", status: 404 };
  const one = await editOne(game, changes);
  if (!one.ok) return one;
  const later = { changed: 0, skipped: [] as { date: string; reason: string }[] };
  if (opts.later && game.seriesId !== null) {
    const rows = (await getDb()
      .prepare(
        `SELECT g.id FROM open_games g JOIN bookings b ON b.id = g.booking_id
          WHERE g.series_id = ? AND g.id <> ? AND g.status IN ('open', 'closed') AND (b.date > ? OR (b.date = ? AND b.start_min > ?))
          ORDER BY b.date, b.start_min`
      )
      .all(game.seriesId, game.id, game.date, game.date, Math.round(game.startHour * 60))) as { id: number }[];
    for (const r of rows) {
      const next = await gameById(r.id);
      if (!next) continue;
      const done = await editOne(next, changes);
      if (done.ok) later.changed++;
      else later.skipped.push({ date: next.date, reason: done.error });
    }
  }
  return { ok: true, game: one.game, later };
}

async function editOne(game: OpenGame, changes: GameChanges): Promise<GameResult> {
  const db = getDb();
  if (game.status === "cancelled") return { ok: false, error: "That game is already called off." };
  if (isPastSlot(game.date, game.startHour, game.timeZone)) return { ok: false, error: "That game has started." };
  const court = (await db
    .prepare(
      `SELECT c.capacity, c.per_player, c.max_players, b.total_price::float AS total_price, b.sport, b.players, b.payment_status FROM open_games g
         JOIN bookings b ON b.id = g.booking_id JOIN courts c ON c.id = b.court_id WHERE g.id = ?`
    )
    .get(game.id)) as {
    capacity: number; per_player: number; max_players: number | null; total_price: number; sport: Sport; players: number; payment_status: string;
  };
  // The places as the game looks for them now (`game.spots`, B151) are left as they are when not changed, so a game opened
  // before B151 with more than its booking's players can still have its share, level or note changed.
  const sizeChanged = changes.spots !== undefined && changes.spots !== game.spots;
  const spots = sizeChanged ? changes.spots! : game.spots;
  // On a resource with places, never more than the booking holds beyond the host's own (B114); on a court priced per
  // player, never more than the players it was priced for beyond the host (B151). Taking a person off a booking with a
  // game is refused (lib/place-withdrawals.ts), so what it holds stays as it is while the game is open.
  const most = gameSpotsOn({ capacity: court.capacity, perPlayer: court.per_player === 1, maxPlayers: court.max_players }, court.sport, Number(court.players));
  if (sizeChanged && (!Number.isInteger(spots) || spots < 1 || spots > most)) return spotsRefusal(most, court);
  const level = changes.level === undefined ? game.level : changes.level;
  if (level !== null && !LEVELS.includes(level)) return { ok: false, error: "Unknown level." };
  const share = changes.share === undefined ? game.share : Math.round(changes.share * 100) / 100;
  if (!Number.isFinite(share) || share < 0 || share > court.total_price)
    return { ok: false, error: `Each share must be between ${money(0)} and the court's ${money(court.total_price)}.` };
  const note = changes.note === undefined ? game.note : changes.note?.trim().slice(0, 300) || null;
  // A note changed is checked; one left as it was is not, whatever it holds.
  if (changes.note !== undefined && note !== game.note) {
    const badNote = noteRefusal(note);
    if (badNote) return badNote;
  }
  // The title, format and kit: each one changed is checked for the activity; one left as it was is kept as it is (as a note
  // is), so a list that has changed since never stops the host changing something else.
  const said = readGameDetails(game.sport, { title: changes.title ?? null, format: changes.format ?? null, equipment: changes.equipment ?? [] });
  if (!said.ok) return said;
  const details = {
    title: changes.title === undefined ? game.title ?? null : said.details.title,
    format: changes.format === undefined ? game.format ?? null : said.details.format,
    equipment: changes.equipment === undefined ? game.equipment ?? [] : said.details.equipment,
  };
  const shareChanged = share !== game.share;
  // A court paid in full takes no shares through the app (B113): its share may be changed only to nothing.
  if (shareChanged && share > 0 && court.payment_status === "paid") return { ok: false, error: GAME_COURT_PAID, code: "GAME_COURT_PAID", status: 409 };

  const refused = await withTransaction(async (): Promise<Omit<Extract<GameResult, { ok: false }>, "ok"> | null> => {
    const places = await lockPlaces(game.id);
    if (!places || places.status === "cancelled") return { error: "That game is already called off." };
    if (sizeChanged && spots < places.taken)
      return {
        error: `${places.taken === 1 ? "1 player is" : `${places.taken} players are`} in or ${places.taken === 1 ? "holds" : "hold"} a place already: no fewer places than that.`,
        code: "GAME_EDIT_FEWER",
        vars: { n: places.taken },
      };
    if (shareChanged) {
      const current = (await db.prepare("SELECT share::float AS share FROM open_games WHERE id = ?").get(game.id)) as { share: number };
      if (current.share <= 0 && share > 0) {
        const booking = (await db.prepare("SELECT payment_status FROM bookings WHERE id = ? FOR UPDATE").get(game.bookingId)) as { payment_status: string } | undefined;
        if (!booking || booking.payment_status === "paid") return { error: GAME_COURT_PAID, code: "GAME_COURT_PAID", status: 409 };
        const venuePolicy = await paidGamePolicyRefusal(game.bookingId, share);
        if (venuePolicy) return venuePolicy;
      }
      const paying = (await db
        .prepare(
          `SELECT COUNT(*)::int AS n FROM open_game_players p
            WHERE p.game_id = ? AND (p.paid_at IS NOT NULL OR EXISTS (
              SELECT 1 FROM online_payments op WHERE op.game_player_id = p.id AND op.purpose = 'share'
                 AND (op.status = 'paid' AND op.refund_due < op.amount OR op.status = 'pending' AND op.created_at > datetime('now', '-1 day'))))`
        )
        .get(game.id)) as { n: number };
      if (paying.n > 0)
        return { error: "Somebody has paid their share, or is paying it: the share stays as it is.", code: "GAME_EDIT_PAID" };
    }
    await db
      .prepare("UPDATE open_games SET spots = COALESCE(?, spots), share = ?, level = ?, note = ?, title = ?, format = ?, equipment = ?::text[] WHERE id = ?")
      .run(sizeChanged ? spots : null, share, level, note, details.title, details.format, details.equipment, game.id);
    const now = (await gameById(game.id))!;
    if (shareChanged) {
      const told = (await db
        .prepare("SELECT id, user_id FROM open_game_players WHERE game_id = ? AND status IN ('accepted', 'requested', 'waitlisted', 'offered') ORDER BY id")
        .all(game.id)) as { id: number; user_id: number }[];
      for (const p of told) await tellPlayer(p.user_id, now, "shareChanged", { wasShare: game.share, dedupeKey: `game-share:${p.id}:${share}` });
    }
    // More places: passed to whoever waits, as a freed place would be.
    if (sizeChanged && spots > game.spots && places.status === "open") await fillPlaces(now);
    return null;
  });
  if (refused) return { ok: false, ...refused };
  return { ok: true, game: (await gameById(game.id))! };
}

// ------------------------------------------------------------ joining

/**
 * The no-show marks that count against somebody lately. `venueId`: those that count at that venue (its own venue-scoped ones, and
 * every platform-wide one); null: only the platform-wide ones, which count everywhere (ADR 0072).
 */
export async function recentNoShows(userId: number, venueId: number | null): Promise<number> {
  const row = (await getDb()
    .prepare(
      `SELECT COUNT(*)::int AS n FROM open_game_players p
         JOIN open_games g ON g.id = p.game_id JOIN bookings b ON b.id = g.booking_id
        WHERE p.user_id = ? AND ${NO_SHOW_COUNTS("p", "b")} AND ${venueId === null ? "COALESCE(p.no_show_scope, 'legacy_platform') <> 'venue'" : NO_SHOW_HERE("p")}`
    )
    .get(userId, addDays(todayISO(), -NO_SHOW_DAYS), ...(venueId === null ? [] : [venueId]))) as { n: number };
  return row.n;
}

/** Refused in these words whatever the reason, so a block or a private game cannot be found out by trying. */
const NOT_TAKING = "That game is not taking players.";

/**
 * Why this person cannot play in this game at all, whatever the host says,
 * or null: the game's rule on who, adults only, missed games, the venue's
 * blocked numbers, access and sign-offs, and blocks.
 */
async function eligibility(user: { id: number; phone: string }, game: OpenGame): Promise<{ error: string; code?: string; status?: number } | null> {
  const notFor = await whoRefusal(user.id, game.who);
  if (notFor) return { error: notFor.error, code: notFor.code, status: 403 };
  if (game.adultsOnly && (await declaredAdult(user.id)) !== true)
    return { error: "This game is for players who say they are 18 or over.", code: "ADULTS_ONLY", status: 403 };
  if ((await recentNoShows(user.id, game.venueId)) >= MAX_NO_SHOWS)
    return { error: `You missed ${MAX_NO_SHOWS} games you joined in the last ${NO_SHOW_DAYS} days, so you cannot join games for now.`, code: "NO_SHOW_LIMIT" };
  if (await isBlocked(game.venueId, user.phone)) return { error: "This venue is not taking bookings from your number." };
  const notHere = await accessRefusal(game.venueId, user.id);
  if (notHere) return { error: notHere.error, code: notHere.code, status: 403 };
  const unsigned = await signOffRefusal(game.id, user);
  if (unsigned) return { error: unsigned, code: "SIGN_OFF_NEEDED", status: 403 };
  if (await blockedInGame(user.id, game.id)) return { error: NOT_TAKING, status: 409 };
  return null;
}

/** A discovery suggestion is not a reservation; repeat the ordinary join checks at the actual join. */
export async function maySuggestOpenGame(user: { id: number; phone: string }, game: OpenGame): Promise<boolean> {
  if (game.status !== "open" || game.visibility !== "public" || game.hostId === user.id || game.mine ||
      game.joined + game.held >= game.spots || isPastSlot(game.date, game.startHour, game.timeZone)) return false;
  if (await pendingMove(game.id)) return false;
  return (await eligibility(user, game)) === null;
}

/**
 * Join, ask to join, or join the waiting list — or take up an invitation or
 * a place held for you. A private game needs an invitation, a held place, or
 * one of its host's links. An invitation from the host is the host's yes; one
 * from another player still leaves a host who decides to decide.
 */
export async function askToJoin(user: { id: number; phone: string }, gameId: number, opts: { link?: string } & JoinReview = {}): Promise<GameResult> {
  const game = await gameById(gameId);
  if (!game) return { ok: false, error: "That game is not there any more.", status: 404 };
  if (game.hostId === user.id) return { ok: false, error: "It is your own game." };
  if (game.status !== "open") return { ok: false, error: NOT_TAKING };
  if (isPastSlot(game.date, game.startHour, game.timeZone)) return { ok: false, error: "That game has started." };
  const place = await myPlace(user.id, gameId);
  if (game.visibility === "private" && !(place && ACTIVE.includes(place.status)) && !(opts.link && (await linkLeadsTo(opts.link, gameId))))
    return { ok: false, error: "That game is not there any more.", status: 404 };
  const refused = await eligibility(user, game);
  if (refused) return { ok: false, ...refused };

  const db = getDb();
  const outcome = await withTransaction(async (): Promise<{ error: string; code?: string; status?: number } | { status: PlayerStatus; fromOffer: boolean }> => {
    const places = await lockPlaces(gameId);
    if (!places || places.status !== "open") return { error: NOT_TAKING };
    if ((await pendingMove(gameId)) !== null) return { error: MOVING };
    const current = await gameById(gameId);
    if (!current) return { error: NOT_TAKING };
    if (joinTermsChanged(current, opts)) return JOIN_TERMS_CHANGED;
    const existing = (await db
      .prepare(
        `SELECT id, status, invited_by, (expires_at IS NOT NULL AND expires_at < datetime('now')) AS lapsed
           FROM open_game_players WHERE game_id = ? AND user_id = ?`
      )
      .get(gameId, user.id)) as { id: number; status: PlayerStatus; invited_by: number | null; lapsed: boolean } | undefined;
    if (existing) {
      if (existing.status === "accepted") return { error: "You are in this game already." };
      if (existing.status === "requested") return { error: "You have asked already." };
      if (existing.status === "waitlisted") return { error: "You are on the waiting list already." };
      if (existing.status === "declined" || existing.status === "removed") return { error: "The host has said no." };
      if ((existing.status === "invited" || existing.status === "offered") && existing.lapsed) {
        await db.prepare("UPDATE open_game_players SET status = 'expired' WHERE id = ?").run(existing.id);
        if (existing.status === "offered") await fillPlaces(game);
        return { error: existing.status === "offered" ? "The place held for you has gone to the next in line." : "That invitation has expired." };
      }
    }
    let status: PlayerStatus;
    const fromOffer = existing?.status === "offered";
    if (fromOffer) status = "accepted";
    else if (places.taken >= places.spots) {
      if (!places.waitlist) return { error: "That game is full." };
      status = "waitlisted";
    } else {
      const hostSaidYes = existing?.status === "invited" && existing.invited_by === game.hostId;
      status = places.autoAccept || hostSaidYes ? "accepted" : "requested";
    }
    if (existing)
      await db
        .prepare(
          `UPDATE open_game_players SET status = ?, decided_at = NULL, expires_at = NULL,
                  created_at = CASE WHEN ? = 1 THEN created_at ELSE datetime('now') END WHERE id = ?`
        )
        .run(status, fromOffer ? 1 : 0, existing.id);
    else await db.prepare("INSERT INTO open_game_players (game_id, user_id, status) VALUES (?, ?, ?)").run(gameId, user.id, status);
    if (status === "accepted") {
      await setShareDeadline(gameId, user.id);
      await tellHost(game, "joined");
    } else if (status === "requested") await tellHost(game, "asked", { player: user.id });
    return { status, fromOffer };
  });
  if ("error" in outcome) return { ok: false, error: outcome.error, code: outcome.code, status: outcome.status };
  return { ok: true, game: (await gameById(gameId))! };
}

/** Joining with a friend needs two places free at once: refused in these words where there are not. */
export const PAIR_NO_ROOM = "There are not two places left in this game: join by yourself, or choose another game.";
/** A private game's players are each its host's invitation: nobody brings a friend into one. */
/** The host saying yes to a pair with fewer than two places free. */
export const PAIR_NO_ROOM_HOST = "There are not places for both of them: they asked to join together.";
export const PAIR_PRIVATE = "In a private game the host invites each player: join by yourself, and ask the host to invite your friend.";

/**
 * Join a game with one friend (docs/features/matchmaking.md#joining-with-a-friend): two places, one request. The
 * requester joins (or asks, where the host decides) as anybody does, and their friend is invited by email through the
 * one invitation path (`issueInvitation`): the address is never looked up, and the friend accepts on their own, as
 * whoever they are, by the rules on who may be invited and who may play (`acceptGameInvitation`), and pays their own
 * share, if any, once in. Nothing of the friend's money is committed by the requester.
 *
 * Both places are counted under the game's row lock, and the pair is refused, nothing changed, unless two are free: on a
 * game the host lets everybody in, the requester is in at once and the friend's place is kept for them (`pairHeld`) for
 * PAIR_HOLD_HOURS or until the game starts; where the host decides, nothing is kept until the host says yes to the
 * pair, which takes both places or neither (`decide`). A pair is never put on the waiting list, and never brought into a
 * private game. The friend's invitation counts against the requester's invitations of the day and the game's
 * invitations waiting for an answer, as any invitation does.
 */
export async function joinWithFriend(user: { id: number; phone: string }, gameId: number, email: unknown, review: JoinReview = {}): Promise<GameResult> {
  const game = await gameById(gameId);
  if (!game) return { ok: false, error: "That game is not there any more.", status: 404 };
  if (game.hostId === user.id) return { ok: false, error: "It is your own game." };
  if (game.status !== "open") return { ok: false, error: NOT_TAKING };
  if (isPastSlot(game.date, game.startHour, game.timeZone)) return { ok: false, error: "That game has started." };
  if (game.visibility === "private") {
    // Said only to somebody the game is already open to: to anybody else it is not there.
    const place = await myPlace(user.id, gameId);
    if (!(place && ACTIVE.includes(place.status))) return { ok: false, error: "That game is not there any more.", status: 404 };
    return { ok: false, error: PAIR_PRIVATE, code: "GAME_PAIR_PRIVATE", status: 409 };
  }
  const refused = await eligibility(user, game);
  if (refused) return { ok: false, ...refused };
  const address = await invitationAddress(user.id, email);
  if (!address.ok) return { ok: false, error: address.error, code: address.code, status: 400 };
  if ((await invitesToday(user.id)) >= INVITES_PER_DAY) return { ok: false, error: "You have sent a lot of invitations today. Please try again tomorrow.", status: 429 };

  const db = getDb();
  const until = untilAtMost(game, PAIR_HOLD_HOURS * 60);
  const token = newInvitationToken();
  const me = (await db.prepare("SELECT name FROM users WHERE id = ?").get(user.id)) as { name: string };
  const outcome = await withTransaction(async (): Promise<{ error: string; code?: string } | { status: PlayerStatus }> => {
    const places = await lockPlaces(gameId);
    if (!places || places.status !== "open") return { error: NOT_TAKING };
    if ((await pendingMove(gameId)) !== null) return { error: MOVING };
    const current = await gameById(gameId);
    if (!current) return { error: NOT_TAKING };
    if (joinTermsChanged(current, review)) return JOIN_TERMS_CHANGED;
    const existing = (await db
      .prepare(
        `SELECT id, status, (expires_at IS NOT NULL AND expires_at < datetime('now')) AS lapsed FROM open_game_players WHERE game_id = ? AND user_id = ?`
      )
      .get(gameId, user.id)) as { id: number; status: PlayerStatus; lapsed: boolean } | undefined;
    if (existing?.status === "accepted") return { error: "You are in this game already." };
    if (existing?.status === "requested") return { error: "You have asked already." };
    if (existing?.status === "waitlisted") return { error: "You are on the waiting list already." };
    if (existing?.status === "declined" || existing?.status === "removed") return { error: "The host has said no." };
    // An invitation or a place held is answered by itself, by its own rules.
    if ((existing?.status === "invited" || existing?.status === "offered") && !existing.lapsed)
      return { error: "You have an invitation or a place held in this game: answer it first, by yourself." };
    if (places.spots - places.taken < 2) return { error: PAIR_NO_ROOM, code: "GAME_PAIR_NO_ROOM" };
    if ((await invitationsOut(gameId)) >= game.spots * OPEN_INVITES_PER_SPOT) return { error: "Wait for some of the invitations already sent to be answered." };
    const status: PlayerStatus = places.autoAccept ? "accepted" : "requested";
    let rowId: number;
    if (existing) {
      await db
        .prepare("UPDATE open_game_players SET status = ?, decided_at = NULL, expires_at = NULL, pair_of = NULL, created_at = datetime('now') WHERE id = ?")
        .run(status, existing.id);
      rowId = existing.id;
    } else rowId = (await db.prepare("INSERT INTO open_game_players (game_id, user_id, status) VALUES (?, ?, ?)").run(gameId, user.id, status)).lastInsertRowid!;
    await issueInvitation({
      target: { gameId },
      invitedBy: user.id,
      email: address.email,
      token,
      expiresAt: until,
      subject: "games.pair.mail.s",
      body: places.autoAccept ? "games.pair.mail.kept" : "games.pair.mail.asked",
      vars: {
        by: firstName(me.name),
        host: game.hostName,
        court: game.courtName,
        venue: game.venueName,
        when: when(game),
        hours: PAIR_HOLD_HOURS,
        link: `${baseUrl()}/player-invitation?token=${token}&friend=1`,
      },
      pairPlayerId: rowId,
    });
    if (status === "accepted") await setShareDeadline(gameId, user.id);
    await tellHost(game, status === "accepted" ? "joined" : "asked", { player: user.id });
    return { status };
  });
  if ("error" in outcome) return { ok: false, error: outcome.error, ...(outcome.code ? { code: outcome.code, status: 409 } : {}) };
  void drainOutbox().catch(() => null);
  return { ok: true, game: (await gameById(gameId))! };
}

/**
 * The friend's invitation still out that goes with this player's row, withdrawn in the caller's transaction under the
 * game's lock (the player it went with withdrew, left, was declined or removed): its place is no longer kept, and the
 * address it went to is told it was withdrawn, as any withdrawn invitation is (`tellInvitationWithdrawn`). True if one was.
 */
async function endPairInvitation(leadRowId: number, game: OpenGame): Promise<boolean> {
  const ended = (await getDb()
    .prepare(
      `UPDATE player_invitations SET cancelled_at = datetime('now'), revoked_at = datetime('now'), revoked_by = invited_by
        WHERE pair_player_id = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now') RETURNING id`
    )
    .all(leadRowId)) as { id: number }[];
  for (const r of ended)
    await tellInvitationWithdrawn(invitationMailKey("player", Number(r.id)), {
      subject: "rv7.mail.game.s",
      body: "rv7.mail.game.b",
      vars: { court: game.courtName, venue: game.venueName, when: when(game) },
    });
  return ended.length > 0;
}

/**
 * A pair the host decides on as one request: the requester's row (`lead`) and, once they have said yes, their friend's
 * rows still waiting for the host, with whether the friend's invitation is still out (it then needs a place too).
 */
async function pairOf(rowId: number): Promise<{ lead: number; rows: { id: number; status: PlayerStatus; user_id: number }[]; invitationOut: boolean }> {
  const db = getDb();
  const self = (await db.prepare("SELECT pair_of FROM open_game_players WHERE id = ?").get(rowId)) as { pair_of: number | null } | undefined;
  const lead = self?.pair_of ?? rowId;
  const rows = (await db
    .prepare("SELECT id, status, user_id FROM open_game_players WHERE (id = ? OR pair_of = ?) AND status IN ('requested', 'waitlisted') ORDER BY id")
    .all(lead, lead)) as { id: number; status: PlayerStatus; user_id: number }[];
  const out = (await db
    .prepare("SELECT 1 FROM player_invitations WHERE pair_player_id = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now') LIMIT 1")
    .get(lead)) as unknown;
  return { lead, rows, invitationOut: Boolean(out) };
}

/**
 * Turn down an emailed invitation to a game, signed in with the address it went to: it can no longer be accepted, and a
 * friend's place kept by it is passed on, under the game's row lock, and the player who asked them is told.
 */
export async function declineGameInvitation(invitation: InvitationRow): Promise<{ ok: true } | ReturnType<typeof invitationInvalid>> {
  const gameId = invitation.gameId!;
  const game = await gameById(gameId);
  if (!game) return invitationInvalid();
  const db = getDb();
  const done = await withTransaction(async (): Promise<boolean> => {
    await lockPlaces(gameId);
    const changed = await db
      .prepare("UPDATE player_invitations SET cancelled_at = datetime('now') WHERE id = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now')")
      .run(invitation.id);
    if (changed.changes !== 1) return false;
    if (invitation.pairPlayerId) {
      const lead = (await db.prepare("SELECT status FROM open_game_players WHERE id = ?").get(invitation.pairPlayerId)) as { status: PlayerStatus } | undefined;
      if (lead && ACTIVE.includes(lead.status)) {
        const at = (tr: T) => ({ venue: game.venueName, when: when(game, tr.locale) });
        await emailUser(
          invitation.invitedBy,
          game.venueId,
          (tr) => tr("mail.game.pairDeclined.s", at(tr)),
          (tr) => tr("mail.game.pairDeclined.b", at(tr)),
          `game-pair-declined:${invitation.id}`,
          `/games?game=${gameId}`
        );
      }
      if (game.status === "open" && !isPastSlot(game.date, game.startHour, game.timeZone)) await fillPlaces(game);
    }
    return true;
  });
  return done ? { ok: true } : invitationInvalid();
}

/**
 * An activity that asks for a staff sign-off asks it of everyone who plays,
 * not only the host who booked: each player's own, on their account
 * (lib/sign-offs.ts). Null when there is nothing to refuse.
 */
async function signOffRefusal(gameId: number, user: { id: number; phone: string }): Promise<string | null> {
  const row = (await getDb()
    .prepare(
      `SELECT b.court_id, b.sport, b.date, c.venue_id FROM open_games g JOIN bookings b ON b.id = g.booking_id JOIN courts c ON c.id = b.court_id
        WHERE g.id = ?`
    )
    .get(gameId)) as { court_id: number; sport: Sport; date: string; venue_id: number } | undefined;
  if (!row) return null;
  // Imported here: lib/booking-policy.ts reaches lib/store.ts, which reads this module.
  const { policiesFor } = await import("./booking-policy");
  const policy = (await policiesFor([{ id: row.court_id, venueId: row.venue_id, sport: row.sport }])).get(row.court_id);
  const need = policy?.certification ? "certification" : policy?.signOff ? "any" : null;
  if (!need) return null;
  const held = await signOffHolds({ venueId: row.venue_id, sport: row.sport, until: row.date, phone: user.phone, userId: user.id, channel: "customer", need });
  return held ? null : "Everyone playing here needs their own sign-off from the venue's staff first. Ask at the counter.";
}

/**
 * Dropping out before the game: leaving it, withdrawing a request, leaving
 * the waiting list, or turning down an invitation or a held place. A place
 * freed goes to the next in line.
 */
export interface GameLeavePreview {
  refundAmount: number;
  pendingPayment: boolean;
  version: string;
}

/** Additional online share refund liability only; excludes extras and counter payments.
 * A pending checkout may still settle later and is not counted as received money.
 */
async function leaveRefundPreview(game: OpenGame, playerId: number): Promise<GameLeavePreview> {
  const rows = (await getDb().prepare(
    `SELECT id, status, amount::float AS amount, refund_due::float AS refund_due
       FROM online_payments WHERE game_player_id = ? AND purpose = 'share' AND status IN ('paid','pending') ORDER BY id`
  ).all(playerId)) as { id: number; status: string; amount: number; refund_due: number }[];
  const refundAmount = rows.reduce((sum, row) => sum + (row.status === "paid" ? Math.max(0, Math.round(row.amount * 100) - Math.round(row.refund_due * 100)) : 0), 0) / 100;
  const pendingPayment = rows.some(row => row.status === "pending");
  const version = crypto.createHash("sha256").update(JSON.stringify(["game-leave-v1", game.id, playerId, game.date, game.startHour, game.timeZone, game.status, rows])).digest("hex");
  return { refundAmount, pendingPayment, version };
}

/** A player may preview only their own accepted place, without changing it. */
export async function previewGameLeave(userId: number, gameId: number): Promise<GameLeavePreview | null> {
  const game = await gameById(gameId);
  if (!game || game.status === "cancelled" || isPastSlot(game.date, game.startHour, game.timeZone)) return null;
  const row = (await getDb().prepare("SELECT id FROM open_game_players WHERE game_id = ? AND user_id = ? AND status = 'accepted'").get(gameId, userId)) as { id: number } | undefined;
  return row ? leaveRefundPreview(game, row.id) : null;
}

export async function leaveGame(userId: number, gameId: number, review: { version?: unknown } = {}): Promise<GameResult> {
  const db = getDb();
  const game = await gameById(gameId);
  if (!game) return { ok: false, error: "You are not in that game.", status: 404 };
  if (isPastSlot(game.date, game.startHour, game.timeZone)) return { ok: false, error: "That game has started." };
  const refused = await withTransaction(async (): Promise<string | { error: string; code: string; status: number } | null> => {
    await lockPlaces(gameId);
    const current = await gameById(gameId);
    if (!current || current.status === "cancelled" || isPastSlot(current.date, current.startHour, current.timeZone)) return "That game is no longer taking withdrawals.";
    const row = (await db.prepare("SELECT id, status FROM open_game_players WHERE game_id = ? AND user_id = ?").get(gameId, userId)) as
      | { id: number; status: PlayerStatus }
      | undefined;
    if (!row || !ACTIVE.includes(row.status)) return "You are not in that game.";
    if (row.status === "accepted") {
      const quote = await leaveRefundPreview(current, row.id);
      if ((quote.refundAmount > 0 || quote.pendingPayment || review.version !== undefined) && quote.version !== review.version)
        return { error: "Your payment or withdrawal details have changed or need review.", code: "GAME_LEAVE_REVIEW_REQUIRED", status: 409 };
    }
    await db.prepare("UPDATE open_game_players SET status = 'left', decided_at = datetime('now'), expires_at = NULL WHERE id = ?").run(row.id);
    await answeredByLeaving(row.id);
    // Asked with a friend (joinWithFriend): the friend's place is no longer kept, and a request made for the two of them is
    // withdrawn for both, the friend told. A friend already in stays, as their own player.
    await endPairInvitation(row.id, game);
    if (row.status === "requested" || row.status === "waitlisted") {
      const friends = (await db
        .prepare("UPDATE open_game_players SET status = 'left', decided_at = datetime('now') WHERE pair_of = ? AND status IN ('requested', 'waitlisted') RETURNING id, user_id")
        .all(row.id)) as { id: number; user_id: number }[];
      const who = (await db.prepare("SELECT name FROM users WHERE id = ?").get(userId)) as { name: string } | undefined;
      for (const f of friends) await tellPlayer(f.user_id, game, "pairWithdrawn", { by: who ? firstName(who.name) : undefined, dedupeKey: `game-pair-withdrawn:${f.id}` });
    }
    if (row.status === "accepted") {
      const owed = await shareOwedBack(row.id);
      const who = (await db.prepare("SELECT name FROM users WHERE id = ?").get(userId)) as { name: string } | undefined;
      await tellHost(game, "left", { name: who ? firstName(who.name) : undefined, owed });
    }
    if (row.status === "accepted" || row.status === "offered") await fillPlaces(game);
    return null;
  });
  if (refused) return typeof refused === "string" ? { ok: false, error: refused, status: 404 } : { ok: false, ...refused };
  // The last answer a proposed new time was waiting for moves the game (lib/game-moves.ts).
  await (await import("./game-moves")).settleMove(gameId);
  return { ok: true, game: (await gameById(gameId))! };
}

/**
 * Somebody asked about a change of time leaving the game instead: kept as
 * their answer, and they are no longer waited for.
 */
async function answeredByLeaving(playerId: number): Promise<void> {
  const db = getDb();
  const row = (await db.prepare("SELECT move_id FROM open_game_players WHERE id = ?").get(playerId)) as { move_id: number | null } | undefined;
  if (!row?.move_id) return;
  await db
    .prepare("INSERT INTO game_move_answers (move_id, player_id, answer) VALUES (?, ?, 'left') ON CONFLICT (move_id, player_id) DO NOTHING")
    .run(row.move_id, playerId);
  await db.prepare("UPDATE open_game_players SET move_id = NULL WHERE id = ?").run(playerId);
}

// ------------------------------------------------------------ invitations and links

/**
 * Whether one person may invite another, and why not. A declared adult can
 * be invited by somebody they have come across here (lib/player-safety.ts,
 * related) or, if they have opted in to being found or invited, by anybody.
 * Somebody under 18, or who has not said, only by somebody in a community
 * group with them: never out of the blue. Never across a block.
 */
async function mayInvite(inviterId: number, inviteeId: number): Promise<boolean> {
  if (inviterId === inviteeId || (await blockedBetween(inviterId, inviteeId))) return false;
  const profile = (await getDb().prepare("SELECT adult, discoverable, invitable FROM player_profiles WHERE user_id = ?").get(inviteeId)) as
    | { adult: number | null; discoverable: number; invitable: number }
    | undefined;
  const sameGroup = Boolean(
    await getDb()
      .prepare(
        `SELECT 1 FROM group_members a JOIN group_members b ON b.group_id = a.group_id
           JOIN community_groups cg ON cg.id = a.group_id AND cg.status = 'active'
          WHERE a.user_id = ? AND b.user_id = ? AND a.status = 'member' AND b.status = 'member' LIMIT 1`
      )
      .get(inviterId, inviteeId)
  );
  if (profile?.adult !== 1) return sameGroup;
  return sameGroup || profile.invitable === 1 || profile.discoverable === 1 || (await related(inviterId, inviteeId));
}

/**
 * Invitations somebody has sent in the last day, to games and groups
 * together: by name, and every one by email, whoever holds the address, if
 * anybody does. An emailed one accepted is counted once.
 */
export async function invitesToday(userId: number): Promise<number> {
  const row = (await getDb()
    .prepare(
      `SELECT (SELECT COUNT(*) FROM open_game_players p WHERE p.invited_by = ? AND p.created_at >= datetime('now', '-1 day')
                 AND NOT p.roll_call AND NOT ${FROM_EMAIL_INVITATION("p", "game_id")})
            + (SELECT COUNT(*) FROM group_members m WHERE m.invited_by = ? AND m.created_at >= datetime('now', '-1 day')
                 AND NOT ${FROM_EMAIL_INVITATION("m", "group_id")})
            + ${EMAIL_INVITES_TODAY} AS n`
    )
    .get(userId, userId, userId)) as { n: number | string };
  return Number(row.n);
}

export type InviteResult = { ok: true; game: OpenGame } | { ok: false; error: string; status?: number; code?: string };

/**
 * Invite somebody to a game: its host, or a player in it where the game is
 * public. It stands for INVITE_HOURS, or until the game starts.
 */
export async function invitePlayer(inviterId: number, gameId: number, inviteeId: number, opts: { rollCall?: boolean; weeklyAgain?: boolean } = {}): Promise<InviteResult> {
  const game = await gameById(gameId);
  if (!game || game.status !== "open") return { ok: false, error: NOT_TAKING, status: 404 };
  if (isPastSlot(game.date, game.startHour, game.timeZone)) return { ok: false, error: "That game has started." };
  const db = getDb();
  const byHost = game.hostId === inviterId;
  if (!byHost) {
    const mine = await myPlace(inviterId, gameId);
    if (mine?.status !== "accepted" || game.visibility === "private") return { ok: false, error: "Only the host can invite people to this game.", status: 403 };
  }
  if (inviteeId === game.hostId) return { ok: false, error: "They cannot be invited to this game." };
  if (!(await mayInvite(inviterId, inviteeId)) || (await blockedInGame(inviteeId, gameId)))
    return { ok: false, error: "They cannot be invited to this game." };
  if (game.adultsOnly && (await declaredAdult(inviteeId)) !== true) return { ok: false, error: "They cannot be invited to this game." };
  // A roll call goes to a group whose members each agreed to be in it with the host, once a game: not to strangers, so
  // neither the daily limit nor the game's outstanding invitations hold it back, and it stands until the game starts,
  // since an invitation holds no place (lib/roll-call.ts).
  if (!opts.rollCall && (await invitesToday(inviterId)) >= INVITES_PER_DAY)
    return { ok: false, error: "You have sent a lot of invitations today. Please try again tomorrow.", status: 429 };

  const until = untilAtMost(game, opts.rollCall ? Number.POSITIVE_INFINITY : INVITE_HOURS * 60);
  const refused = await withTransaction(async (): Promise<string | null> => {
    await lockPlaces(gameId);
    if (!opts.rollCall && (await invitationsOut(gameId)) >= game.spots * OPEN_INVITES_PER_SPOT) return "Wait for some of the invitations already sent to be answered.";
    const existing = (await db.prepare("SELECT id, status FROM open_game_players WHERE game_id = ? AND user_id = ?").get(gameId, inviteeId)) as
      | { id: number; status: PlayerStatus }
      | undefined;
    if (existing && (opts.weeklyAgain || ACTIVE.includes(existing.status))) return "They are already in the game, asking, or invited.";
    // A weekly repeat must not turn a group member's normal roll call into
    // a short-lived ordinary invitation, or reinvite someone who answered it.
    if (opts.weeklyAgain && await db.prepare(
      "SELECT 1 FROM open_games g JOIN group_members m ON m.group_id = g.roll_call_group_id WHERE g.id = ? AND m.user_id = ? AND m.status = 'member'"
    ).get(gameId, inviteeId)) return "They receive the group roll call.";
    // Somebody the host turned down is invited again only by the host.
    if (existing && (existing.status === "declined" || existing.status === "removed") && !byHost) return "They cannot be invited to this game.";
    let rowId: number;
    if (existing) {
      await db
        .prepare(
          "UPDATE open_game_players SET status = 'invited', invited_by = ?, expires_at = ?, decided_at = NULL, created_at = datetime('now'), roll_call = ? WHERE id = ?"
        )
        .run(inviterId, until, opts.rollCall === true, existing.id);
      rowId = existing.id;
    } else
      rowId = (await db
        .prepare("INSERT INTO open_game_players (game_id, user_id, status, invited_by, expires_at, roll_call) VALUES (?, ?, 'invited', ?, ?, ?)")
        .run(gameId, inviteeId, inviterId, until, opts.rollCall === true)).lastInsertRowid!;
    const inviter = (await db.prepare("SELECT name FROM users WHERE id = ?").get(inviterId)) as { name: string };
    const rollCallGroup = opts.rollCall ? (await (await import("./roll-call")).rollCallOf(gameId))?.groupName : undefined;
    await tellPlayer(inviteeId, game, "invited", { by: firstName(inviter.name), dedupeKey: `game-invite:${rowId}:${until}`, rollCallGroup });
    return null;
  });
  if (refused) return { ok: false, error: refused };
  return { ok: true, game: (await gameById(gameId))! };
}

/** Invitations waiting for an answer in a game, by name and by email. Under the game's lock. */
async function invitationsOut(gameId: number): Promise<number> {
  const named = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM open_game_players WHERE game_id = ? AND status = 'invited'").get(gameId)) as { n: number };
  return named.n + (await openEmailInvitationCount(gameId));
}

/**
 * Invite by email address. The address is never looked up: whether or not an
 * account holds it, and whether or not whoever does may be invited, the
 * answer is the same and so is the work done. The invitation counts against
 * the daily limit and the game's invitations waiting for an answer, and the
 * address is emailed a single-use link (lib/player-invitations.ts). The host
 * sees "invited (email)" until the account that signs in with that address
 * accepts it; who may be invited is checked then (acceptGameInvitation).
 * Refusals are about the inviter, the game or what was typed, never about
 * whoever holds the address.
 */
export async function inviteByEmail(inviterId: number, gameId: number, email: string): Promise<InviteResult> {
  const game = await gameById(gameId);
  const byHost = game?.hostId === inviterId;
  if (!game || (!byHost && (await myPlace(inviterId, gameId))?.status !== "accepted")) return { ok: false, error: "Not found.", status: 404 };
  if (game.status !== "open") return { ok: false, error: NOT_TAKING, status: 404 };
  if (isPastSlot(game.date, game.startHour, game.timeZone)) return { ok: false, error: "That game has started." };
  if (!byHost && game.visibility === "private") return { ok: false, error: "Only the host can invite people to this game.", status: 403 };
  const address = await invitationAddress(inviterId, email);
  if (!address.ok) return { ok: false, error: address.error, code: address.code, status: 400 };
  if ((await invitesToday(inviterId)) >= INVITES_PER_DAY) return { ok: false, error: "You have sent a lot of invitations today. Please try again tomorrow.", status: 429 };

  const until = untilAtMost(game, INVITE_HOURS * 60);
  const token = newInvitationToken();
  const inviter = (await getDb().prepare("SELECT name FROM users WHERE id = ?").get(inviterId)) as { name: string };
  const refused = await withTransaction(async (): Promise<string | null> => {
    await lockPlaces(gameId);
    if ((await invitationsOut(gameId)) >= game.spots * OPEN_INVITES_PER_SPOT) return "Wait for some of the invitations already sent to be answered.";
    await issueInvitation({
      target: { gameId },
      invitedBy: inviterId,
      email: address.email,
      token,
      expiresAt: until,
      subject: "gi7.mail.game.s",
      body: "gi7.mail.game.b",
      vars: {
        by: firstName(inviter.name),
        host: game.hostName,
        court: game.courtName,
        venue: game.venueName,
        when: when(game),
        hours: INVITE_HOURS,
        link: `${baseUrl()}/player-invitation?token=${token}`,
      },
    });
    return null;
  });
  if (refused) return { ok: false, error: refused };
  // As a password reset's link: sent now if it can be, not waited on, and the same either way.
  void drainOutbox().catch(() => null);
  return { ok: true, game: (await gameById(gameId))! };
}

/**
 * Withdraw an invitation by email not yet accepted (withdrawPlayerInvitation):
 * by the game's host, or the player who sent it. Anybody else, or an
 * invitation to another game, hears it is not found, as if there were none.
 * Under the game's row lock, as accepting it is: it held no place, and the
 * game's count of invitations waiting for an answer no longer counts it.
 */
export async function withdrawEmailInvitation(userId: number, gameId: number, invitationId: unknown): Promise<WithdrawResult> {
  if (!Number.isInteger(invitationId)) return invitationNotFound();
  const game = await gameById(gameId);
  const row = (await getDb().prepare("SELECT invited_by, pair_player_id FROM player_invitations WHERE id = ? AND game_id = ?").get(invitationId, gameId)) as
    | { invited_by: number; pair_player_id: number | null }
    | undefined;
  if (!game || !row || (game.hostId !== userId && row.invited_by !== userId)) return invitationNotFound();
  return withdrawPlayerInvitation({
    id: invitationId as number,
    target: { gameId },
    by: userId,
    lock: () => lockPlaces(gameId),
    notice: { subject: "rv7.mail.game.s", body: "rv7.mail.game.b", vars: { court: game.courtName, venue: game.venueName, when: when(game) } },
    // A friend's place kept by it is passed on, under the same lock (joinWithFriend).
    released:
      row.pair_player_id !== null && game.status === "open" && !isPastSlot(game.date, game.startHour, game.timeZone) ? () => fillPlaces(game) : undefined,
  });
}

/**
 * Accept an emailed invitation to a game, signed in with the address it was
 * sent to: taking up a place in it as an invitation by name is taken up
 * (askToJoin). In, if the host invited (or lets everybody in) and there is
 * room; asking, where another player invited and the host decides; on the
 * waiting list, if it is full and has one. The rules on who may be invited
 * are checked now, and an invitation they do not allow is refused in the
 * same words as one that does not exist: a declared adult who has come
 * across the inviter here or opted in to being invited; anybody else only
 * through a community group both are in; nobody across a block (ADR 0016).
 * Whatever takes a place does so under the game's row lock, in its one row
 * per person.
 */
/** Financial terms shown to the intended recipient; never includes booking code, player roster or contact details. */
async function invitationGameTerms(game: OpenGame, invitation: InvitationRow): Promise<GameInvitationPreview> {
  const row = (await getDb().prepare("SELECT share_payment_minutes FROM open_games WHERE id = ?").get(game.id)) as { share_payment_minutes: number | null } | undefined;
  const share = game.courtPaid ? 0 : game.share;
  const minutes = share > 0 && game.payOnline && row?.share_payment_minutes != null ? Number(row.share_payment_minutes) : null;
  const terms = { venue: game.venueName, date: game.date, startHour: game.startHour, endHour: game.endHour,
    timeZone: game.timeZone, share, payOnline: share > 0 && game.payOnline, courtPaid: game.courtPaid === true, paymentMinutes: minutes };
  const version = crypto.createHash("sha256").update(JSON.stringify(["game-invite-v1", invitation.id, game.id, game.venueId, game.courtName, terms])).digest("hex");
  return { kind: "game", ...terms, version };
}

/** Read-only invitation preview. Token/address verification is done by usableInvitation before calling.
 * Repeat the invitation visibility and player-safety checks; never consume or release a place on preview.
 */
export async function previewGameInvitation(user: { id: number }, invitation: InvitationRow): Promise<GameInvitationPreview | (Refusal & { status?: number })> {
  const gameId = invitation.gameId!;
  const game = await gameById(gameId);
  if (!game || game.status !== "open" || game.hostId === user.id || isPastSlot(game.date, game.startHour, game.timeZone)) return invitationInvalid();
  const pairLead = invitation.pairPlayerId ?? null;
  const byHost = game.hostId === invitation.invitedBy;
  const inviter = await myPlace(invitation.invitedBy, gameId);
  if (pairLead !== null) {
    if (game.visibility === "private" || !["accepted", "requested"].includes(inviter?.status ?? "")) return invitationInvalid();
    const lead = await getDb().prepare("SELECT 1 FROM open_game_players WHERE id = ? AND game_id = ? AND user_id = ? AND status IN ('accepted','requested')").get(pairLead, gameId, invitation.invitedBy);
    if (!lead) return invitationInvalid();
  } else if (!byHost && (game.visibility === "private" || inviter?.status !== "accepted")) return invitationInvalid();
  const notYet = await gameInvitationRefusal(user.id, invitation.invitedBy, game);
  if (notYet) return notYet;
  const existing = await myPlace(user.id, gameId);
  if (!byHost && (existing?.status === "declined" || existing?.status === "removed")) return invitationInvalid();
  return invitationGameTerms(game, invitation);
}

/**
 * Why this account cannot accept this emailed invitation to a game now, or null. The inviter may invite them by the
 * rules on who may be invited (mayInvite), or they accept at their own confirmed address as a declared adult, their
 * agreement with that one inviter for this one game (ADR 0119; ownAddressRefusal, whose refusal says what they can do:
 * say their age, confirm their address, or, under 18, be invited through a group). Never across a block in the game,
 * which is the one answer every unusable invitation gets. An adults-only game asks somebody who has not said their age
 * for it, and refuses anybody else not a declared adult in those same words.
 */
async function gameInvitationRefusal(userId: number, invitedBy: number, game: OpenGame): Promise<(Refusal & { status?: number }) | null> {
  if (await blockedInGame(userId, game.id)) return invitationInvalid();
  if (!(await mayInvite(invitedBy, userId))) {
    const refused = await ownAddressRefusal(userId, invitedBy);
    if (refused) return refused;
  }
  if (game.adultsOnly) {
    const adult = await declaredAdult(userId);
    if (adult === null) return ageToDeclare();
    if (adult !== true) return invitationInvalid();
  }
  return null;
}

export async function acceptGameInvitation(user: { id: number; phone: string }, invitation: InvitationRow, expectedTerms?: unknown): Promise<PlayerAcceptResult> {
  const gameId = invitation.gameId!;
  const pairLead = invitation.pairPlayerId ?? null;
  const db = getDb();
  const outcome = await withTransaction(async (): Promise<{ refused: PlayerAcceptResult } | { status: PlayerStatus }> => {
    const places = await lockPlaces(gameId);
    const game = await gameById(gameId);
    if (!places || !game) return { refused: invitationInvalid() };
    // The invitation came from usableInvitation, after the recipient signed in with the address
    // it was sent to. Recheck that exact invitation under the game's lock before any refusal can release it.
    const live = await db.prepare(
      "SELECT 1 FROM player_invitations WHERE id = ? AND game_id = ? AND invited_by = ? AND pair_player_id IS NOT DISTINCT FROM ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now')"
    ).get(invitation.id, gameId, invitation.invitedBy, pairLead);
    if (!live) return { refused: invitationInvalid() };
    const byHost = game.hostId === invitation.invitedBy;
    // No private reason is sent to the inviter. Only an explicit acceptance by the intended
    // recipient can release their held place, never a bad token or another account.
    const refuseAcceptance = async (refused: PlayerAcceptResult = invitationInvalid()): Promise<{ refused: PlayerAcceptResult }> => {
      if (pairLead !== null) {
        const cancelled = await db.prepare(
          "UPDATE player_invitations SET cancelled_at = datetime('now') WHERE id = ? AND game_id = ? AND pair_player_id = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now')"
        ).run(invitation.id, gameId, pairLead);
        if (cancelled.changes === 1) await fillPlaces(game);
      }
      return { refused };
    };
    if (places.status !== "open" || isPastSlot(game.date, game.startHour, game.timeZone) || game.hostId === user.id) return refuseAcceptance();
    if ((await pendingMove(gameId)) !== null) return { refused: { ok: false, error: MOVING, status: 409 } };
    if (pairLead !== null) {
      if (game.visibility === "private" || !["accepted", "requested"].includes((await myPlace(invitation.invitedBy, gameId))?.status ?? "")) return refuseAcceptance();
    } else if (!byHost && (game.visibility === "private" || (await myPlace(invitation.invitedBy, gameId))?.status !== "accepted")) return { refused: invitationInvalid() };
    // ADR 0119: a declared adult's own yes to an invitation sent to their own confirmed address is consent to this
    // invitation only, never a change to whether they can be found or invited by anybody else.
    const notYet = await gameInvitationRefusal(user.id, invitation.invitedBy, game);
    // An age to say or an address to confirm is a step the invitee can take: the invitation (and a friend's kept place) stays for it.
    if (notYet && (notYet.code === "PLAYER_INVITATION_AGE" || notYet.code === "PLAYER_INVITATION_CONFIRM_EMAIL")) return { refused: notYet };
    if (notYet) return refuseAcceptance(notYet);
    // Phone verification is an intermediate step the customer can complete; keep the invitation for retry.
    const noPhone = await (await import("./phone-check")).phoneRefusal(user.id);
    if (noPhone) return { refused: { ...noPhone, status: 403 } };
    const unable = await eligibility(user, game);
    if (unable) return refuseAcceptance({ ok: false, error: unable.error, status: unable.status ?? 409, ...(unable.code ? { code: unable.code as ErrorCode } : {}) });
    const existing = (await db.prepare("SELECT id, status FROM open_game_players WHERE game_id = ? AND user_id = ?").get(gameId, user.id)) as
      | { id: number; status: PlayerStatus }
      | undefined;
    // Somebody the host turned down is let back in only by the host.
    if (existing && (existing.status === "declined" || existing.status === "removed") && !byHost) return refuseAcceptance();
    // A friend's invitation: where the player it goes with stands now, under the lock.
    const lead =
      pairLead === null
        ? null
        : ((await db.prepare("SELECT status FROM open_game_players WHERE id = ? AND game_id = ? AND user_id = ?").get(pairLead, gameId, invitation.invitedBy)) as { status: PlayerStatus } | undefined)?.status;
    if (pairLead !== null && lead !== "accepted" && lead !== "requested") return refuseAcceptance();
    const fromOffer = existing?.status === "offered";
    let status: PlayerStatus;
    if (existing?.status === "accepted" || fromOffer) status = "accepted";
    // Their place was kept for them with their friend's, counted in `taken`: theirs now, whatever else has filled.
    else if (lead === "accepted") status = "accepted";
    // Their friend is still asking: one request with theirs, which the host answers for both (decide).
    else if (lead === "requested") status = "requested";
    else if (places.taken >= places.spots) {
      // Not spent on a refusal: kept for when a place frees, while it lasts.
      if (!places.waitlist) return { refused: { ok: false, error: "That game is full.", status: 409 } };
      status = "waitlisted";
    } else status = places.autoAccept || byHost ? "accepted" : "requested";
    // Check current terms under the game lock before consuming the token or assigning a place.
    // Legacy free invitations can still be accepted without a version; paid invitations must be reviewed.
    const terms = await invitationGameTerms(game, invitation);
    if ((terms.share > 0 || expectedTerms !== undefined) && expectedTerms !== terms.version)
      return { refused: { ok: false, error: "The game payment terms have changed or need review. Review them before accepting.", code: "GAME_INVITATION_TERMS_CHANGED", status: 409 } };
    if (!(await claimInvitation(invitation.id, user.id))) return { refused: invitationInvalid() };
    if (existing?.status === "accepted") {
      if (pairLead !== null) await fillPlaces(game);
      return { status };
    }
    if (existing)
      await db
        .prepare(
          `UPDATE open_game_players SET status = ?, invited_by = ?, decided_at = NULL, expires_at = NULL, pair_of = COALESCE(?, pair_of),
                  created_at = CASE WHEN ? = 1 THEN created_at ELSE datetime('now') END WHERE id = ?`
        )
        .run(status, invitation.invitedBy, pairLead, fromOffer ? 1 : 0, existing.id);
    else
      await db
        .prepare("INSERT INTO open_game_players (game_id, user_id, status, invited_by, pair_of) VALUES (?, ?, ?, ?, ?)")
        .run(gameId, user.id, status, invitation.invitedBy, pairLead);
    if (pairLead !== null && fromOffer) await fillPlaces(game);
    if (status === "accepted") await setShareDeadline(gameId, user.id);
    if (status === "accepted") await tellHost(game, "joined");
    else if (status === "requested") await tellHost(game, "asked", { player: user.id });
    return { status };
  });
  if ("refused" in outcome) return outcome.refused;
  return { ok: true, kind: "game", gameId, status: outcome.status };
}

const hashToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

/**
 * A game link's short code: eight characters from Crockford's base32 (no I, L, O or U, so nothing is misread), shown as two
 * fours. 32^8 is about 10^12, against a lookup limited per address (`gameCode` in lib/rate-limit.ts), so it cannot be guessed.
 */
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
function newGameCode(): string {
  const bytes = crypto.randomBytes(8);
  let code = "";
  for (const b of bytes) code += CODE_ALPHABET[b % 32];
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}
/** As typed: any case, spaces or dashes, O for 0 and I or L for 1; null if it cannot be a code. */
export function normaliseGameCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s-]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{8}$/.test(code) ? code : null;
}
const hashCode = (code: string) => hashToken(`code:${code}`);

/**
 * A link to the game for the host to pass on, as a private game's way in:
 * only the hash of its secret is kept, it lasts `hours` (at most
 * LINK_MAX_HOURS, never past the game: by default until the game starts, or
 * LINK_MAX_HOURS where that is later), and the host can withdraw it.
 * Anybody holding it can see the game and ask; the host still decides
 * unless they let everybody in.
 */
export async function createGameLink(
  hostId: number,
  gameId: number,
  hours = LINK_MAX_HOURS
): Promise<{ ok: true; token: string; url: string; code: string; expiresAt: string } | { ok: false; error: string; status?: number }> {
  const game = await gameById(gameId);
  if (!game || game.hostId !== hostId) return { ok: false, error: "Not found.", status: 404 };
  if (game.status !== "open") return { ok: false, error: NOT_TAKING };
  if (!Number.isInteger(hours) || hours < 1 || hours > LINK_MAX_HOURS) return { ok: false, error: `A link lasts 1 to ${LINK_MAX_HOURS} hours.` };
  const live = (await getDb()
    .prepare("SELECT COUNT(*)::int AS n FROM game_links WHERE game_id = ? AND revoked_at IS NULL AND expires_at > datetime('now')")
    .get(gameId)) as { n: number };
  if (live.n >= 5) return { ok: false, error: "This game has enough links; withdraw them to make a new one." };
  const token = crypto.randomBytes(24).toString("base64url");
  const expiresAt = untilAtMost(game, hours * 60);
  // With its short code (ADR 0080). Two links drawing the same code is about one in 10^12; the unique index refuses it, and a
  // fresh draw follows.
  for (let attempt = 0; ; attempt++) {
    const code = newGameCode();
    try {
      await getDb()
        .prepare("INSERT INTO game_links (game_id, token_hash, code_hash, created_by, expires_at) VALUES (?, ?, ?, ?, ?)")
        .run(gameId, hashToken(token), hashCode(normaliseGameCode(code)!), hostId, expiresAt);
      return { ok: true, token, url: `${baseUrl()}/games?game=${gameId}&link=${token}`, code, expiresAt };
    } catch (err) {
      if (attempt >= 3 || !/idx_game_links_code|duplicate key|unique/i.test(String((err as Error)?.message))) throw err;
    }
  }
}

/** Withdraw every link to a game; invitations already sent stand. */
export async function revokeGameLinks(hostId: number, gameId: number): Promise<number> {
  const done = await getDb()
    .prepare(
      `UPDATE game_links SET revoked_at = datetime('now')
        WHERE game_id = ? AND revoked_at IS NULL AND game_id IN (SELECT id FROM open_games WHERE host_id = ?)`
    )
    .run(gameId, hostId);
  return done.changes;
}

/** A live link to this game, by its secret or by its short code: either is the same way in. */
async function linkLeadsTo(token: string, gameId: number): Promise<boolean> {
  const code = normaliseGameCode(token);
  return Boolean(
    await getDb()
      .prepare(
        "SELECT 1 FROM game_links WHERE (token_hash = ? OR code_hash = ?) AND game_id = ? AND revoked_at IS NULL AND expires_at > datetime('now')"
      )
      .get(hashToken(token), code ? hashCode(code) : null, gameId)
  );
}

/**
 * The game a typed code leads to, while its link is live (ADR 0080): the code then stands where the link would, to see the game
 * and to ask to join it. Null for a code that is wrong, withdrawn, run out or for a game no longer taking players, all alike, so
 * nothing can be learnt by trying.
 */
export async function gameIdForCode(typed: string): Promise<number | null> {
  const code = normaliseGameCode(typed);
  if (!code) return null;
  const row = (await getDb()
    .prepare(
      `SELECT l.game_id FROM game_links l JOIN open_games g ON g.id = l.game_id
        WHERE l.code_hash = ? AND l.revoked_at IS NULL AND l.expires_at > datetime('now') AND g.status = 'open'`
    )
    .get(hashCode(code))) as { game_id: number } | undefined;
  return row ? Number(row.game_id) : null;
}

/**
 * One game as this person may see it: a public game to anybody; a private one
 * to its host, to whoever has a place in it or an invitation, and to whoever
 * holds a live link. Null otherwise, the same as no game at all.
 */
export async function gameForViewer(gameId: number, viewerId: number | null, link?: string): Promise<OpenGame | null> {
  const game = await gameById(gameId);
  if (!game) return null;
  const yours = viewerId !== null && game.hostId === viewerId;
  const mine = viewerId !== null && !yours ? await myPlace(viewerId, gameId) : null;
  if (game.visibility === "private" && !yours && !(mine && ACTIVE.includes(mine.status)) && !(link && (await linkLeadsTo(link, gameId)))) return null;
  game.yours = yours;
  game.mine = mine;
  if (yours) {
    game.players = await gamePlayers(gameId);
    game.emailInvites = await openEmailInvitations({ gameId });
    game.financialExposure = (await hostFinancialExposureOf(viewerId!, [gameId])).get(gameId);
    game.recruitmentTargets = (await hostRecruitmentTargets(viewerId!, [gameId])).get(gameId);
  }
  if (yours || mine?.status === "accepted") game.move = await moveOf(gameId);
  return game;
}

/** The change of time a game's players are being asked about: pending, or the venue's still to be confirmed by some. */
export async function moveOf(gameId: number): Promise<GameMove | null> {
  return (await movesOf([gameId])).get(gameId) ?? null;
}

/** Each game's change of time being asked about, as `moveOf` gives one, for several games in one query. */
async function movesOf(gameIds: number[]): Promise<Map<number, GameMove>> {
  const out = new Map<number, GameMove>();
  if (gameIds.length === 0) return out;
  const rows = (await getDb()
    .prepare(
      `SELECT DISTINCT ON (m.game_id) m.game_id, m.id, m.kind, m.status, m.from_date, m.from_start_min, m.from_end_min, fc.name AS from_court,
              m.to_date, m.to_start_min, m.to_end_min, tc.name AS to_court, m.reason, m.expires_at,
              (SELECT COUNT(*)::int FROM open_game_players p WHERE p.move_id = m.id AND p.status = 'accepted') AS waiting
         FROM game_moves m LEFT JOIN courts fc ON fc.id = m.from_court_id LEFT JOIN courts tc ON tc.id = m.to_court_id
        WHERE m.game_id IN (${gameIds.map(() => "?").join(",")}) AND (m.status = 'pending'
              OR EXISTS (SELECT 1 FROM open_game_players p WHERE p.move_id = m.id AND p.status = 'accepted'))
        ORDER BY m.game_id, m.id DESC`
    )
    .all(...gameIds)) as {
    game_id: number; id: number; kind: GameMove["kind"]; status: GameMove["status"]; from_date: string; from_start_min: number; from_end_min: number;
    from_court: string | null; to_date: string; to_start_min: number; to_end_min: number; to_court: string | null;
    reason: string | null; expires_at: string | Date | null; waiting: number;
  }[];
  for (const r of rows)
    out.set(Number(r.game_id), {
      id: r.id,
      kind: r.kind,
      status: r.status,
      from: { date: r.from_date, startMin: r.from_start_min, endMin: r.from_end_min, courtName: r.from_court ?? "" },
      to: { date: r.to_date, startMin: r.to_start_min, endMin: r.to_end_min, courtName: r.to_court ?? "" },
      reason: r.reason,
      expiresAt: r.expires_at === null ? null : new Date(r.expires_at).toISOString(),
      waitingFor: r.waiting,
    });
  return out;
}

/**
 * Invitations, held places and friends' kept places that ran out: expired,
 * and each freed place passed to the next in line. Safe to run on several servers at once: each
 * row changes once, and passing a place on happens under the game's lock.
 */
export async function expireHolds(): Promise<{ invitations: number; offers: number; friends: number }> {
  const db = getDb();
  const invitations = await db
    .prepare("UPDATE open_game_players SET status = 'expired' WHERE status = 'invited' AND expires_at < datetime('now') RETURNING id")
    .all();
  const offers = (await db
    .prepare("UPDATE open_game_players SET status = 'expired' WHERE status = 'offered' AND expires_at < datetime('now') RETURNING game_id")
    .all()) as { game_id: number }[];
  // A friend's place kept for them that ran out (joinWithFriend): ended once, so it is passed on once.
  const kept = (await db
    .prepare(
      `UPDATE player_invitations SET cancelled_at = datetime('now')
        WHERE pair_player_id IS NOT NULL AND used_at IS NULL AND cancelled_at IS NULL AND expires_at < datetime('now') RETURNING game_id`
    )
    .all()) as { game_id: number }[];
  for (const gameId of new Set([...offers, ...kept].map((o) => Number(o.game_id)))) {
    const game = await gameById(gameId);
    if (game && game.status === "open") await withTransaction(() => fillPlaces(game));
  }
  await expireSharePaymentHolds();
  await remindSharePaymentHolds();
  await forgetOldInvitations();
  return { invitations: invitations.length, offers: offers.length, friends: kept.length };
}

/**
 * Release overdue unpaid places under the same game lock used for joining.
 * Keep the existing booking and its liability intact; only the player's place changes.
 * Not enabled on any game until a separate opt-in and disclosure UI is shipped.
 */
export async function expireSharePaymentHolds(): Promise<number> {
  const db = getDb();
  const due = (await db.prepare(
    `SELECT DISTINCT p.game_id FROM open_game_players p
       JOIN open_games g ON g.id = p.game_id JOIN bookings b ON b.id = g.booking_id
       WHERE p.status = 'accepted' AND p.paid_at IS NULL AND p.share_payment_deadline <= now()
         AND g.status <> 'cancelled' AND b.status = 'confirmed' ORDER BY p.game_id LIMIT 100`
  ).all()) as { game_id: number }[];
  let count = 0;
  for (const row of due) {
    const gameId = Number(row.game_id);
    const expired = await withTransaction(async () => {
      await lockPlaces(gameId);
      const game = await gameById(gameId);
      if (!game || game.status === "cancelled") return 0;
      const booking = (await db.prepare("SELECT status, demo FROM bookings WHERE id = ?").get(game.bookingId)) as { status: string; demo: number } | undefined;
      if (booking?.status !== "confirmed") return 0;
      // If the host paid, the game became free or online payments were switched off,
      // do not remove a player for a payment that is no longer available.
      if (game.courtPaid || game.share <= 0 || !game.payOnline) {
        await db.prepare("UPDATE open_game_players SET share_payment_deadline = NULL WHERE game_id = ? AND status = 'accepted'").run(gameId);
        return 0;
      }
      const players = (await db.prepare(
        `UPDATE open_game_players SET status = 'expired', expires_at = NULL, share_payment_deadline = NULL, decided_at = datetime('now')
           WHERE game_id = ? AND status = 'accepted' AND paid_at IS NULL AND share_payment_deadline <= now() RETURNING id, user_id`
      ).all(gameId)) as { id: number; user_id: number }[];
      for (const player of players) {
        await answeredByLeaving(player.id);
        await endPairInvitation(player.id, game);
        await shareOwedBack(player.id);
        if (Number(booking.demo) === 0) {
          const person = (await db.prepare("SELECT name FROM users WHERE id = ?").get(player.user_id)) as { name: string } | undefined;
          const key = `game-share-expired:${player.id}:${Date.now()}`;
          await emailUser(player.user_id, game.venueId,
            tr => tr("mail.game.shareDeadline.expired.s", { venue: game.venueName }),
            tr => tr("mail.game.shareDeadline.expired.b", { venue: game.venueName, when: when(game, tr.locale) }),
            key, "/games");
          if (person) await emailUser(game.hostId, game.venueId,
            tr => tr("mail.game.shareDeadline.hostExpired.s", { venue: game.venueName }),
            tr => tr("mail.game.shareDeadline.hostExpired.b", { name: firstName(person.name), venue: game.venueName, when: when(game, tr.locale) }),
            `${key}:host`, `/games?game=${game.id}`);
        }
      }
      if (players.length) await fillPlaces(game);
      return players.length;
    });
    count += expired;
    if (expired) await (await import("./game-moves")).settleMove(gameId);
  }
  return count;
}

/** A due notice or reminder is keyed to this exact deadline, so repeated sweeps do not send it again.
 * Outbox checks the same deadline and payment eligibility again before delivery.
 */
async function sendShareDeadlineNotice(game: OpenGame, playerId: number, userId: number, deadline: string, kind: "due" | "reminder"): Promise<void> {
  const key = `game-share-${kind}:${playerId}:${Date.parse(deadline)}`;
  await emailUser(userId, game.venueId,
    tr => tr(kind === "due" ? "mail.game.shareDeadline.due.s" : "mail.game.shareDeadline.reminder.s", { venue: game.venueName }),
    tr => tr(kind === "due" ? "mail.game.shareDeadline.due.b" : "mail.game.shareDeadline.reminder.b", {
      venue: game.venueName, when: momentText(deadline, game.timeZone, tr.locale), share: money(game.share.toFixed(2)),
    }), key, `/games/mine?game=${game.id}`);
}

/** One reminder in the last ten minutes of a payment window, unless the initial notice was just queued.
 * Bounded scan excludes already queued reminders, and rechecks under the game lock.
 */
export async function remindSharePaymentHolds(): Promise<number> {
  const db = getDb();
  const rows = (await db.prepare(
    `SELECT p.id, p.game_id FROM open_game_players p
       JOIN open_games g ON g.id = p.game_id JOIN bookings b ON b.id = g.booking_id JOIN courts c ON c.id = b.court_id
       WHERE p.status = 'accepted' AND p.paid_at IS NULL AND p.share_payment_deadline > now()
         AND p.share_payment_deadline <= now() + interval '10 minutes'
         AND g.status <> 'cancelled' AND g.share > 0 AND b.status = 'confirmed' AND b.payment_status <> 'paid' AND b.demo = 0
         AND EXISTS (SELECT 1 FROM venue_payment_accounts a WHERE a.venue_id = c.venue_id AND a.enabled = 1)
         AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.dedupe_key =
           'game-share-reminder:' || p.id::text || ':' || floor(extract(epoch FROM p.share_payment_deadline) * 1000)::bigint::text)
         AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.dedupe_key =
           'game-share-due:' || p.id::text || ':' || floor(extract(epoch FROM p.share_payment_deadline) * 1000)::bigint::text
           AND m.created_at > datetime('now', '-5 minutes'))
       ORDER BY p.share_payment_deadline, p.id LIMIT 100`
  ).all()) as { id: number; game_id: number }[];
  let count = 0;
  for (const row of rows) {
    count += await withTransaction(async () => {
      await lockPlaces(row.game_id);
      const game = await gameById(row.game_id);
      if (!game || game.status === "cancelled" || game.courtPaid || !game.payOnline || game.share <= 0) return 0;
      const place = (await db.prepare(
        `SELECT p.user_id, p.share_payment_deadline FROM open_game_players p JOIN bookings b ON b.id = ?
           WHERE p.id = ? AND p.game_id = ? AND p.status = 'accepted' AND p.paid_at IS NULL
             AND p.share_payment_deadline > now() AND p.share_payment_deadline <= now() + interval '10 minutes'
             AND b.status = 'confirmed' AND b.payment_status <> 'paid' AND b.demo = 0`
      ).get(game.bookingId, row.id, row.game_id)) as { user_id: number; share_payment_deadline: string | Date } | undefined;
      if (!place) return 0;
      const deadline = new Date(place.share_payment_deadline).toISOString();
      if (await db.prepare("SELECT 1 FROM messages WHERE dedupe_key = ?").get(`game-share-reminder:${row.id}:${Date.parse(deadline)}`)) return 0;
      if (await db.prepare("SELECT 1 FROM messages WHERE dedupe_key = ? AND created_at > datetime('now', '-5 minutes')").get(`game-share-due:${row.id}:${Date.parse(deadline)}`)) return 0;
      await sendShareDeadlineNotice(game, row.id, place.user_id, deadline, "reminder");
      return 1;
    });
  }
  return count;
}

// ------------------------------------------------------------ finding

type GameFilter = {
  sport?: Sport;
  date?: string;
  area?: string;
  near?: Near;
  level?: Level;
  /** Only games with this rule: `women` finds women-only games. */
  who?: Who;
  /** The storefront's own venues, where the request came through one (lib/storefront.ts): never widened by a choice. */
  venueIds?: number[];
  /** One venue chosen. */
  venueId?: number;
  /** Joining costs each player at most this (its share, or nothing where the court is paid: `JOIN_PRICE_SQL`); 0: free only. */
  maxPrice?: number;
  /** At least this many places nobody has or holds (`TAKEN_SQL`): not counting requests, places held or anybody waiting. */
  minPlaces?: number;
  /** Explicit intent: window of game starts and minimum duration. */
  fromHour?: number;
  toHour?: number;
  minMinutes?: number;
};

/** The most rows one search reads. */
const GAME_ROWS = 200;

/**
 * Not begun, on the venue's clock: its start (a day, and minutes into it; past 24:00 is the next morning) still ahead of
 * now where the venue is, as `isPastSlot` says it, so a count is never of games already begun. The zone is the one staff
 * chose, else the install's: a venue's pin can only name a zone of the country's, and each country's zones share one
 * offset (lib/region.ts), so this is the venue's clock to the minute.
 */
function notBegunClause(): { sql: string; params: string[] } {
  const zones = region().timeZones;
  return {
    sql: `(COALESCE(g.was_date, b.date)::date + make_interval(mins => COALESCE(g.was_start_min, b.start_min)))
           > (now() AT TIME ZONE (CASE WHEN v.time_zone IN (${zones.map(() => "?").join(",")}) THEN v.time_zone ELSE ? END))`,
    params: [...zones, region().timeZone],
  };
}

/**
 * What every search of open games shares: listed, public, open, confirmed, within the two weeks (or the day asked), not
 * begun, with a place or a waiting list, and the choices given (a venue, the most joining costs, the fewest places free
 * among them). The list, its counts and the hub's previews all filter
 * here, in the database, so nothing is lost behind a bound read first (B121). Null when the choices can match nothing.
 */
function openGameClauses(filter: GameFilter): { where: string; params: (string | number)[] } | null {
  if (filter.venueIds && filter.venueIds.length === 0) return null;
  const today = todayISO();
  const notBegun = notBegunClause();
  const clauses = [
    "g.status = 'open'",
    "g.visibility = 'public'",
    "b.status = 'confirmed'",
    listRule(filter.venueIds),
    "b.date >= ?",
    "b.date <= ?",
    notBegun.sql,
    // Full games only where they keep a waiting list.
    `(g.waitlist = 1 OR ${TAKEN_SQL} < ${OPEN_SPOTS_SQL})`,
  ];
  const params: (string | number)[] = [filter.date ?? today, filter.date ?? addDays(today, 14), ...notBegun.params];
  if (filter.sport) {
    clauses.push("b.sport = ?");
    params.push(filter.sport);
  }
  if (filter.fromHour !== undefined) {
    clauses.push("COALESCE(g.was_start_min, b.start_min) >= ?");
    params.push(filter.fromHour * 60);
  }
  if (filter.toHour !== undefined) {
    clauses.push("COALESCE(g.was_start_min, b.start_min) <= ?");
    params.push(filter.toHour * 60);
  }
  if (filter.minMinutes !== undefined) {
    clauses.push("COALESCE(g.was_end_min, b.end_min) - COALESCE(g.was_start_min, b.start_min) >= ?");
    params.push(filter.minMinutes);
  }
  if (filter.area && !filter.near) {
    clauses.push("v.area = ?");
    params.push(filter.area);
  }
  if (filter.level) {
    clauses.push("(g.level IS NULL OR g.level = ?)");
    params.push(filter.level);
  }
  if (filter.who) {
    clauses.push("g.who = ?");
    params.push(filter.who);
  }
  if (filter.venueIds) {
    clauses.push(`v.id IN (${filter.venueIds.map(() => "?").join(",")})`);
    params.push(...filter.venueIds);
  }
  if (filter.venueId !== undefined) {
    clauses.push("v.id = ?");
    params.push(filter.venueId);
  }
  if (filter.maxPrice !== undefined) {
    clauses.push(`${JOIN_PRICE_SQL} <= ?`);
    params.push(filter.maxPrice);
  }
  if (filter.minPlaces !== undefined) {
    clauses.push(`${OPEN_SPOTS_SQL} - ${TAKEN_SQL} >= ?`);
    params.push(filter.minPlaces);
  }
  if (filter.near) {
    const dLat = filter.near.km / 111;
    const dLng = filter.near.km / (111 * Math.max(Math.cos((filter.near.lat * Math.PI) / 180), 0.01));
    clauses.push("v.lat BETWEEN ? AND ? AND v.lng BETWEEN ? AND ?");
    params.push(filter.near.lat - dLat, filter.near.lat + dLat, filter.near.lng - dLng, filter.near.lng + dLng);
  }
  return { where: clauses.join(" AND "), params };
}

/** How far, where a place was given and the venue is within the distance asked (the database narrows to a box; this is the circle); null when outside it. */
function withinReach(near: Near | undefined, at: { lat: number | null; lng: number | null }): number | null {
  if (!near) return 0;
  const km = Math.round(distanceM(near, { lat: at.lat!, lng: at.lng! }) / 100) / 10;
  return km > near.km ? null : km;
}

/**
 * Open games for these choices, soonest first, read and filtered in the database. `limit`: how many are wanted (at most
 * `GAME_ROWS`, sixty when not given). `perSport`: at most this many of each sport, each sport's soonest (the Play hub's
 * all-sports taste, so one busy sport does not hide the rest). Near a place: each day's nearest first; with
 * `nearestFirst`, the nearest first whatever the day (the front page's few, docs/features/discovery.md#near-somewhere).
 */
export async function findGames(
  filter: GameFilter & { forUser?: number; limit?: number; perSport?: number; nearestFirst?: boolean }
): Promise<OpenGame[]> {
  const shown = await openGamesMatching(filter, Math.min(filter.limit ?? 60, GAME_ROWS), filter.perSport, filter.nearestFirst);
  if (filter.forUser !== undefined) {
    // Where the viewer stands in each, in one query however many games are shown.
    const places = await myPlaces(filter.forUser, shown.map((g) => g.id));
    for (const g of shown) {
      g.yours = g.hostId === filter.forUser;
      g.mine = g.yours ? null : (places.get(g.id) ?? null);
    }
  }
  return shown;
}

/**
 * How many open games there are for these choices, by sport and by day (the next fourteen, or the day asked): one query
 * grouped in the database, so every sport and every day is counted however many games there are (B121). For the Play
 * hub's sport chips and empty states, and the date strip on /games (ADR 0083).
 */
export async function openGameCounts(
  filter: GameFilter
): Promise<{ sports: Partial<Record<Sport, number>>; days: Record<string, number>; venues: { id: number; name: string; n: number }[] }> {
  const out = { sports: {} as Partial<Record<Sport, number>>, days: {} as Record<string, number>, venues: [] as { id: number; name: string; n: number }[] };
  const where = openGameClauses(filter);
  if (!where) return out;
  // By venue too, so the circle around a place given is drawn here and the venues with games can be offered: a row per
  // sport, day and venue at most.
  const rows = (await getDb()
    .prepare(
      `SELECT b.sport, COALESCE(g.was_date, b.date) AS date, v.id AS venue_id, v.name AS venue_name, v.lat, v.lng, COUNT(*)::int AS n
         FROM open_games g JOIN bookings b ON b.id = g.booking_id JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
        WHERE ${where.where}
        GROUP BY 1, 2, 3, 4, 5, 6`
    )
    .all(...where.params)) as { sport: Sport; date: string; venue_id: number; venue_name: string; lat: number | null; lng: number | null; n: number }[];
  const venues = new Map<number, { id: number; name: string; n: number }>();
  for (const r of rows) {
    if (withinReach(filter.near, r) === null) continue;
    out.sports[r.sport] = (out.sports[r.sport] ?? 0) + Number(r.n);
    out.days[r.date] = (out.days[r.date] ?? 0) + Number(r.n);
    const v = venues.get(Number(r.venue_id)) ?? { id: Number(r.venue_id), name: r.venue_name, n: 0 };
    v.n += Number(r.n);
    venues.set(v.id, v);
  }
  out.venues = [...venues.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
  return out;
}

/** The venues with games for these choices, any venue, by name: what a choice of venue on /games offers. */
export async function gameVenues(filter: Omit<GameFilter, "venueId">): Promise<{ id: number; name: string; n: number }[]> {
  return (await openGameCounts(filter)).venues;
}

/** How many games each of the next fourteen days has for these choices (any day), for the date strip (ADR 0083). */
export async function gameDays(filter: Omit<GameFilter, "date">): Promise<Record<string, number>> {
  return (await openGameCounts(filter)).days;
}

/** The ranking of each sport's games, soonest first, for `perSport`: added to the columns read. */
const SPORT_RANK = ", row_number() OVER (PARTITION BY b.sport ORDER BY b.date, b.start_min, g.id) AS sport_rank, b.date AS sort_date, b.start_min AS sort_min";

async function openGamesMatching(filter: GameFilter, limit: number, perSport?: number, nearestFirst = false): Promise<OpenGame[]> {
  const where = openGameClauses(filter);
  if (!where) return [];
  // With a place given, the circle is drawn after the read, so the read is the whole bound; else only what is wanted.
  const rows = filter.near ? GAME_ROWS : limit;
  const sql = perSport
    ? `SELECT * FROM (${GAME_SELECT.replace(GAME_FROM_LINE, `${SPORT_RANK}${GAME_FROM_LINE}`)} WHERE ${where.where}) x
        WHERE x.sport_rank <= ? ORDER BY x.sort_date, x.sort_min, x.id LIMIT ${rows}`
    : `${GAME_SELECT} WHERE ${where.where} ORDER BY b.date, b.start_min, g.id LIMIT ${rows}`;
  const found = (await getDb()
    .prepare(sql)
    .all(...where.params, ...(perSport ? [perSport] : []))) as GameRow[];

  const games: OpenGame[] = [];
  for (const r of found) {
    // Begun in the moment since the database looked: left out.
    if (isPastSlot(r.date, hoursOf(r.start_min), venueZoneOf(r))) continue;
    const km = withinReach(filter.near, r);
    if (km === null) continue;
    const game = toGame(r);
    if (filter.near) game.distanceKm = km;
    games.push(game);
  }
  // Near a place, by how far within each day (or over all of them), then by the time.
  const byDistance = (a: OpenGame, b: OpenGame) => (a.distanceKm ?? 0) - (b.distanceKm ?? 0);
  const byTime = (a: OpenGame, b: OpenGame) => a.date.localeCompare(b.date) || a.startHour - b.startHour;
  if (filter.near) games.sort((a, b) => (nearestFirst ? byDistance(a, b) || byTime(a, b) : a.date.localeCompare(b.date) || byDistance(a, b) || byTime(a, b)) || a.id - b.id);
  return games.slice(0, limit);
}

async function myPlace(userId: number, gameId: number): Promise<OpenGame["mine"]> {
  return (await myPlaces(userId, [gameId])).get(gameId) ?? null;
}

/** Where somebody stands in each of these games, by game: one query, whatever the number of games. */
async function myPlaces(userId: number, gameIds: number[]): Promise<Map<number, NonNullable<OpenGame["mine"]>>> {
  const out = new Map<number, NonNullable<OpenGame["mine"]>>();
  if (gameIds.length === 0) return out;
  const rows = (await getDb()
    .prepare(`SELECT id, game_id, status, paid_at, expires_at, move_id, share_payment_deadline FROM open_game_players WHERE user_id = ? AND game_id IN (${gameIds.map(() => "?").join(",")})`)
    .all(userId, ...gameIds)) as { id: number; game_id: number; status: PlayerStatus; paid_at: string | null; expires_at: string | null; move_id: number | null; share_payment_deadline: string | Date | null }[];
  const friends = await friendsOf(rows.map((r) => Number(r.id)));
  for (const row of rows)
    out.set(Number(row.game_id), {
      playerId: row.id,
      status: row.status,
      paid: row.paid_at !== null,
      expiresAt: row.expires_at,
      paymentDeadline: row.status === "accepted" && row.paid_at === null && row.share_payment_deadline != null ? new Date(row.share_payment_deadline).toISOString() : null,
      toConfirm: row.status === "accepted" && row.move_id !== null,
      friend: friends.get(Number(row.id)) ?? null,
    });
  return out;
}

/**
 * The friend each of these rows asked to join with them (joinWithFriend), by row: the latest invitation, and how far the
 * friend has answered it. Nothing about who the friend is: the address is never shown, and their name only to the host.
 */
async function friendsOf(rowIds: number[]): Promise<Map<number, NonNullable<NonNullable<OpenGame["mine"]>["friend"]>>> {
  const out = new Map<number, NonNullable<NonNullable<OpenGame["mine"]>["friend"]>>();
  if (rowIds.length === 0) return out;
  const rows = (await getDb()
    .prepare(
      `SELECT DISTINCT ON (i.pair_player_id) i.pair_player_id, i.id, i.expires_at, i.used_at IS NOT NULL AS used,
              (i.cancelled_at IS NULL AND i.expires_at > datetime('now')) AS open, q.status AS lead_status, f.status AS friend_status
         FROM player_invitations i JOIN open_game_players q ON q.id = i.pair_player_id
         LEFT JOIN open_game_players f ON f.pair_of = i.pair_player_id AND f.user_id = i.used_by
        WHERE i.pair_player_id = ANY(?::int[]) ORDER BY i.pair_player_id, i.id DESC`
    )
    .all(rowIds)) as { pair_player_id: number; id: number; expires_at: string; used: boolean; open: boolean; lead_status: PlayerStatus; friend_status: PlayerStatus | null }[];
  for (const r of rows) {
    const state = r.used
      ? r.friend_status === "accepted"
        ? "in"
        : r.friend_status === "requested" || r.friend_status === "waitlisted"
          ? "confirmed"
          : "ended"
      : r.open
        ? r.lead_status === "accepted"
          ? "kept"
          : "asked"
        : "ended";
    out.set(Number(r.pair_player_id), { invitationId: Number(r.id), state, expiresAt: r.expires_at });
  }
  return out;
}

/** Each game's roll call, as `rollCallOf` (lib/roll-call.ts) gives one, for several games in one query. */
async function rollCallsOf(gameIds: number[]): Promise<Map<number, NonNullable<OpenGame["rollCall"]>>> {
  const out = new Map<number, NonNullable<OpenGame["rollCall"]>>();
  if (gameIds.length === 0) return out;
  const rows = (await getDb()
    .prepare(
      `SELECT g.id, g.roll_call_group_id AS group_id, cg.name, cg.privacy, g.roll_call_at, g.roll_call_nudged_at FROM open_games g
         JOIN community_groups cg ON cg.id = g.roll_call_group_id WHERE g.id IN (${gameIds.map(() => "?").join(",")})`
    )
    .all(...gameIds)) as { id: number; group_id: number; name: string; privacy: string; roll_call_at: string | null; roll_call_nudged_at: string | null }[];
  for (const r of rows)
    out.set(Number(r.id), { groupId: r.group_id, groupName: r.name, groupPublic: r.privacy === "public", sentAt: r.roll_call_at, nudgedAt: r.roll_call_nudged_at });
  return out;
}

/** Each game's invitations by email not yet accepted, as `openEmailInvitations` (lib/player-invitations.ts) gives one game's, in one query. */
async function emailInvitesOf(gameIds: number[]): Promise<Map<number, EmailInvitation[]>> {
  const out = new Map<number, EmailInvitation[]>();
  if (gameIds.length === 0) return out;
  const rows = (await getDb()
    .prepare(
      `SELECT id, game_id, expires_at, revoked_at IS NOT NULL AS withdrawn, pair_player_id FROM player_invitations
        WHERE game_id IN (${gameIds.map(() => "?").join(",")}) AND used_at IS NULL AND (cancelled_at IS NULL OR revoked_at IS NOT NULL)
          AND expires_at > datetime('now') ORDER BY id`
    )
    .all(...gameIds)) as { id: number; game_id: number; expires_at: string; withdrawn: boolean; pair_player_id: number | null }[];
  for (const r of rows) {
    const list = out.get(Number(r.game_id)) ?? [];
    list.push({
      id: r.id,
      expiresAt: r.expires_at,
      ...(r.withdrawn === true ? { withdrawn: true as const } : {}),
      ...(r.pair_player_id !== null ? { pairOf: Number(r.pair_player_id) } : {}),
    });
    out.set(Number(r.game_id), list);
  }
  return out;
}

/**
 * A player's own games: those they host, with who asked, and those they are in, asked, invited to or waiting for.
 * A fixed number of queries however many games there are: each kind of detail is read for all the games at once.
 */
export async function myGames(userId: number): Promise<{ hosting: OpenGame[]; playing: OpenGame[] }> {
  const since = addDays(todayISO(), -7);
  const db = getDb();
  const hosting = ((await db
    .prepare(`${GAME_SELECT} WHERE g.host_id = ? AND b.date >= ? ORDER BY b.date, b.start_min`)
    .all(userId, since)) as GameRow[]).map(toGame);
  // Somebody who said they are out of a roll call still sees the game, to say they are in after all (lib/roll-call.ts).
  const playing = ((await db
    .prepare(
      `${GAME_SELECT} WHERE b.date >= ? AND g.id IN (
         SELECT p.game_id FROM open_game_players p
          WHERE p.user_id = ? AND (p.status IN (${ACTIVE_SQL}) OR (p.status = 'left' AND p.roll_call)))
       ORDER BY b.date, b.start_min`
    )
    .all(since, userId)) as GameRow[]).map(toGame);
  const hostIds = hosting.map((g) => g.id);
  const allIds = [...hostIds, ...playing.map((g) => g.id)];
  const [players, invites, moves, rollCalls, places, overCap, exposure, targets] = await Promise.all([
    playersOf(hostIds),
    emailInvitesOf(hostIds),
    movesOf(allIds),
    rollCallsOf(allIds),
    myPlaces(userId, playing.map((g) => g.id)),
    overCapOf(hostIds),
    hostFinancialExposureOf(userId, hostIds),
    hostRecruitmentTargets(userId, hostIds),
  ]);
  for (const g of hosting) {
    g.overCap = overCap.get(g.id) ?? null;
    g.financialExposure = exposure.get(g.id);
    g.recruitmentTargets = targets.get(g.id);
    g.players = players.get(g.id) ?? [];
    g.emailInvites = invites.get(g.id) ?? [];
    g.move = moves.get(g.id) ?? null;
    g.rollCall = rollCalls.get(g.id) ?? null;
  }
  for (const g of playing) {
    g.mine = places.get(g.id) ?? null;
    if (g.mine?.status === "accepted") g.move = moves.get(g.id) ?? null;
    if (g.mine?.status === "invited" || g.mine?.status === "left" || g.mine?.status === "accepted") g.rollCall = rollCalls.get(g.id) ?? null;
  }
  return { hosting, playing };
}

// ------------------------------------------------------------ over the booking's players (B151)

/**
 * A game on a court priced per player whose places, as stored, are more than its booking's players beyond the host: one
 * opened before B151. SQL over `g`, `b` and `c` as in GAME_SELECT.
 */
const OVER_CAP_SQL = "c.per_player = 1 AND c.capacity <= 1 AND g.spots > GREATEST(b.players - 1, 0)";

/** For the host's own games: those over their booking's players, with the places stored, the players booked and how many are in. */
async function overCapOf(gameIds: number[]): Promise<Map<number, NonNullable<OpenGame["overCap"]>>> {
  const out = new Map<number, NonNullable<OpenGame["overCap"]>>();
  if (gameIds.length === 0) return out;
  const rows = (await getDb()
    .prepare(
      `SELECT g.id, g.spots, b.players,
              1 + (SELECT COUNT(*)::int FROM open_game_players p WHERE p.game_id = g.id AND p.status IN ('accepted', 'offered')) + ${pairHeld("g.id")} AS in_game
         FROM open_games g JOIN bookings b ON b.id = g.booking_id JOIN courts c ON c.id = b.court_id
        WHERE g.id = ANY(?::int[]) AND ${OVER_CAP_SQL}`
    )
    .all(gameIds)) as { id: number; spots: number; players: number; in_game: number }[];
  for (const r of rows) out.set(Number(r.id), { places: Number(r.spots), booked: Number(r.players), inGame: Number(r.in_game) });
  return out;
}

/**
 * Games still to come at these venues (all, for null) that are over their booking's players (B151): for staff's needs
 * attention, so they know a booking has a game with more places than it was priced for. Nothing is changed or charged,
 * and nobody is named but the booking's own code and the counts. At most `limit`, soonest first.
 */
export async function overCapGames(venueIds: number[] | null, limit = 20): Promise<
  { gameId: number; bookingCode: string; venueId: number; venueName: string; courtName: string; date: string; startMin: number; places: number; booked: number; inGame: number }[]
> {
  const rows = (await getDb()
    .prepare(
      `SELECT g.id, b.code, v.id AS venue_id, v.name AS venue_name, c.name AS court_name, b.date, b.start_min, g.spots, b.players,
              1 + (SELECT COUNT(*)::int FROM open_game_players p WHERE p.game_id = g.id AND p.status IN ('accepted', 'offered')) + ${pairHeld("g.id")} AS in_game
         FROM open_games g JOIN bookings b ON b.id = g.booking_id JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
        WHERE ${OVER_CAP_SQL} AND g.status IN ('open', 'closed') AND b.status = 'confirmed' AND b.date >= ?
          ${venueIds === null ? "" : "AND v.id = ANY(?::int[])"}
        ORDER BY b.date, b.start_min, g.id LIMIT ?`
    )
    .all(...(venueIds === null ? [todayISO(), limit] : [todayISO(), venueIds, limit]))) as {
    id: number; code: string; venue_id: number; venue_name: string; court_name: string; date: string; start_min: number; spots: number; players: number; in_game: number;
  }[];
  return rows.map((r) => ({
    gameId: Number(r.id),
    bookingCode: r.code,
    venueId: Number(r.venue_id),
    venueName: r.venue_name,
    courtName: r.court_name,
    date: r.date,
    startMin: Number(r.start_min),
    places: Number(r.spots),
    booked: Number(r.players),
    inGame: Number(r.in_game),
  }));
}

/**
 * The host putting right a game opened before B151 with more places than its booking's players: its places set to the
 * booking's players beyond the host, under the game's row lock. Refused, and nothing changed, where more are already in
 * it or hold a place than that (nobody is ever taken out, and nothing is charged), where it already fits, or where the
 * booking is for the host alone. The booking itself is never changed: no workflow raises the players a booking was
 * priced for, so the cap is kept (docs/features/matchmaking.md#how-many-a-game-looks-for).
 */
export async function fitGameToBooking(hostId: number, gameId: number): Promise<GameResult> {
  const game = await gameById(gameId);
  if (!game || game.hostId !== hostId) return { ok: false, error: "Not found.", status: 404 };
  if (game.status === "cancelled") return { ok: false, error: "That game is already called off." };
  if (isPastSlot(game.date, game.startHour, game.timeZone)) return { ok: false, error: "That game has started." };
  const db = getDb();
  const refused = await withTransaction(async (): Promise<Extract<GameResult, { ok: false }> | null> => {
    const places = await lockPlaces(gameId);
    if (!places || places.status === "cancelled") return { ok: false, error: "That game is already called off." };
    const row = (await db
      .prepare(
        `SELECT g.spots, b.players, c.capacity, c.per_player, (${OVER_CAP_SQL}) AS over
           FROM open_games g JOIN bookings b ON b.id = g.booking_id JOIN courts c ON c.id = b.court_id WHERE g.id = ?`
      )
      .get(gameId)) as { spots: number; players: number; capacity: number; per_player: number; over: boolean };
    if (!row.over) return { ok: false, error: "Its places already fit your booking.", code: "GAME_FITS", status: 409 };
    const most = Math.max(Number(row.players) - 1, 0);
    if (most < 1) return oneOnlyRefusal(row);
    if (places.taken > most)
      return {
        ok: false,
        error: `${places.taken} players are in or hold a place, more than the ${most} your booking is for besides you: nobody is taken out, and the game takes nobody more.`,
        code: "GAME_OVER_BOOKED",
        status: 409,
        vars: { n: places.taken, most },
      };
    await db.prepare("UPDATE open_games SET spots = ? WHERE id = ?").run(most, gameId);
    return null;
  });
  if (refused) return refused;
  return { ok: true, game: (await gameById(gameId))! };
}

// ------------------------------------------------------------ organising again

/**
 * What a new game takes from one its host organises again (docs/features/matchmaking.md#organise-again): its settings
 * only. Never its price, share, payments, pass uses, players, invitations, attendance or results; the places are those
 * it looks for now (B151), and the share is worked out afresh from the new booking's own price.
 */
export interface AgainSettings {
  gameId: number;
  sport: Sport;
  venueName: string;
  date: string;
  spots: number;
  level: Level | null;
  intensity: Intensity;
  autoAccept: boolean;
  waitlist: boolean;
  visibility: Visibility;
  who: Who;
  adultsOnly: boolean;
  note: string | null;
  title: string | null;
  format: GameFormat | null;
  equipment: GameKit[];
  /** Players who were in it at the end and not marked as not coming: how many could be asked again, never who. */
  players: number;
}

/** The old game's settings for its host, to fill the form for a new one; null if it is not theirs. */
export async function againSettings(hostId: number, gameId: number): Promise<AgainSettings | null> {
  const g = await gameById(gameId);
  if (!g || g.hostId !== hostId) return null;
  const n = (await getDb()
    .prepare("SELECT COUNT(*)::int AS n FROM open_game_players WHERE game_id = ? AND status = 'accepted' AND no_show = 0")
    .get(gameId)) as { n: number };
  return {
    gameId: g.id,
    sport: g.sport,
    venueName: g.venueName,
    date: g.date,
    spots: g.spots,
    level: g.level,
    intensity: g.intensity,
    autoAccept: g.autoAccept,
    waitlist: g.waitlist,
    visibility: g.visibility,
    who: g.who,
    adultsOnly: g.adultsOnly,
    note: g.note,
    title: g.title ?? null,
    format: g.format ?? null,
    equipment: g.equipment ?? [],
    players: Number(n.n),
  };
}

/**
 * Where *Organise again* takes the host: the old game's booking booked again (lib/store.ts `bookAgainLink`: the same
 * court and time on the next day they are free, the same weekday first, else another court of the sport, else the venue),
 * with as many players or places as it had where the court counts them, `host=1` so the confirmation leads on to opening
 * the game, and `again` naming the old game so the form is filled from it. Only a link: the venue page quotes the price
 * afresh and nothing is booked until the host books it. Null where the game is not theirs or its court is gone.
 */
export async function organiseAgainLink(hostId: number, gameId: number): Promise<string | null> {
  const g = await gameById(gameId);
  if (!g || g.hostId !== hostId) return null;
  const { bookAgainLink } = await import("./store");
  const base = await bookAgainLink(g.bookingCode);
  if (!base) return null;
  const b = (await getDb()
    .prepare("SELECT b.players, c.capacity, c.per_player FROM bookings b JOIN courts c ON c.id = b.court_id WHERE b.id = ?")
    .get(g.bookingId)) as { players: number; capacity: number; per_player: number } | undefined;
  const counted = b && (b.capacity > 1 || b.per_player === 1) && Number(b.players) > 1;
  return `${base}${base.includes("?") ? "&" : "?"}${counted ? `places=${Number(b!.players)}&` : ""}host=1&again=${g.id}`;
}

/**
 * Invite the players of an old game to the new one its host has just opened, once the host has asked for it: those in it
 * at the end and not marked as not coming, each through `invitePlayer`, so every rule an invitation has holds as it
 * stands now (blocks either way, who takes invitations, a child only through a group both agreed to, adults only, the
 * daily limit and the invitations a game may have waiting), and the new game's rule on who may join. Those who cannot be
 * invited are passed over without saying who or why; the number invited is all that is said.
 */
export async function invitePrevious(hostId: number, fromGameId: number, toGameId: number, opts: { weeklyFirst?: boolean } = {}): Promise<{ ok: true; invited: number } | { ok: false; error: string; status: number }> {
  const [from, to] = await Promise.all([gameById(fromGameId), gameById(toGameId)]);
  if (!from || !to || from.id === to.id || from.hostId !== hostId || to.hostId !== hostId) return { ok: false, error: "Not found.", status: 404 };
  if (opts.weeklyFirst && (to.seriesId === null || !isPastSlot(from.date, from.startHour, from.timeZone))) return { ok: false, error: "Not found.", status: 404 };
  const rows = (await getDb()
    .prepare("SELECT user_id FROM open_game_players WHERE game_id = ? AND status = 'accepted' AND no_show = 0 ORDER BY id")
    .all(fromGameId)) as { user_id: number }[];
  let invited = 0;
  for (const p of rows) {
    if (await whoRefusal(p.user_id, to.who)) continue;
    const sent = await invitePlayer(hostId, to.id, p.user_id, { weeklyAgain: opts.weeklyFirst });
    if (sent.ok) invited++;
    else if (sent.status === 429) break;
  }
  return { ok: true, invited };
}

// ------------------------------------------------------------ money

/**
 * A player who paid their share and is no longer playing — they left, were
 * removed, or the booking went — is owed it back (and the extras they added
 * for themselves, lib/addon-purchases.ts), by the venue, like any
 * online payment for something that did not happen. The amount owed back.
 *
 * Where the game goes on without them, their share comes off what the booking
 * has had paid towards it, so the host owes it again: the venue is not out of
 * pocket for a share it handed back. A booking that shares alone had paid
 * for is unpaid again, unless the host paid for it too.
 */
async function shareOwedBack(playerId: number, bookingGone = false): Promise<number> {
  const db = getDb();
  // Extras they added for themselves go with their place, in full (lib/addon-purchases.ts); the booking gone, they go with it.
  if (!bookingGone) await (await import("./addon-purchases")).playerLeftGame(playerId);
  // refund_due is cumulative, including money already returned. Only its
  // increase can reduce the booking's counted shares again.
  const repaid = (await db
    .prepare(
      `SELECT id, amount::float AS amount, refund_due::float AS refund_due
         FROM online_payments
        WHERE game_player_id = ? AND purpose = 'share' AND status = 'paid' AND refund_due < amount
        ORDER BY id FOR UPDATE`
    )
    .all(playerId)) as { id: number; amount: number; refund_due: number }[];
  let cents = 0;
  for (const r of repaid) {
    const additional = Math.max(0, Math.round(Number(r.amount) * 100) - Math.round(Number(r.refund_due) * 100));
    if (additional === 0) continue;
    await db.prepare("UPDATE online_payments SET refund_due = amount WHERE id = ?").run(r.id);
    cents += additional;
  }
  const total = cents / 100;
  if (total <= 0 || bookingGone) return total;
  const place = (await db
    .prepare("SELECT g.booking_id FROM open_game_players p JOIN open_games g ON g.id = p.game_id WHERE p.id = ?")
    .get(playerId)) as { booking_id: number } | undefined;
  await db.prepare("UPDATE open_game_players SET paid_at = NULL WHERE id = ?").run(playerId);
  if (place) await unpayShare(place.booking_id, total);
  return total;
}

/**
 * A share paid towards a booking (a game player's, a friend's in a split) no
 * longer counts: the booking owes it again, and one that shares alone had paid
 * for is unpaid again.
 *
 * One the booker had paid the rest of, online or at the counter, is short by
 * the share, and the booker owes just that (M33: one rule whichever way they
 * paid). What they paid becomes a part paid, as a deposit is: on a receipt of
 * its own, dated when it was paid so it stays in that period (and in that
 * day's cash-up, with who took it), and counted towards the booking, which is
 * unpaid for the share. A counter part is given back at the counter with the
 * booking if it is cancelled (lib/counter-refunds.ts `counterMoney`). Paid
 * with credit, with a pass or on a company account, the booking stays paid
 * (known limitation M46).
 */
export async function unpayShare(bookingId: number, amount: number): Promise<void> {
  const db = getDb();
  const before = (await db
    .prepare(
      `SELECT b.code, b.user_id, b.name, b.phone, b.payment_status, b.paid_via, b.paid_at, b.paid_by, b.paid_by_name, b.account_id,
              b.total_price::float AS total_price, b.shares_paid::float AS shares_paid, c.venue_id
         FROM bookings b JOIN courts c ON c.id = b.court_id WHERE b.id = ?`
    )
    .get(bookingId)) as
    | { code: string; user_id: number | null; name: string; phone: string; payment_status: string; paid_via: string | null;
        paid_at: string | null; paid_by: number | null; paid_by_name: string | null; account_id: number | null; total_price: number;
        shares_paid: number; venue_id: number }
    | undefined;
  if (!before) return;
  const sharesNow = Math.max(0, Math.round((before.shares_paid - amount) * 100) / 100);
  const atCounter =
    before.payment_status === "paid" && before.account_id === null && (before.paid_via === null || (COUNTER_METHODS as readonly string[]).includes(before.paid_via));
  if (atCounter && sharesNow < before.total_price) {
    await keepCounterPart(bookingId, before, sharesNow);
    return;
  }
  await db.prepare("UPDATE bookings SET shares_paid = ? WHERE id = ?").run(sharesNow, bookingId);
  if (before.payment_status !== "paid" || before.paid_via !== "online" || sharesNow >= before.total_price) return;

  const parts = (await db
    .prepare(
      `SELECT op.id, pb.amount::float AS amount FROM online_payment_bookings pb JOIN online_payments op ON op.id = pb.payment_id
        WHERE pb.booking_id = ? AND op.status = 'paid' AND op.deposit = 0 AND op.purpose = 'booking'
          AND NOT EXISTS (SELECT 1 FROM receipts r WHERE r.source = 'booking-part:' || pb.booking_id || ':' || op.id)
        ORDER BY op.id`
    )
    .all(bookingId)) as { id: number; amount: number | null }[];
  // A page made before what it billed was recorded asked for what was due then.
  const paid = parts.map((p) => ({ id: p.id, amount: p.amount === null ? before.total_price - before.shares_paid : Number(p.amount) }));
  const part = Math.round(paid.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;
  await db
    .prepare(
      `UPDATE bookings SET payment_status = 'unpaid', paid_at = NULL, paid_via = NULL,
              shares_paid = shares_paid + ?, deposit_paid = deposit_paid + ? WHERE id = ?`
    )
    .run(part, part, bookingId);
  const { issueReceipt, saidLine } = await import("./documents");
  const { said } = await import("./staff-text");
  const issuedAt = before.paid_at ? before.paid_at.replace("T", " ").slice(0, 19) : null;
  for (const p of paid)
    await issueReceipt({
      source: `booking-part:${bookingId}:${p.id}`,
      venueId: before.venue_id,
      userId: before.user_id,
      name: before.name,
      phone: before.phone,
      lines: [saidLine(said("srv.line.paidTowards", { code: before.code }), Math.round(p.amount * 100) / 100)],
      paidVia: "online",
      taxable: true,
      issuedAt,
    });
}

/**
 * `unpayShare` on a booking whose rest the booker paid at the counter: what they paid there (the booking's own receipt as it
 * stood, written down as a receipt of its own while the booking is still paid, dated when it was paid and kept with who
 * took it) becomes the booking's counter part, counted towards it; the booking is unpaid for the share handed back. The
 * receipt is written before the row changes, so it is the receipt the booker was given.
 */
async function keepCounterPart(
  bookingId: number,
  before: { payment_status: string; paid_via: string | null; paid_at: string | null; paid_by: number | null; paid_by_name: string | null;
    total_price: number; shares_paid: number },
  sharesNow: number
): Promise<void> {
  const db = getDb();
  const part = Math.max(0, Math.round((before.total_price - before.shares_paid) * 100) / 100);
  if (part > 0) {
    const { n } = (await db
      .prepare("SELECT COUNT(*)::int AS n FROM receipts WHERE kind = 'receipt' AND source LIKE ?")
      .get(`booking-part:${bookingId}:counter-%`)) as { n: number };
    const source = `booking-part:${bookingId}:counter-${Number(n) + 1}`;
    const { keepBookingReceipt } = await import("./documents");
    if (await keepBookingReceipt(bookingId, source, before.paid_at))
      await db.prepare("UPDATE receipts SET staff_id = ?, staff_name = ? WHERE source = ?").run(before.paid_by, before.paid_by_name, source);
  }
  const reopen = `UPDATE bookings SET payment_status = 'unpaid', paid_at = NULL, paid_via = NULL, paid_by = NULL, paid_by_name = NULL, shares_paid = ?`;
  if (part <= 0) {
    await db.prepare(`${reopen} WHERE id = ?`).run(sharesNow, bookingId);
    return;
  }
  // One method while every part was taken the same way; none said once they differ. When the first was taken, kept.
  await db
    .prepare(
      `${reopen},
              counter_part_via = CASE WHEN counter_part = 0 OR counter_part_via IS NOT DISTINCT FROM ?::text THEN ?::text ELSE NULL END,
              counter_part_at = COALESCE(counter_part_at, ?::text),
              counter_part = counter_part + ?
        WHERE id = ?`
    )
    .run(Math.round((sharesNow + part) * 100) / 100, before.paid_via, before.paid_via, before.paid_at, part, bookingId);
}

/**
 * What cancelling a booking would do to its open game, said before the customer confirms (lib/counter-refunds.ts
 * `previewCustomerCancel`): the game still on it, and how many of its players `bookingCancelled` would tell (all in it or
 * waiting, not those only invited). Null where there is no game on it, or it is already called off. Writes nothing.
 */
export async function gameCalledOffBy(bookingId: number): Promise<{ id: number; told: number } | null> {
  const row = (await getDb()
    .prepare(
      `SELECT g.id, (SELECT COUNT(*)::int FROM open_game_players p WHERE p.game_id = g.id AND p.status IN (${ACTIVE_SQL}) AND p.status <> 'invited') AS told
         FROM open_games g WHERE g.booking_id = ? AND g.status <> 'cancelled' ORDER BY g.id DESC LIMIT 1`
    )
    .get(bookingId)) as { id: number; told: number } | undefined;
  return row ? { id: Number(row.id), told: Number(row.told) } : null;
}

/**
 * The booking under a game was cancelled: the game goes, everybody in it
 * hears, and any share paid is owed back. Called wherever a booking is.
 */
export async function bookingCancelled(bookingId: number): Promise<void> {
  const db = getDb();
  const game = (await db
    .prepare("UPDATE open_games SET status = 'cancelled' WHERE booking_id = ? AND status <> 'cancelled' RETURNING id")
    .get(bookingId)) as { id: number } | undefined;
  if (!game) return;
  await (await import("./game-moves")).endMove(game.id, "withdrawn", "The booking was cancelled.", { quiet: true });
  const players = (await db
    .prepare(`SELECT id, user_id, status FROM open_game_players WHERE game_id = ? AND status IN (${ACTIVE_SQL})`)
    .all(game.id)) as { id: number; user_id: number; status: PlayerStatus }[];
  const details = await gameById(game.id);
  for (const p of players) {
    await shareOwedBack(p.id, true);
    if (details && p.status !== "invited") await tellPlayer(p.user_id, details, "cancelled");
  }
}

/**
 * Somebody closing their account: out of every game still to come that they
 * asked to join, are in, are invited to or waiting for, with any share they
 * paid owed back, its host told, and a place freed passed on. Their own games
 * go with the bookings under them.
 */
export async function forgetPlayer(userId: number): Promise<void> {
  const rows = (await getDb()
    .prepare(
      `SELECT p.id, p.status, g.id AS game_id FROM open_game_players p
         JOIN open_games g ON g.id = p.game_id JOIN bookings b ON b.id = g.booking_id
        WHERE p.user_id = ? AND p.status IN (${ACTIVE_SQL}) AND b.date >= ?`
    )
    .all(userId, todayISO())) as { id: number; status: PlayerStatus; game_id: number }[];
  for (const r of rows) {
    const game = await gameById(r.game_id);
    await withTransaction(async () => {
      if (game) await lockPlaces(game.id);
      await getDb().prepare("UPDATE open_game_players SET status = 'left', expires_at = NULL WHERE id = ?").run(r.id);
      await answeredByLeaving(r.id);
      if (game) await endPairInvitation(r.id, game);
      await shareOwedBack(r.id);
      if (game && r.status === "accepted") await tellHost(game, "left");
      if (game && (r.status === "accepted" || r.status === "offered") && !isPastSlot(game.date, game.startHour, game.timeZone)) await fillPlaces(game);
    });
    if (game) await (await import("./game-moves")).settleMove(game.id);
  }
}

/**
 * A game's booking moved while nobody was in it yet (or its players agreed):
 * whoever asked, was invited, is waiting or holds a place hears the new time,
 * and an invitation or held place lasts no later than the new start.
 */
export async function gameTimeChanged(gameId: number): Promise<void> {
  const db = getDb();
  const game = await withTransaction(async () => {
    await lockPlaces(gameId);
    const current = await gameById(gameId);
    if (!current || current.status === "cancelled") return null;
    const start = slotStartsAt(current.date, current.startHour, current.timeZone).toISOString().slice(0, 19).replace("T", " ");
    await db
      .prepare("UPDATE open_game_players SET expires_at = ? WHERE game_id = ? AND status IN ('invited', 'offered') AND expires_at > ?")
      .run(start, gameId, start);
    await db.prepare("UPDATE open_game_players SET share_payment_deadline = LEAST(share_payment_deadline, ?::timestamptz) WHERE game_id = ? AND status = 'accepted' AND share_payment_deadline IS NOT NULL")
      .run(slotStartsAt(current.date, current.startHour, current.timeZone).toISOString(), gameId);
    // B176: carry active pair invitations to the new start, without restarting their original
    // 24-hour window or resurrecting an expired, withdrawn or already used invitation.
    await db.prepare(
      `UPDATE player_invitations SET expires_at = LEAST(?, datetime(created_at, '+${PAIR_HOLD_HOURS} hours'))
         WHERE game_id = ? AND pair_player_id IS NOT NULL AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now')`
    ).run(start, gameId);
    // Ordinary emailed invitations never outlast the new start either, but are not extended.
    await db.prepare(
      "UPDATE player_invitations SET expires_at = ? WHERE game_id = ? AND pair_player_id IS NULL AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > ?"
    ).run(start, gameId, start);
    await fillPlaces(current);
    return current;
  });
  if (!game) return;
  const people = (await db
    .prepare("SELECT id, user_id FROM open_game_players WHERE game_id = ? AND status IN ('invited', 'requested', 'waitlisted', 'offered')")
    .all(gameId)) as { id: number; user_id: number }[];
  for (const p of people) await tellPlayer(p.user_id, game, "moved", { dedupeKey: `game-moved:${p.id}:${game.date}:${game.startHour}` });
}

/** How long before its game a player is reminded. */
export const REMIND_HOURS = 24;

/**
 * The day before a game: a reminder to each player in it, by email (its host
 * has the booking's own reminder). Not to somebody who joined within the
 * last day before it, nor for a game called off. Once per player for each
 * time the game is at, so a game that moved is reminded of at its new time;
 * keyed, so a run on two servers sends one.
 */
export async function remindPlayers(now = new Date()): Promise<number> {
  // Wide enough for a venue anywhere on the clock; each game is then held to its own zone.
  const from = new Date(now.getTime() - 24 * 3_600_000).toISOString().slice(0, 10);
  const to = new Date(now.getTime() + 48 * 3_600_000).toISOString().slice(0, 10);
  const db = getDb();
  const rows = (await db
    .prepare(
      `SELECT p.id, p.user_id, p.paid_at, p.created_at, p.decided_at, g.id AS game_id
         FROM open_game_players p JOIN open_games g ON g.id = p.game_id JOIN bookings b ON b.id = g.booking_id
        WHERE p.status = 'accepted' AND g.status <> 'cancelled' AND b.status = 'confirmed' AND b.demo = 0
          AND b.date >= ? AND b.date <= ?
        ORDER BY g.id, p.id`
    )
    .all(from, to)) as { id: number; user_id: number; paid_at: string | null; created_at: string; decided_at: string | null; game_id: number }[];
  const games = new Map<number, OpenGame | null>();
  let sent = 0;
  for (const r of rows) {
    if (!games.has(r.game_id)) games.set(r.game_id, await gameById(r.game_id));
    const game = games.get(r.game_id);
    if (!game) continue;
    const start = slotStartsAt(game.date, game.startHour, game.timeZone).getTime();
    if (start <= now.getTime() || start - now.getTime() > REMIND_HOURS * 3_600_000) continue;
    // In since well before: somebody who joined this afternoon for tonight does not need reminding.
    const joined = Date.parse(`${(r.decided_at ?? r.created_at).replace(" ", "T")}Z`);
    if (Number.isFinite(joined) && start - joined < REMIND_HOURS * 3_600_000) continue;
    const key = `game-reminder:${r.id}:${game.date}:${Math.round(game.startHour * 60)}`;
    if (await db.prepare("SELECT 1 AS n FROM messages WHERE dedupe_key = ?").get(key)) continue;
    const share: Written = (tr) =>
      game.share <= 0
        ? ""
        : r.paid_at !== null
          ? tr("mail.game.sharePaid")
          : game.courtPaid
            ? tr("mail.game.courtPaid")
            : tr(game.payOnline ? "mail.game.shareDueOnline" : "mail.game.shareDueVenue", { share: money(game.share.toFixed(2)) });
    await emailUser(
      r.user_id,
      game.venueId,
      (tr) => tr("mail.game.reminder.s", { venue: game.venueName, when: when(game, tr.locale) }),
      (tr) =>
        sentences(
          tr,
          tr("mail.game.reminder.b", { host: game.hostName, court: game.courtName, venue: game.venueName, when: when(game, tr.locale) }),
          share(tr),
          tr("mail.game.reminder.leave")
        ),
      key,
      `/games?game=${game.id}`
    );
    sent++;
  }
  return sent;
}

// ------------------------------------------------------------ telling people

/** A game's date in words, as a booking's email writes it, and its hours, in the reader's language (B299). */
const when = (g: OpenGame, locale = "en") => `${shortDate(g.date, locale, true)} ${formatHour(g.startHour, locale)}–${formatHour(g.endHour, locale)}`;

async function emailUser(userId: number, venueId: number, subject: Written, body: Written, dedupeKey?: string, link = "/games"): Promise<void> {
  await emailPlayer({ venueId, userId, subject, body, link: `${baseUrl()}${link}`, dedupeKey });
}

/** What tells a player they are out of a game, or that it is off: their email leads to the list of games, not to it. */
const GONE_FROM_GAME: string[] = ["declined", "removed", "cancelled", "calledOff", "pairWithdrawn"];

/** An email to a player about a game, in their language. */
async function tellPlayer(
  userId: number,
  g: OpenGame,
  what: "accepted" | "declined" | "removed" | "cancelled" | "calledOff" | "offered" | "invited" | "moved" | "nudged" | "shareChanged" | "pairWithdrawn",
  opts: { by?: string; dedupeKey?: string; rollCallGroup?: string; wasShare?: number } = {}
): Promise<void> {
  const at = (tr: T) => ({ venue: g.venueName, when: when(g, tr.locale) });
  const game = (tr: T) => tr("mail.game.where", { court: g.courtName, venue: g.venueName, when: when(g, tr.locale) });
  const share = money(g.share.toFixed(2));
  const by = opts.by ?? g.hostName;
  const lines: Record<typeof what, [Written, Written]> = {
    accepted: [
      (tr) => tr("mail.game.accepted.s", at(tr)),
      (tr) =>
        sentences(
          tr,
          tr("mail.game.accepted.b", { host: g.hostName, game: game(tr), code: g.bookingCode }),
          g.share > 0 && (g.courtPaid ? tr("mail.game.courtPaid") : tr(g.payOnline ? "mail.game.shareOnline" : "mail.game.shareVenue", { share }))
        ) +
        // Its calendar entry (signed out: signing in, then the game's card) and the venue's *Getting here* (B300).
        tr("mail.game.accepted.calendar", {
          calendar: `${baseUrl()}/api/games/${g.id}/calendar?format=ics`,
          directions: `${baseUrl()}/venue/${g.venueId}#getting-here`,
        }),
    ],
    declined: [(tr) => tr("mail.game.declined.s", at(tr)), (tr) => tr("mail.game.declined.b", { host: g.hostName, game: game(tr) })],
    removed: [(tr) => tr("mail.game.removed.s", at(tr)), (tr) => sentences(tr, tr("mail.game.removed.b", { host: g.hostName, game: game(tr) }), tr("mail.refundShare"))],
    cancelled: [(tr) => tr("mail.game.calledOff.s", at(tr)), (tr) => sentences(tr, tr("mail.game.cancelled.b", { host: g.hostName, game: game(tr) }), tr("mail.refundShare"))],
    calledOff: [(tr) => tr("mail.game.calledOff.s", at(tr)), (tr) => sentences(tr, tr("mail.game.calledOff.b", { host: g.hostName, game: game(tr) }), tr("mail.refundShare"))],
    offered: [(tr) => tr("mail.game.offered.s", at(tr)), (tr) => tr("mail.game.offered.b", { host: g.hostName, game: game(tr), hours: OFFER_MINUTES / 60 })],
    moved: [(tr) => tr("mail.game.moved.s", at(tr)), (tr) => tr("mail.game.moved.b", { host: g.hostName, game: game(tr) })],
    // The friend who asked them to join with them withdrew the request made for the two of them (joinWithFriend).
    pairWithdrawn: [(tr) => tr("mail.game.pairWithdrawn.s", at(tr)), (tr) => tr("mail.game.pairWithdrawn.b", { by, game: game(tr) })],
    // A roll call's one reminder, to a member who has not answered (lib/roll-call.ts nudgeRollCall).
    nudged: [
      (tr) => tr("mail.game.nudge.s", { host: g.hostName, ...at(tr) }),
      (tr) => tr("mail.game.nudge.b", { host: g.hostName, group: opts.rollCallGroup ?? "", game: game(tr) }),
    ],
    shareChanged: [
      (tr) => tr("mail.game.shareChanged.s", at(tr)),
      (tr) =>
        sentences(
          tr,
          tr("mail.game.shareChanged.b", { host: g.hostName, game: game(tr), share, was: money((opts.wasShare ?? 0).toFixed(2)) }),
          tr("mail.game.shareChanged.leave")
        ),
    ],
    invited: [
      (tr) => tr("mail.game.invited.s", { by, ...at(tr) }),
      (tr) =>
        sentences(
          tr,
          tr("mail.game.invited.b", { by, host: g.hostName, game: game(tr) }),
          g.share > 0 && (g.courtPaid ? tr("mail.game.courtPaid") : tr("mail.game.eachShare", { share })),
          // A roll call's invitation stands until the game starts (ADR 0089), and its member is told whose roll call it is.
          opts.rollCallGroup !== undefined ? tr("mail.game.invited.askRollCall", { group: opts.rollCallGroup }) : tr("mail.game.invited.ask", { hours: INVITE_HOURS })
        ),
    ],
  };
  const [subject, body] = lines[what];
  // Whoever still has something to do in the game (answer, pay, take a place, keep it at a new time) is taken to its own
  // card; somebody no longer in it, or a game called off, to the list of games.
  await emailUser(userId, g.venueId, subject, body, opts.dedupeKey, GONE_FROM_GAME.includes(what) ? "/games" : `/games?game=${g.id}`);
}

/** A roll call's reminder to one member who has not answered it, once (keyed by `dedupeKey`). */
export async function remindToAnswer(userId: number, g: OpenGame, group: string, dedupeKey: string): Promise<void> {
  await tellPlayer(userId, g, "nudged", { rollCallGroup: group, dedupeKey });
}

/**
 * An email to a game's host, in their language. Somebody leaving is named (their first name, as the host's own game
 * shows it), with the place free again, any share they had paid owed back to them by the venue, and where to find
 * somebody else: the game's own card, with its suggested players and its link to share. Somebody asking to join
 * (`player`) is named the same way, with the level they gave for the game's sport, as their word (B299).
 */
async function tellHost(g: OpenGame, what: "asked" | "joined" | "left", opts: { name?: string; owed?: number; player?: number } = {}): Promise<void> {
  const at = (tr: T) => ({ venue: g.venueName, when: when(g, tr.locale) });
  if (what === "asked") {
    const who = (await getDb()
      .prepare("SELECT u.name, pl.level FROM users u LEFT JOIN player_levels pl ON pl.user_id = u.id AND pl.sport = ? WHERE u.id = ?")
      .get(g.sport, opts.player ?? 0)) as { name: string; level: Level | null } | undefined;
    const name = who ? firstName(who.name) : "";
    const level = who?.level ?? null;
    await emailUser(
      g.hostId,
      g.venueId,
      (tr) => tr("mail.game.asked.s", { name, ...at(tr) }),
      (tr) => sentences(tr, tr("mail.game.asked.b", { name, ...at(tr) }), level !== null && tr("mail.game.asked.level", { level: tr(`games.level.${level}`) })),
      undefined,
      `/games?game=${g.id}`
    );
    return;
  }
  if (what === "left" && opts.name) {
    const name = opts.name;
    await emailUser(
      g.hostId,
      g.venueId,
      (tr) => tr("mail.game.leftNamed.s", { name, ...at(tr) }),
      (tr) =>
        sentences(
          tr,
          tr("mail.game.leftNamed.b", { name, ...at(tr) }),
          (opts.owed ?? 0) > 0 && tr("mail.game.leftNamed.owed", { name, share: money((opts.owed ?? 0).toFixed(2)) }),
          tr("mail.game.leftNamed.find")
        ),
      undefined,
      `/games?game=${g.id}`
    );
    return;
  }
  await emailUser(g.hostId, g.venueId, (tr) => tr(`mail.game.${what}.s`, at(tr)), (tr) => tr(`mail.game.${what}.b`, at(tr)), undefined, `/games?game=${g.id}`);
}
