import { getDb, withTransaction } from "./db";
import { activity } from "./activity-registry";
import { hoursOf } from "./interval";
import { venueZoneOf } from "./zones";
import { listRule } from "./listing";
import { addDays, formatHour, isPastSlot, todayISO } from "./time";
import { baseUrl, emailPlayer, sentences, type Written } from "./outbox";
import { money } from "./region";
import type { T } from "./i18n";
import type { Booking, Sport } from "./types";
import { LEVELS, NOTE_CONTACT, type Level } from "./games";
import { contactDetail } from "./messages";
import { blockedBetween } from "./player-safety";
import { declaredAdult } from "./player-profiles";
import { shortAdultName } from "./short-name";
import { NAMES_PARTICIPANTS } from "./participants";
import { closeSplit, splitForOpponent, splitPath, type SplitBar } from "./splits";

/**
 * Finding an opposing team for a booked pitch ("cari lawan"; ADR 0091, docs/features/matchmaking.md#finding-an-opponent).
 *
 * The booker of a confirmed booking still to come, on a court of a team sport (the catalogue's `team` category: futsal,
 * football and the rest), marks it *Looking for an opponent*, under a team name they type, a level and an optional note
 * that carries no phone number or email. Other captains (declared adults, signed in, never across a block) find it on the
 * Play page by activity, area and date, or by its WhatsApp link, and ask with their own team name; the booker accepts one
 * (the others are told it was taken) or declines. Either side can withdraw before the start.
 *
 * Built on the open games' rules (ADR 0016): one row per booking, one row per captain per listing, every change under the
 * booking's and then the listing's row lock, so two acceptances at once make one match. Nothing here books a court: the
 * booking is the booker's in every case. Money is the booker's choice: *free to join*, or *they pay half the court*, which on
 * acceptance is the booking split two ways (lib/splits.ts, its own rules and lock), the opposing captain paying their half
 * online to the venue; withdrawing closes that split and puts a half already paid on the venue's refunds.
 *
 * After acceptance the two captains see each other's team name and first name and initial, and talk in a conversation of
 * their own (`opponent_match` in lib/message-contexts.ts), never by phone number. Rosters of players are not part of it.
 */

export const OPPONENT_MONEY = ["half", "free"] as const;
export type OpponentMoney = (typeof OPPONENT_MONEY)[number];
export type ListingStatus = "open" | "matched" | "withdrawn" | "cancelled";
export type RequestStatus = "requested" | "accepted" | "declined" | "taken" | "withdrawn" | "closed";

/** Bookings one account may list in a day, and teams it may ask in a day: plenty for a captain, too few to spam. */
export const LISTINGS_PER_DAY = 5;
export const REQUESTS_PER_DAY = 10;
export const TEAM_NAME_MIN = 2;
export const TEAM_NAME_MAX = 40;
export const NOTE_MAX = 300;
/** At most this many are listed at once. */
const LIST_ROWS = 100;

/** The refusals, each a code the customer is shown in their language (`err.OPP_*` in lib/i18n.ts). */
const REFUSALS = {
  OPP_ADULT: ["Finding an opponent is for players who have said they are 18 or over, in their playing profile.", 403],
  OPP_NOT_YOURS: ["That is not one of your bookings.", 404],
  OPP_FOR_OTHER: ["A booking for somebody you manage cannot look for an opponent.", 403],
  OPP_NOT_TEAM: ["Only a booking for a team sport can look for an opponent.", 409],
  OPP_BOOKING: ["Only a confirmed booking still to come can look for an opponent.", 409],
  OPP_GAME: ["This booking is an open game, so it cannot also look for an opponent.", 409],
  OPP_LISTED: ["This booking is already looking for an opponent.", 409],
  OPP_TEAM_NAME: ["Give your team a name of 2 to 40 characters.", 400],
  OPP_LEVEL: ["Unknown level.", 400],
  OPP_MONEY: ["Choose whether they pay half the court or join free.", 400],
  /** The same refusal as an open game's note (lib/games.ts `NOTE_CONTACT`). */
  NOTE_CONTACT: [NOTE_CONTACT, 400],
  OPP_LIST_LIMIT: ["You have listed a lot of bookings today. Please try again tomorrow.", 429],
  OPP_HALF_PAID: ["This booking is paid already, so there is no half for them to pay. Choose free to join.", 409],
  OPP_HALF_HELD: ["This venue holds a booking only until it is paid, so they cannot pay half. Pay it first, then choose free to join.", 409],
  OPP_HALF_NOTHING: ["This booking costs nothing, so there is no half for them to pay.", 409],
  OPP_HALF_OFFLINE: ["This venue does not take payment online, so they cannot pay half here. Choose free to join.", 409],
  OPP_HALF_SPLIT: ["This booking is split with friends already, so they cannot pay half. Choose free to join.", 409],
  OPP_NOT_FOUND: ["That booking is not looking for an opponent.", 404],
  OPP_OWN: ["That is your own booking.", 409],
  OPP_DECLINED: ["They said no to your team for this one.", 409],
  OPP_ASK_LIMIT: ["You have asked a lot of teams today. Please try again tomorrow.", 429],
  OPP_REQUEST_GONE: ["That request has been answered or withdrawn already.", 409],
  OPP_STARTED: ["The booking has started, so nothing can change now.", 409],
} as const;
export type OpponentRefusalCode = keyof typeof REFUSALS;
export type OpponentRefusal = { ok: false; error: string; code: OpponentRefusalCode; status: number };

function refuse(code: OpponentRefusalCode): OpponentRefusal {
  const [error, status] = REFUSALS[code];
  return { ok: false, error, code, status };
}

/** Each of the splits' own reasons, said in this workflow's words (lib/splits.ts `splitBar`). */
const HALF_REFUSAL: Record<SplitBar, OpponentRefusalCode> = {
  cancelled: "OPP_BOOKING",
  started: "OPP_BOOKING",
  paid: "OPP_HALF_PAID",
  held: "OPP_HALF_HELD",
  nothing: "OPP_HALF_NOTHING",
  offline: "OPP_HALF_OFFLINE",
  game: "OPP_GAME",
  opponent: "OPP_LISTED",
};

/** A listing as a captain looking for a match sees it: nothing about the booker until they are matched. */
export interface OpponentListing {
  id: number;
  sport: Sport;
  venueId: number;
  venueName: string;
  area: string | null;
  courtName: string;
  date: string;
  startHour: number;
  endHour: number;
  timeZone: string;
  teamName: string;
  level: Level | null;
  note: string | null;
  money: OpponentMoney;
  /** What the opposing captain pays where they pay half: half of what is left to pay on the booking, to the venue. */
  half: number | null;
  status: ListingStatus;
  /** The viewer's own request to play it, if any. */
  myRequest: { id: number; status: RequestStatus } | null;
}

/** A request as the booker sees it: the team's name, and the captain's first name and initial once they are matched. */
export interface OpponentRequestView {
  id: number;
  /** The captain's account, for blocking or reporting them (lib/player-safety.ts): the booker alone sees it. */
  userId: number;
  teamName: string;
  status: RequestStatus;
  createdAt: string;
  /** First name and initial: only for the request accepted (matched_at set). */
  captain: string | null;
}

/** The booker's own listing, on the booking it belongs to. */
export interface BookerListing extends OpponentListing {
  bookingCode: string;
  requests: OpponentRequestView[];
  /** The half asked of the opposing captain once matched: its share and whether it is paid. */
  share: { amount: number; paid: boolean } | null;
}

/** A captain's own request to play, with the booker's team and name once accepted. */
export interface MyOpponentRequest {
  id: number;
  status: RequestStatus;
  teamName: string;
  listing: OpponentListing;
  /** Once accepted: the booker's team name, first name and initial. */
  opponent: { teamName: string; captain: string; userId: number } | null;
  /** Once accepted where they pay half: what to pay, where, and whether it is paid. */
  share: { amount: number; path: string; paid: boolean } | null;
}

type Row = {
  id: number;
  booking_id: number;
  booker_id: number;
  booker_name: string;
  booking_code: string;
  team_name: string;
  level: Level | null;
  note: string | null;
  money: OpponentMoney;
  status: ListingStatus;
  split_id: number | null;
  sport: Sport;
  date: string;
  start_min: number;
  end_min: number;
  /** What is left to pay on the booking: its price less shares and parts paid towards it. */
  total: number;
  /** Once matched, the opposing captain's share as the split fixed it on acceptance. */
  split_share?: number | string | null;
  b_status: string;
  venue_id: number;
  venue_name: string;
  area: string | null;
  time_zone: string | null;
  lat: number | null;
  lng: number | null;
  court_name: string;
};

const COLUMNS = `l.id, l.booking_id, l.booker_id, u.name AS booker_name, b.code AS booking_code, l.team_name, l.level, l.note, l.money, l.status, l.split_id,
         b.sport, b.date, b.start_min, b.end_min, (b.total_price - b.shares_paid)::float AS total, b.status AS b_status,
         CASE WHEN l.status = 'matched' THEN (SELECT s.share FROM booking_splits s WHERE s.id = l.split_id)::float END AS split_share,
         v.id AS venue_id, v.name AS venue_name, v.area, v.time_zone, v.lat, v.lng, c.name AS court_name`;
const JOINS = `JOIN bookings b ON b.id = l.booking_id
    JOIN courts c ON c.id = b.court_id
    JOIN venues v ON v.id = c.venue_id
    JOIN users u ON u.id = l.booker_id`;
const SELECT = `SELECT ${COLUMNS} FROM opponent_listings l ${JOINS}`;

/** Half of what is left to pay on the booking, rounded down to the cent, as the split works it out (lib/splits.ts). */
const halfOf = (total: number) => Math.floor((Number(total) / 2) * 100) / 100;

/**
 * The half asked of the opposing team: once matched, the share the split fixed on acceptance, which never changes once
 * paid (B87: worked out again from what was left, a paid half read as half of the booker's own part); before, half of what is left.
 */
const halfFor = (r: Pick<Row, "total" | "split_share">) => (r.split_share !== null && r.split_share !== undefined ? Number(r.split_share) : halfOf(r.total));

function toListing(r: Row, myRequest: OpponentListing["myRequest"] = null): OpponentListing {
  return {
    id: r.id,
    sport: r.sport,
    venueId: r.venue_id,
    venueName: r.venue_name,
    area: r.area,
    courtName: r.court_name,
    date: r.date,
    startHour: hoursOf(r.start_min),
    endHour: hoursOf(r.end_min),
    timeZone: venueZoneOf(r),
    teamName: r.team_name,
    level: r.level,
    note: r.note,
    money: r.money,
    half: r.money === "half" ? halfFor(r) : null,
    status: r.status,
    myRequest,
  };
}

const started = (r: Pick<Row, "date" | "start_min" | "time_zone" | "lat" | "lng">) => isPastSlot(r.date, hoursOf(r.start_min), venueZoneOf(r));

/** Whether this activity is a team sport, as the catalogue says (its `team` category). */
export function isTeamSport(sport: string): boolean {
  return activity(sport).category === "team";
}

function teamNameOf(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  return name.length >= TEAM_NAME_MIN && name.length <= TEAM_NAME_MAX ? name : null;
}

// ------------------------------------------------------------------ the booker

export type ListResult = { ok: true; listing: BookerListing } | OpponentRefusal;

/**
 * The booker marks their booking *Looking for an opponent*. Refused, saying why, for anybody not a declared adult, a booking
 * that is not theirs, is for somebody they manage, is not a team sport's, is not confirmed or has started, is an open game,
 * or is listed already; with *they pay half*, wherever the splits' own rules would refuse splitting it.
 */
export async function listForOpponent(
  bookerId: number,
  input: { bookingCode: unknown; teamName: unknown; level?: unknown; note?: unknown; money: unknown }
): Promise<ListResult> {
  if ((await declaredAdult(bookerId)) !== true) return refuse("OPP_ADULT");
  const teamName = teamNameOf(input.teamName);
  if (!teamName) return refuse("OPP_TEAM_NAME");
  const level = input.level === undefined || input.level === null || input.level === "" ? null : input.level;
  if (level !== null && !(LEVELS as readonly unknown[]).includes(level)) return refuse("OPP_LEVEL");
  if (!(OPPONENT_MONEY as readonly unknown[]).includes(input.money)) return refuse("OPP_MONEY");
  const moneyChoice = input.money as OpponentMoney;
  const note = typeof input.note === "string" ? input.note.replace(/\r\n?/g, "\n").trim().slice(0, NOTE_MAX) || null : null;
  if (note && contactDetail(note)) return refuse("NOTE_CONTACT");
  if (typeof input.bookingCode !== "string" || !input.bookingCode.trim()) return refuse("OPP_NOT_YOURS");

  const db = getDb();
  const b = (await db
    .prepare(
      `SELECT b.id, b.user_id, b.court_id, b.code, b.status, b.class_id, b.sport, b.date, b.start_min, b.total_price::float AS total,
              b.payment_status, b.hold_until, v.time_zone, v.lat, v.lng, (${listRule()}) AS listed,
              CASE WHEN ${NAMES_PARTICIPANTS("b")} THEN 1 END AS participant_id
         FROM bookings b JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id WHERE UPPER(b.code) = UPPER(?)`
    )
    .get(input.bookingCode.trim())) as
    | {
        id: number; user_id: number | null; court_id: number; code: string; status: Booking["status"]; class_id: number | null; sport: Sport; date: string;
        start_min: number; total: number; payment_status: string; hold_until: string | null; time_zone: string | null; lat: number | null;
        lng: number | null; listed: boolean; participant_id: number | null;
      }
    | undefined;
  if (!b || b.user_id !== bookerId) return refuse("OPP_NOT_YOURS");
  if (b.participant_id !== null && b.participant_id !== undefined) return refuse("OPP_FOR_OTHER");
  if (b.class_id !== null || !isTeamSport(b.sport)) return refuse("OPP_NOT_TEAM");
  if (b.status !== "confirmed" || started(b) || !b.listed) return refuse("OPP_BOOKING");

  const done = await withTransaction(async (): Promise<OpponentRefusal | null> => {
    await db.prepare("SELECT 1 FROM bookings WHERE id = ? FOR UPDATE").get(b.id);
    if (await db.prepare("SELECT 1 FROM open_games WHERE booking_id = ? AND status <> 'cancelled'").get(b.id)) return refuse("OPP_GAME");
    const had = (await db.prepare("SELECT id, status FROM opponent_listings WHERE booking_id = ? FOR UPDATE").get(b.id)) as
      | { id: number; status: ListingStatus }
      | undefined;
    if (had && (had.status === "open" || had.status === "matched")) return refuse("OPP_LISTED");
    const today = (await db
      .prepare("SELECT COUNT(*)::int AS n FROM opponent_listings WHERE booker_id = ? AND listed_at >= datetime('now', '-1 day')")
      .get(bookerId)) as { n: number };
    if (today.n >= LISTINGS_PER_DAY) return refuse("OPP_LIST_LIMIT");
    if (moneyChoice === "half") {
      // The splits' own rules decide whether the booking can be halved; a split with friends already made is theirs.
      const { splitBar } = await import("./splits");
      const bar = await splitBar(
        {
          id: b.id, courtId: b.court_id, status: b.status, paymentStatus: b.payment_status as Booking["paymentStatus"], holdUntil: b.hold_until,
          totalPrice: Number(b.total), date: b.date, startHour: hoursOf(b.start_min),
        },
        { forOpponent: true }
      );
      if (bar) return refuse(HALF_REFUSAL[bar]);
      if (await db.prepare("SELECT 1 FROM booking_splits WHERE booking_id = ? AND closed_at IS NULL").get(b.id)) return refuse("OPP_HALF_SPLIT");
    }
    if (had) {
      // Listing again after a withdrawal opens the same row afresh; earlier requests stay as they ended.
      await db
        .prepare(
          `UPDATE opponent_listings SET team_name = ?, level = ?, note = ?, money = ?, status = 'open', split_id = NULL, listed_at = datetime('now'), closed_at = NULL
            WHERE id = ?`
        )
        .run(teamName, level, note, moneyChoice, had.id);
    } else {
      await db
        .prepare("INSERT INTO opponent_listings (booking_id, booker_id, team_name, level, note, money) VALUES (?, ?, ?, ?, ?, ?)")
        .run(b.id, bookerId, teamName, level, note, moneyChoice);
    }
    return null;
  });
  if (done) return done;
  return { ok: true, listing: (await bookerListingOf(bookerId, b.code))! };
}

/** The booker's listing on one of their bookings, with every request to play it; null when it has none (or is not theirs). */
export async function bookerListingOf(bookerId: number, bookingCode: string): Promise<BookerListing | null> {
  const db = getDb();
  const r = (await db.prepare(`${SELECT} WHERE UPPER(b.code) = UPPER(?) AND l.booker_id = ?`).get(bookingCode.trim(), bookerId)) as Row | undefined;
  if (!r) return null;
  return bookerView(r);
}

async function bookerView(r: Row): Promise<BookerListing> {
  const db = getDb();
  const requests = (await db
    .prepare(
      `SELECT q.id, q.requester_id, q.team_name, q.status, q.created_at, q.matched_at, u.name FROM opponent_requests q JOIN users u ON u.id = q.requester_id
        WHERE q.listing_id = ? ORDER BY q.created_at, q.id`
    )
    .all(r.id)) as { id: number; requester_id: number; team_name: string; status: RequestStatus; created_at: string; matched_at: string | null; name: string }[];
  return {
    ...toListing(r),
    bookingCode: r.booking_code,
    requests: requests.map((q) => ({
      id: q.id,
      userId: q.requester_id,
      teamName: q.team_name,
      status: q.status,
      createdAt: q.created_at,
      captain: q.status === "accepted" ? shortAdultName(q.name) : null,
    })),
    share: r.status === "matched" && r.split_id !== null ? await shareOf(r.split_id) : null,
  };
}

async function shareOf(splitId: number): Promise<{ amount: number; paid: boolean; token: string } | null> {
  const s = (await getDb().prepare("SELECT share, token, closed_at FROM booking_splits WHERE id = ?").get(splitId)) as
    | { share: number | string; token: string; closed_at: string | null }
    | undefined;
  if (!s || s.closed_at) return null;
  const paid = (await getDb()
    .prepare("SELECT 1 FROM online_payments WHERE split_id = ? AND purpose = 'split' AND status = 'paid' AND refund_due = 0")
    .get(splitId)) as unknown;
  return { amount: Number(s.share), paid: Boolean(paid), token: s.token };
}

/** Every listing of the booker's, for their own page (bookings still to come). */
export async function bookerListings(bookerId: number): Promise<BookerListing[]> {
  const rows = (await getDb()
    .prepare(`${SELECT} WHERE l.booker_id = ? AND l.status IN ('open', 'matched') AND b.date >= ? ORDER BY b.date, b.start_min, l.id`)
    .all(bookerId, addDays(todayISO(), -1))) as Row[];
  return Promise.all(rows.filter((r) => !started(r)).map(bookerView));
}

// ------------------------------------------------------------------ finding one

export interface OpponentFilter {
  sport?: string;
  area?: string;
  date?: string;
  venueIds?: number[];
}

/**
 * The listings a captain may see: open, on a confirmed booking still to come at a venue in public lists, its booker a
 * declared adult, never their own and never across a block either way. The viewer must be a declared adult themselves
 * (the caller asks `mayFind` first). By activity, area and date, soonest first.
 */
export async function findOpponents(viewerId: number, filter: OpponentFilter = {}): Promise<OpponentListing[]> {
  const today = todayISO();
  const clauses = [
    "l.status = 'open'",
    "b.status = 'confirmed'",
    listRule(filter.venueIds),
    "b.date >= ?",
    "l.booker_id <> ?",
    "EXISTS (SELECT 1 FROM player_profiles pp WHERE pp.user_id = l.booker_id AND pp.adult = 1)",
    "NOT EXISTS (SELECT 1 FROM player_blocks k WHERE (k.blocker_id = ? AND k.blocked_id = l.booker_id) OR (k.blocker_id = l.booker_id AND k.blocked_id = ?))",
  ];
  const params: (string | number)[] = [filter.date ?? addDays(today, -1), viewerId, viewerId, viewerId];
  if (filter.date) {
    clauses.push("b.date = ?");
    params.push(filter.date);
  }
  if (filter.sport) {
    clauses.push("b.sport = ?");
    params.push(filter.sport);
  }
  if (filter.area) {
    clauses.push("LOWER(v.area) = LOWER(?)");
    params.push(filter.area.trim());
  }
  if (filter.venueIds) {
    if (filter.venueIds.length === 0) return [];
    clauses.push(`v.id IN (${filter.venueIds.map(() => "?").join(",")})`);
    params.push(...filter.venueIds);
  }
  const rows = (await getDb()
    .prepare(`${SELECT} WHERE ${clauses.join(" AND ")} ORDER BY b.date, b.start_min, l.id LIMIT ${LIST_ROWS * 2}`)
    .all(...params)) as Row[];
  const live = rows.filter((r) => !started(r)).slice(0, LIST_ROWS);
  const mine = await myRequestsOn(viewerId, live.map((r) => r.id));
  return live.map((r) => toListing(r, mine.get(r.id) ?? null));
}

async function myRequestsOn(userId: number, listingIds: number[]): Promise<Map<number, { id: number; status: RequestStatus }>> {
  if (listingIds.length === 0) return new Map();
  const rows = (await getDb()
    .prepare(`SELECT id, listing_id, status FROM opponent_requests WHERE requester_id = ? AND listing_id IN (${listingIds.map(() => "?").join(",")})`)
    .all(userId, ...listingIds)) as { id: number; listing_id: number; status: RequestStatus }[];
  return new Map(rows.map((r) => [r.listing_id, { id: r.id, status: r.status }]));
}

/** Whether this account may find and ask opponents: a declared adult (their word, never verified). */
export async function mayFind(userId: number): Promise<boolean> {
  return (await declaredAdult(userId)) === true;
}

/**
 * One listing, by the link the booker shared: as `findOpponents` would show it to this viewer, or null (missing, closed,
 * started, theirs, or across a block: one answer). The booker gets their own view from `bookerListingOf`.
 */
export async function opponentListing(viewerId: number, listingId: number): Promise<OpponentListing | null> {
  if (!Number.isInteger(listingId) || listingId <= 0) return null;
  const r = (await getDb().prepare(`${SELECT} WHERE l.id = ? AND ${listRule()}`).get(listingId)) as Row | undefined;
  if (!r || r.booker_id === viewerId || r.status !== "open" || r.b_status !== "confirmed" || started(r)) return null;
  if ((await declaredAdult(r.booker_id)) !== true || (await blockedBetween(viewerId, r.booker_id))) return null;
  const mine = await myRequestsOn(viewerId, [r.id]);
  return toListing(r, mine.get(r.id) ?? null);
}

// ------------------------------------------------------------------ asking

export type AskResult = { ok: true; request: MyOpponentRequest } | OpponentRefusal;

/**
 * Another captain asks to play, with their own team's name. A declared adult, not the booker, not across a block either
 * way, the listing open and the booking still to come; one row per captain per listing (asking again while waiting changes
 * nothing; after being told no, refused). The booker is emailed.
 */
export async function askToPlay(requesterId: number, listingId: number, input: { teamName: unknown }): Promise<AskResult> {
  if ((await declaredAdult(requesterId)) !== true) return refuse("OPP_ADULT");
  const teamName = teamNameOf(input.teamName);
  if (!teamName) return refuse("OPP_TEAM_NAME");
  if (!Number.isInteger(listingId) || listingId <= 0) return refuse("OPP_NOT_FOUND");
  const db = getDb();
  const head = (await db.prepare("SELECT booking_id FROM opponent_listings WHERE id = ?").get(listingId)) as { booking_id: number } | undefined;
  if (!head) return refuse("OPP_NOT_FOUND");
  let told: Row | null = null;
  const result = await withTransaction(async (): Promise<OpponentRefusal | number> => {
    await db.prepare("SELECT 1 FROM bookings WHERE id = ? FOR UPDATE").get(head.booking_id);
    await db.prepare("SELECT 1 FROM opponent_listings WHERE id = ? FOR UPDATE").get(listingId);
    const r = (await db.prepare(`${SELECT} WHERE l.id = ?`).get(listingId)) as Row;
    if (r.booker_id === requesterId) return refuse("OPP_OWN");
    // Missing, closed, started or across a block: one answer, which says nothing of who blocked whom.
    if (r.status !== "open" || r.b_status !== "confirmed" || started(r)) return refuse("OPP_NOT_FOUND");
    if ((await declaredAdult(r.booker_id)) !== true || (await blockedBetween(requesterId, r.booker_id))) return refuse("OPP_NOT_FOUND");
    const had = (await db.prepare("SELECT id, status FROM opponent_requests WHERE listing_id = ? AND requester_id = ? FOR UPDATE").get(listingId, requesterId)) as
      | { id: number; status: RequestStatus }
      | undefined;
    if (had?.status === "requested" || had?.status === "accepted") return had.id;
    if (had?.status === "declined") return refuse("OPP_DECLINED");
    const today = (await db
      .prepare("SELECT COUNT(*)::int AS n FROM opponent_requests WHERE requester_id = ? AND updated_at >= datetime('now', '-1 day') AND status = 'requested'")
      .get(requesterId)) as { n: number };
    const made = (await db
      .prepare("SELECT COUNT(*)::int AS n FROM opponent_requests WHERE requester_id = ? AND created_at >= datetime('now', '-1 day')")
      .get(requesterId)) as { n: number };
    if (Math.max(today.n, made.n) >= REQUESTS_PER_DAY) return refuse("OPP_ASK_LIMIT");
    let id: number;
    if (had) {
      await db
        .prepare("UPDATE opponent_requests SET status = 'requested', team_name = ?, withdrawn_by = NULL, matched_at = NULL, updated_at = datetime('now') WHERE id = ?")
        .run(teamName, had.id);
      id = had.id;
    } else {
      const ins = (await db
        .prepare("INSERT INTO opponent_requests (listing_id, requester_id, team_name) VALUES (?, ?, ?) RETURNING id")
        .get(listingId, requesterId, teamName)) as { id: number };
      id = ins.id;
    }
    told = r;
    return id;
  });
  if (typeof result !== "number") return result;
  if (told) await tell((told as Row).booker_id, told, "asked", { team: teamName });
  return { ok: true, request: (await myRequest(requesterId, result))! };
}

// ------------------------------------------------------------------ answering, withdrawing

export type AnswerResult = { ok: true; listing: BookerListing } | OpponentRefusal;

async function requestAndListing(requestId: number): Promise<{ id: number; listing_id: number; booking_id: number; booker_id: number; requester_id: number } | undefined> {
  if (!Number.isInteger(requestId) || requestId <= 0) return undefined;
  return (await getDb()
    .prepare(
      `SELECT q.id, q.listing_id, l.booking_id, l.booker_id, q.requester_id FROM opponent_requests q JOIN opponent_listings l ON l.id = q.listing_id WHERE q.id = ?`
    )
    .get(requestId)) as { id: number; listing_id: number; booking_id: number; booker_id: number; requester_id: number } | undefined;
}

async function lockBoth(bookingId: number, listingId: number): Promise<Row> {
  const db = getDb();
  await db.prepare("SELECT 1 FROM bookings WHERE id = ? FOR UPDATE").get(bookingId);
  await db.prepare("SELECT 1 FROM opponent_listings WHERE id = ? FOR UPDATE").get(listingId);
  return (await db.prepare(`${SELECT} WHERE l.id = ?`).get(listingId)) as Row;
}

/**
 * The booker accepts or declines one request. Accepting makes the match: the request accepted, every other one waiting
 * told it was taken, and, where they pay half, the booking split two ways for them (refused, saying why, where the splits'
 * own rules no longer allow it; nothing changes then). Declining tells that captain.
 */
export async function answerRequest(bookerId: number, requestId: number, action: unknown): Promise<AnswerResult> {
  if (action !== "accept" && action !== "decline") return { ok: false, error: "Accept or decline.", code: "OPP_REQUEST_GONE", status: 400 };
  const q = await requestAndListing(requestId);
  if (!q || q.booker_id !== bookerId) return refuse("OPP_NOT_FOUND");
  const db = getDb();
  const notices: (() => Promise<void>)[] = [];
  const refused = await withTransaction(async (): Promise<OpponentRefusal | null> => {
    const r = await lockBoth(q.booking_id, q.listing_id);
    const req = (await db.prepare("SELECT status, requester_id, team_name FROM opponent_requests WHERE id = ? FOR UPDATE").get(requestId)) as {
      status: RequestStatus;
      requester_id: number;
      team_name: string;
    };
    if (r.b_status !== "confirmed" || started(r)) return refuse("OPP_STARTED");
    if (req.status !== "requested") return refuse("OPP_REQUEST_GONE");
    if (action === "decline") {
      await db.prepare("UPDATE opponent_requests SET status = 'declined', updated_at = datetime('now') WHERE id = ?").run(requestId);
      notices.push(() => tell(req.requester_id, r, "declined", { team: r.team_name }));
      return null;
    }
    if (r.status !== "open") return refuse("OPP_REQUEST_GONE");
    // Somebody who has since said they are under 18, or is now across a block, is no longer somebody to match with.
    if ((await declaredAdult(req.requester_id)) !== true || (await blockedBetween(bookerId, req.requester_id))) return refuse("OPP_REQUEST_GONE");
    let splitId: number | null = null;
    let share: number | null = null;
    if (r.money === "half") {
      const split = await splitForOpponent(r.booking_id);
      if (!split.ok) return refuse("bar" in split ? HALF_REFUSAL[split.bar] : "OPP_HALF_SPLIT");
      splitId = split.split.id;
      share = split.split.share;
    }
    await db
      .prepare("UPDATE opponent_requests SET status = 'accepted', matched_at = datetime('now'), withdrawn_by = NULL, updated_at = datetime('now') WHERE id = ?")
      .run(requestId);
    await db.prepare("UPDATE opponent_listings SET status = 'matched', split_id = ? WHERE id = ?").run(splitId, r.id);
    const others = (await db
      .prepare("UPDATE opponent_requests SET status = 'taken', updated_at = datetime('now') WHERE listing_id = ? AND status = 'requested' RETURNING id, requester_id")
      .all(r.id)) as { id: number; requester_id: number }[];
    const booker = shortAdultName(r.booker_name);
    notices.push(() =>
      tell(req.requester_id, r, "accepted", { team: r.team_name, name: booker, share: share === null ? "" : money(share.toFixed(2)) }, share !== null)
    );
    for (const o of others) notices.push(() => tell(o.requester_id, r, "taken", { team: r.team_name }));
    return null;
  });
  if (refused) return refused;
  for (const n of notices) await n();
  const after = (await db.prepare(`${SELECT} WHERE l.id = ?`).get(q.listing_id)) as Row;
  return { ok: true, listing: await bookerView(after) };
}

/**
 * The booker withdraws their listing, before the booking starts: any request waiting is closed (and told), a match is
 * ended (the opposing captain told, a half they paid owed back by the venue and the split closed). The booking stays theirs.
 */
export async function withdrawListing(bookerId: number, listingId: number): Promise<{ ok: true } | OpponentRefusal> {
  if (!Number.isInteger(listingId) || listingId <= 0) return refuse("OPP_NOT_FOUND");
  const head = (await getDb().prepare("SELECT booking_id, booker_id FROM opponent_listings WHERE id = ?").get(listingId)) as
    | { booking_id: number; booker_id: number }
    | undefined;
  if (!head || head.booker_id !== bookerId) return refuse("OPP_NOT_FOUND");
  const notices: (() => Promise<void>)[] = [];
  const refused = await withTransaction(async (): Promise<OpponentRefusal | null> => {
    const r = await lockBoth(head.booking_id, listingId);
    if (r.status !== "open" && r.status !== "matched") return refuse("OPP_REQUEST_GONE");
    if (started(r)) return refuse("OPP_STARTED");
    notices.push(...(await endListing(r, "withdrawn")));
    return null;
  });
  if (refused) return refused;
  for (const n of notices) await n();
  return { ok: true };
}

/** A listing ends (`withdrawn` by its booker, or `cancelled` with its booking or account): everybody waiting or matched is told. */
async function endListing(r: Row, status: "withdrawn" | "cancelled"): Promise<(() => Promise<void>)[]> {
  const db = getDb();
  await db.prepare("UPDATE opponent_listings SET status = ?, closed_at = datetime('now') WHERE id = ?").run(status, r.id);
  const notices: (() => Promise<void>)[] = [];
  const waiting = (await db
    .prepare("UPDATE opponent_requests SET status = 'closed', updated_at = datetime('now') WHERE listing_id = ? AND status = 'requested' RETURNING id, requester_id")
    .all(r.id)) as { id: number; requester_id: number }[];
  for (const w of waiting) notices.push(() => tell(w.requester_id, r, "closed", { team: r.team_name }));
  const matched = (await db
    .prepare(
      "UPDATE opponent_requests SET status = 'withdrawn', withdrawn_by = 'booker', updated_at = datetime('now') WHERE listing_id = ? AND status = 'accepted' RETURNING id, requester_id"
    )
    .get(r.id)) as { id: number; requester_id: number } | undefined;
  // The booking going cancels its split by the cancellation's own path (lib/splits.ts `splitCancelled`).
  const owed = r.split_id !== null && status === "withdrawn" ? await closeSplit(r.split_id) : 0;
  if (matched)
    notices.push(() =>
      tell(matched.requester_id, r, status === "withdrawn" ? "bookerWithdrew" : "cancelled", { team: r.team_name }, r.split_id !== null && (owed > 0 || status === "cancelled"))
    );
  return notices;
}

/**
 * The opposing captain withdraws their request, before the booking starts. One waiting just goes; a match ends: the booker
 * is told, a half they paid is owed back by the venue and the split closed, and the listing is open to others again.
 */
export async function withdrawRequest(requesterId: number, requestId: number): Promise<{ ok: true } | OpponentRefusal> {
  const q = await requestAndListing(requestId);
  if (!q || q.requester_id !== requesterId) return refuse("OPP_NOT_FOUND");
  const db = getDb();
  const notices: (() => Promise<void>)[] = [];
  const refused = await withTransaction(async (): Promise<OpponentRefusal | null> => {
    const r = await lockBoth(q.booking_id, q.listing_id);
    const req = (await db.prepare("SELECT status, team_name FROM opponent_requests WHERE id = ? FOR UPDATE").get(requestId)) as { status: RequestStatus; team_name: string };
    if (req.status !== "requested" && req.status !== "accepted") return refuse("OPP_REQUEST_GONE");
    if (started(r)) return refuse("OPP_STARTED");
    await db
      .prepare("UPDATE opponent_requests SET status = 'withdrawn', withdrawn_by = 'requester', updated_at = datetime('now') WHERE id = ?")
      .run(requestId);
    if (req.status === "accepted") {
      const owed = r.split_id !== null ? await closeSplit(r.split_id) : 0;
      if (r.status === "matched") await db.prepare("UPDATE opponent_listings SET status = 'open', split_id = NULL WHERE id = ?").run(r.id);
      notices.push(() => tell(r.booker_id, r, "opponentWithdrew", { team: req.team_name }));
      if (owed > 0) notices.push(() => tell(requesterId, r, "refunded", { team: r.team_name, share: money(owed.toFixed(2)) }));
    }
    return null;
  });
  if (refused) return refused;
  for (const n of notices) await n();
  return { ok: true };
}

// ------------------------------------------------------------------ the captain's own

async function myRequest(userId: number, requestId: number): Promise<MyOpponentRequest | null> {
  return (await myRequests(userId, requestId))[0] ?? null;
}

/**
 * A captain's own requests to play, for bookings still to come (or one by id): each with the listing, and once accepted
 * the booker's team name, first name and initial, and the half to pay where they pay half.
 */
export async function myRequests(userId: number, onlyId?: number): Promise<MyOpponentRequest[]> {
  const db = getDb();
  const rows = (await db
    .prepare(
      `SELECT q.id AS request_id, q.status AS request_status, q.team_name AS request_team, ${COLUMNS}
         FROM opponent_requests q JOIN opponent_listings l ON l.id = q.listing_id ${JOINS}
        WHERE q.requester_id = ? ${onlyId === undefined ? "AND b.date >= ?" : "AND q.id = ?"}
        ORDER BY b.date, b.start_min, q.id`
    )
    .all(userId, onlyId === undefined ? addDays(todayISO(), -1) : onlyId)) as (Row & { request_id: number; request_status: RequestStatus; request_team: string })[];
  const out: MyOpponentRequest[] = [];
  for (const r of rows) {
    if (onlyId === undefined && started(r)) continue;
    const accepted = r.request_status === "accepted";
    const share = accepted && r.split_id !== null ? await shareOf(r.split_id) : null;
    out.push({
      id: r.request_id,
      status: r.request_status,
      teamName: r.request_team,
      listing: toListing(r, { id: r.request_id, status: r.request_status }),
      opponent: accepted ? { teamName: r.team_name, captain: shortAdultName(r.booker_name), userId: r.booker_id } : null,
      share: share ? { amount: share.amount, path: splitPath(share.token), paid: share.paid } : null,
    });
  }
  return out;
}

// ------------------------------------------------------------------ elsewhere

/** The booking was cancelled (lib/store.ts, wherever a booking is): its listing ends, and whoever waited or was matched is told. */
export async function opponentBookingCancelled(bookingId: number): Promise<void> {
  const db = getDb();
  const r = (await db.prepare(`${SELECT} WHERE l.booking_id = ? AND l.status IN ('open', 'matched')`).get(bookingId)) as Row | undefined;
  if (!r) return;
  const notices = await endListing(r, "cancelled");
  for (const n of notices) await n();
}

/**
 * An account closing (lib/privacy.ts): each of its requests still to come withdrawn, as if it had withdrawn them (a match
 * ended, the booker told, a half paid owed back), and its listings ended; its rows then go with the account.
 */
export async function forgetOpponentsOfUser(userId: number): Promise<void> {
  const db = getDb();
  const mine = (await db
    .prepare(
      `SELECT q.id FROM opponent_requests q JOIN opponent_listings l ON l.id = q.listing_id JOIN bookings b ON b.id = l.booking_id
        WHERE q.requester_id = ? AND q.status IN ('requested', 'accepted') AND b.date >= ?`
    )
    .all(userId, addDays(todayISO(), -1))) as { id: number }[];
  for (const q of mine) await withdrawRequest(userId, q.id);
  const listed = (await db.prepare(`${SELECT} WHERE l.booker_id = ? AND l.status IN ('open', 'matched')`).all(userId)) as Row[];
  for (const r of listed) {
    const notices = await withTransaction(async () => {
      await lockBoth(r.booking_id, r.id);
      return endListing(r, "cancelled");
    });
    for (const n of notices) await n();
  }
}

/** What the data export holds of it: the account's listings and requests, as they typed them. */
export async function opponentsExport(userId: number): Promise<{ listings: unknown[]; requests: unknown[] }> {
  const db = getDb();
  return {
    listings: await db
      .prepare(
        `SELECT b.code AS booking, b.date, l.team_name, l.level, l.note, l.money, l.status, l.listed_at FROM opponent_listings l JOIN bookings b ON b.id = l.booking_id
          WHERE l.booker_id = ? ORDER BY l.id`
      )
      .all(userId),
    requests: await db
      .prepare(
        `SELECT b.date, v.name AS venue, q.team_name, q.status, q.created_at, q.matched_at FROM opponent_requests q
           JOIN opponent_listings l ON l.id = q.listing_id JOIN bookings b ON b.id = l.booking_id JOIN courts c ON c.id = b.court_id JOIN venues v ON v.id = c.venue_id
          WHERE q.requester_id = ? ORDER BY q.id`
      )
      .all(userId),
  };
}

/**
 * The booker cancelling past the venue's cutoff (lib/store.ts, their own cancellation or their account closing), on a booking
 * matched with an opposing team who pay half (the team's decision of 23 November 2026): it was the booker's choice, so the
 * opposing captain gets their whole half back, and what the venue keeps under its late terms (its share of everything paid
 * towards the booking, as it would keep of friends' shares) comes out of the booker's own refund, up to what the booker paid;
 * where the booker paid less, the venue keeps only that. `booker`: the share of the booker's own payments given back;
 * `split`: of the split's. Anything else (no match, no half, cancelled in time) is `share` for both, as before; the venue
 * cancelling never asks this.
 */
export async function lateCancelShares(bookingId: number, share: number): Promise<{ booker: number; split: number }> {
  const same = { booker: share, split: share };
  if (share >= 1) return same;
  const db = getDb();
  const m = (await db
    .prepare(
      `SELECT s.id AS split_id, b.payment_status, b.total_price::float AS total, b.shares_paid::float AS shares_paid, b.deposit_paid::float AS deposit_paid
         FROM opponent_listings l JOIN booking_splits s ON s.id = l.split_id AND s.closed_at IS NULL JOIN bookings b ON b.id = l.booking_id
        WHERE l.booking_id = ? AND l.status = 'matched' AND l.money = 'half'`
    )
    .get(bookingId)) as { split_id: number; payment_status: string; total: number; shares_paid: number; deposit_paid: number } | undefined;
  if (!m) return same;
  const theirs = (await db
    .prepare("SELECT COALESCE(SUM(amount), 0)::float AS paid FROM online_payments WHERE split_id = ? AND purpose = 'split' AND status = 'paid' AND refund_due = 0")
    .get(m.split_id)) as { paid: number };
  // What the booker paid towards the booking, as a cancellation measures what it keeps (lib/store.ts `customerCancel`).
  const { paidPartLeft } = await import("./store");
  const mine =
    m.payment_status === "paid" ? Math.max(0, Number(m.total) - Number(m.shares_paid)) * (await paidPartLeft(bookingId)) : Number(m.deposit_paid ?? 0);
  if (mine <= 0) return { booker: share, split: 1 };
  const keep = (1 - share) * (mine + Number(theirs.paid));
  return { booker: Math.max(0, (mine - keep) / mine), split: 1 };
}

// ------------------------------------------------------------------ notices

type Notice = "asked" | "accepted" | "declined" | "taken" | "closed" | "bookerWithdrew" | "opponentWithdrew" | "cancelled" | "refunded";

/** An email about a match, in the reader's language, linking to where they answer it: the booking's own page, or the Play page. */
async function tell(userId: number, r: Row, what: Notice, vars: Record<string, string>, aboutMoney = false): Promise<void> {
  const at = (tr: T) => ({ venue: r.venue_name, when: `${r.date} ${formatHour(hoursOf(r.start_min), tr.locale)}–${formatHour(hoursOf(r.end_min), tr.locale)}`, ...vars });
  const subject: Written = (tr) => tr(`mail.opp.${what}.s`, at(tr));
  const body: Written = (tr) =>
    sentences(
      tr,
      tr(`mail.opp.${what}.b`, at(tr)),
      aboutMoney && (what === "accepted" ? tr("mail.opp.payHalf", at(tr)) : what === "refunded" ? false : tr("mail.opp.halfBack"))
    );
  const forBooker = what === "asked" || what === "opponentWithdrew";
  const link = forBooker ? `/my-booking?code=${encodeURIComponent(r.booking_code)}` : `/play?opponent=${r.id}`;
  await emailPlayer({ venueId: r.venue_id, userId, subject, body, link: `${baseUrl()}${link}` });
}
