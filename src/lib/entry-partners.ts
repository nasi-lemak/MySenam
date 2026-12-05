import crypto from "crypto";
import { getDb, withTransaction } from "./db";
import { errorText, translator, type ErrorCode } from "./i18n";
import { linkIn } from "./link-locale";
import { accountLocale, baseUrl, drainOutbox, enqueue } from "./outbox";
import { keyedHash } from "./secrets";
import { invitationAddress } from "./player-invitations";
import { INVITES_PER_DAY, invitesToday } from "./games";
import { blockedBetween } from "./player-safety";
import { declaredAdult } from "./player-profiles";
import { guardianshipOf, participantEvent } from "./participants";
import type { Refusal } from "./types";

/**
 * A doubles partner with an account of their own, for a tournament pair's entry
 * (docs/features/tournaments.md#a-partner-with-their-own-account; migration 0355).
 *
 * The entry names its partner by a typed name, as it always has; that stays the
 * name on the draw. The account holding the entry, a declared adult entering for
 * themselves, may also invite the partner by email address. The address is never
 * looked up (docs/architecture/security.md#no-account-enumeration): whoever holds
 * it, and whether or not they may accept, the holder gets the same answer and the
 * same email goes, with a single-use link; only keyed hashes of the link and of the
 * address are kept. It counts against the holder's daily invitations, with those to
 * games, groups and teams.
 *
 * The invitation is accepted, signed in with the address it went to, by a declared
 * adult for themselves, or by a guardian for a child they act for (the guardian's
 * agreement, recorded as declared, never verified; ADR 0016, ADR 0023): a child
 * never has an account here and is never invited. Both sides agreeing, the partner
 * sees the entry and its matches in their own "Your matches" (lib/my-matches.ts),
 * is sent the entry's emails (lib/tournaments.ts `tellEntry`), and may report and
 * answer the pair's results as the holder may (lib/match-reports.ts). Nothing else
 * changes: who pays, who withdraws the entry and who is rated stay as they were (a
 * partner is not rated: docs/roadmap/known-limitations.md). Either side may take
 * the partner off; withdrawing the entry ends it, as does a block between the two. Ending it ends those rights only:
 * what the pair played while it was live stays the former partner's history (ADR 0098, `partnerHistory`). A child accepted as a partner
 * makes the pair a declared minor's on every public surface (lib/public-names.ts).
 *
 * The same invitations and the same rows (migration 0363) also give a box league's or a ladder's pair a partner with their own
 * account (lib/place-partners.ts): this file keeps what they share (the link and address hashes, the one daily limit, the one
 * invitation page and its preview and acceptance, retention and erasure) and hands an invitation for a place over to it.
 */

export const PARTNER_INVITE_DAYS = 14;

export type PartnerRefusal = Refusal & { status?: number };
export type PartnerResult<T> = { ok: true; value: T } | PartnerRefusal;

const ENGLISH = translator("en");
export function refuse(code: ErrorCode, status = 409): PartnerRefusal {
  return { ok: false, error: errorText(ENGLISH, code), code, status };
}
/** Every invitation that cannot be used, for whatever reason, is refused in these words. */
export const invitationInvalid = () => refuse("PTN_INVITE_INVALID", 404);

export const tokenHash = (token: string) => keyedHash("entry-partner", token);
export const emailHash = (email: string) => keyedHash("entry-partner-email", email.trim().toLowerCase());
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** SQL: the row `alias` is for no child, or the account that accepted for its child still acts for them (linked, or a guardianship not revoked or paused). */
const CHILD_STILL_ACTED_FOR = (alias: string) =>
  `(${alias}.participant_id IS NULL OR EXISTS (
     SELECT 1 FROM participants pp WHERE pp.id = ${alias}.participant_id AND (pp.linked_user_id = ${alias}.user_id OR EXISTS (
       SELECT 1 FROM participant_guardians pg WHERE pg.participant_id = pp.id AND pg.user_id = ${alias}.user_id AND pg.revoked_at IS NULL AND pg.suspended_at IS NULL))))`;

/**
 * SQL: the `entry_partners` row `alias` is a partner on its entry now: accepted, not ended, and, for a child, the account that
 * accepted still acts for them (linked, or a guardianship not revoked or paused).
 */
export const LIVE_PARTNER = (alias: string) => `(${alias}.accepted_at IS NOT NULL AND ${alias}.ended_at IS NULL AND ${CHILD_STILL_ACTED_FOR(alias)})`;

// ------------------------------------------------------------ what was played under a partnership (ADR 0098)

/** The three places a partnership can be on. */
export type PartnerPlace = "tournament" | "league" | "ladder";
export const PLACE_COLUMN: Record<PartnerPlace, "tournament_entry_id" | "league_player_id" | "ladder_player_id"> = {
  tournament: "tournament_entry_id",
  league: "league_player_id",
  ladder: "ladder_player_id",
};

/**
 * SQL: the ids, as a JSON array, of the matches of the place `place` (an SQL expression) with a result entered so far: a
 * tournament match decided, a box-league match or a ladder challenge reported, disputed, confirmed or given as a walkover.
 */
function playedJson(kind: PartnerPlace, place: string): string {
  const [table, a, b, statuses] =
    kind === "tournament"
      ? ["tournament_matches", "entry_a", "entry_b", "'done', 'walkover', 'retired'"]
      : kind === "league"
        ? ["league_matches", "player_a", "player_b", "'reported', 'confirmed', 'disputed', 'walkover'"]
        : ["ladder_challenges", "challenger", "challenged", "'reported', 'disputed', 'confirmed', 'walkover'"];
  return `(SELECT COALESCE(json_agg(pm.id ORDER BY pm.id), '[]'::json)::text FROM ${table} pm WHERE (pm.${a} = ${place} OR pm.${b} = ${place}) AND pm.status IN (${statuses}))`;
}

/** On a row just accepted (inside the acceptance's transaction): what its place had already played, which is not the partner's. */
export async function notePlayedBefore(rowId: number, kind: PartnerPlace): Promise<void> {
  await getDb().prepare(`UPDATE entry_partners SET played_before = ${playedJson(kind, `entry_partners.${PLACE_COLUMN[kind]}`)} WHERE id = ?`).run(rowId);
}

/**
 * End live partnerships, the one row `rowId` or every live one on the place `placeId`, noting what the place had played by then:
 * the partner's history (ADR 0098). Only the partnership changes; the entry, its matches and its results are not touched.
 */
export async function endPartnerships(kind: PartnerPlace, which: { rowId: number } | { placeId: number }, reason: "partner_left" | "removed" | "withdrawn" | "blocked"): Promise<number> {
  const where = "rowId" in which ? "id = ?" : `${PLACE_COLUMN[kind]} = ?`;
  const done = await getDb()
    .prepare(
      `UPDATE entry_partners SET ended_at = datetime('now'), ended_reason = ?, played_through = ${playedJson(kind, `entry_partners.${PLACE_COLUMN[kind]}`)}
        WHERE ${where} AND ${PLACE_COLUMN[kind]} IS NOT NULL AND accepted_at IS NOT NULL AND ended_at IS NULL`
    )
    .run(reason, "rowId" in which ? which.rowId : which.placeId);
  return done.changes;
}

/** One place's partnership history for an account: its event, whether it is live, and which of the place's matches were played under it. */
export interface PartnerHistory {
  placeId: number;
  eventId: number;
  /** A partner on it now (the rights that go with it are the live partnership's, never this record's). */
  live: boolean;
  /** The child it was accepted for, to the guardian who still acts for them. */
  childName: string | null;
  /** Was this match of the place's played while one of this account's partnerships on it was live? */
  played: (matchId: number) => boolean;
}

/**
 * Every place this account is, or was, the accepted partner on, of one kind: a former partnership's record stays the partner's as
 * the play it covered (ADR 0098), read from the notes taken when it was accepted and when it ended; a row ended before those were
 * kept covers nothing. A child's, only while the account still acts for them. Partnerships on the same place again (ended, then
 * accepted anew) are one place, their play together, so nothing is counted twice. Gives no right to act on the place.
 */
export async function partnerHistory(userId: number, kind: PartnerPlace): Promise<PartnerHistory[]> {
  const [table, event] = kind === "tournament" ? ["tournament_entries", "tournament_id"] : kind === "league" ? ["league_players", "league_id"] : ["ladder_players", "ladder_id"];
  const rows = (await getDb()
    .prepare(
      `SELECT ep.${PLACE_COLUMN[kind]} AS place_id, x.${event} AS event_id, ep.ended_at, ep.played_before, ep.played_through, ep.participant_id, p.display_name
         FROM entry_partners ep JOIN ${table} x ON x.id = ep.${PLACE_COLUMN[kind]} LEFT JOIN participants p ON p.id = ep.participant_id
        WHERE ep.user_id = ? AND ep.accepted_at IS NOT NULL AND ${CHILD_STILL_ACTED_FOR("ep")} ORDER BY ep.id`
    )
    .all(userId)) as { place_id: number; event_id: number; ended_at: string | null; played_before: string | null; played_through: string | null; participant_id: number | null; display_name: string | null }[];
  const ids = (json: string | null) => new Set<number>(json ? (JSON.parse(json) as number[]) : []);
  const byPlace = new Map<number, { eventId: number; live: boolean; childName: string | null; spans: { before: Set<number>; through: Set<number> | null }[] }>();
  for (const r of rows) {
    const at = byPlace.get(r.place_id) ?? { eventId: r.event_id, live: false, childName: null, spans: [] };
    at.live ||= r.ended_at === null;
    if (r.participant_id !== null) at.childName = r.display_name;
    // Live: everything since it was accepted. Ended: what was played between, if that was noted; nothing, if not.
    if (r.ended_at === null) at.spans.push({ before: ids(r.played_before), through: null });
    else if (r.played_through !== null) at.spans.push({ before: ids(r.played_before), through: ids(r.played_through) });
    byPlace.set(r.place_id, at);
  }
  return [...byPlace].map(([placeId, h]) => ({
    placeId,
    eventId: h.eventId,
    live: h.live,
    childName: h.childName,
    played: (matchId: number) => h.spans.some((s) => !s.before.has(matchId) && (s.through === null || s.through.has(matchId))),
  }));
}

/**
 * A block between two accounts (lib/player-safety.ts `blockPlayer`): any live partnership between them, either holding the place
 * the other partners, ends quietly (what was played under it stays each side's history), and any partner invitation still open
 * from one to the other's address is withdrawn. Entries and places are not touched: the holder stays entered, the typed name stays.
 */
export async function endPartnershipsAcrossBlock(a: number, b: number): Promise<void> {
  const db = getDb();
  const live = (await db
    .prepare(
      `SELECT ep.id, ep.tournament_entry_id, ep.league_player_id FROM entry_partners ep
         LEFT JOIN tournament_entries e ON e.id = ep.tournament_entry_id
         LEFT JOIN league_players lp ON lp.id = ep.league_player_id
         LEFT JOIN ladder_players dp ON dp.id = ep.ladder_player_id
        WHERE ep.accepted_at IS NOT NULL AND ep.ended_at IS NULL
          AND ((ep.user_id = ? AND COALESCE(e.user_id, lp.user_id, dp.user_id) = ?) OR (ep.user_id = ? AND COALESCE(e.user_id, lp.user_id, dp.user_id) = ?))`
    )
    .all(a, b, b, a)) as { id: number; tournament_entry_id: number | null; league_player_id: number | null }[];
  for (const r of live) await endPartnerships(r.tournament_entry_id !== null ? "tournament" : r.league_player_id !== null ? "league" : "ladder", { rowId: r.id }, "blocked");
  const emails = new Map(((await db.prepare("SELECT id, email FROM users WHERE id IN (?, ?)").all(a, b)) as { id: number; email: string | null }[]).map((u) => [u.id, u.email]));
  for (const [from, to] of [
    [a, b],
    [b, a],
  ]) {
    const address = emails.get(to);
    if (address)
      await db
        .prepare("UPDATE entry_partners SET cancelled_at = datetime('now') WHERE invited_by = ? AND email_hash = ? AND accepted_at IS NULL AND cancelled_at IS NULL")
        .run(from, emailHash(address));
  }
}

/**
 * What the entry's holder sees of its partner: an invitation out and until when, or that it was accepted. Never who, except
 * to the guardian who holds a child's league place (`name`, lib/place-partners.ts): they see which adult partners their child.
 */
export interface PartnerState {
  invited: { expiresAt: string } | null;
  accepted: { at: string; name?: string } | null;
}

export async function partnerState(entryId: number): Promise<PartnerState> {
  const db = getDb();
  const accepted = (await db.prepare(`SELECT ep.accepted_at FROM entry_partners ep WHERE ep.tournament_entry_id = ? AND ${LIVE_PARTNER("ep")}`).get(entryId)) as
    | { accepted_at: string }
    | undefined;
  const invited = (await db
    .prepare("SELECT expires_at FROM entry_partners WHERE tournament_entry_id = ? AND accepted_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now') ORDER BY id DESC LIMIT 1")
    .get(entryId)) as { expires_at: string } | undefined;
  return { invited: invited ? { expiresAt: invited.expires_at } : null, accepted: accepted ? { at: accepted.accepted_at } : null };
}

/** The accounts a partner on this entry is told through: the partner's own, or the guardian who accepted for a child (and the child's name, for them). */
export async function partnerAccounts(entryId: number): Promise<{ userId: number; participantId: number | null; childName: string | null }[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT ep.user_id, ep.participant_id, p.display_name FROM entry_partners ep LEFT JOIN participants p ON p.id = ep.participant_id
        WHERE ep.tournament_entry_id = ? AND ${LIVE_PARTNER("ep")}`
    )
    .all(entryId)) as { user_id: number; participant_id: number | null; display_name: string | null }[];
  return rows.map((r) => ({ userId: r.user_id, participantId: r.participant_id, childName: r.participant_id !== null ? r.display_name : null }));
}

/** Of these entries, those whose partner is a child a guardian accepted for: as declared, a minor's pair (lib/public-names.ts). */
export async function entriesWithChildPartner(entryIds: number[]): Promise<Set<number>> {
  if (entryIds.length === 0) return new Set();
  const rows = (await getDb()
    .prepare(
      `SELECT DISTINCT ep.tournament_entry_id FROM entry_partners ep
        WHERE ep.tournament_entry_id IN (${entryIds.map(() => "?").join(",")}) AND ep.participant_id IS NOT NULL AND ep.accepted_at IS NOT NULL AND ep.ended_at IS NULL`
    )
    .all(...entryIds)) as { tournament_entry_id: number }[];
  return new Set(rows.map((r) => r.tournament_entry_id));
}

/** The entries this account is the partner on now (for itself, or for a child it acts for), in one tournament or all. */
export async function partneredEntries(userId: number, tournamentId?: number): Promise<{ entryId: number; tournamentId: number; participantId: number | null; childName: string | null }[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT ep.tournament_entry_id, e.tournament_id, ep.participant_id, p.display_name
         FROM entry_partners ep JOIN tournament_entries e ON e.id = ep.tournament_entry_id LEFT JOIN participants p ON p.id = ep.participant_id
        WHERE ep.user_id = ? AND e.status <> 'withdrawn' AND ${LIVE_PARTNER("ep")}${tournamentId !== undefined ? " AND e.tournament_id = ?" : ""} ORDER BY ep.id`
    )
    .all(...(tournamentId !== undefined ? [userId, tournamentId] : [userId]))) as { tournament_entry_id: number; tournament_id: number; participant_id: number | null; display_name: string | null }[];
  return rows.map((r) => ({ entryId: r.tournament_entry_id, tournamentId: r.tournament_id, participantId: r.participant_id, childName: r.participant_id !== null ? r.display_name : null }));
}

interface HeldEntry {
  id: number;
  tournament_id: number;
  user_id: number;
  participant_id: number | null;
  status: string;
  t_name: string;
  t_status: string;
  team_size: number;
  entry_kind: string | null;
}

async function heldEntry(userId: number, entryId: unknown): Promise<HeldEntry | PartnerRefusal> {
  const id = Number(entryId);
  const e = Number.isInteger(id)
    ? ((await getDb()
        .prepare(
          `SELECT e.id, e.tournament_id, e.user_id, e.participant_id, e.status, t.name AS t_name, t.status AS t_status, t.team_size, t.entry_kind
             FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id WHERE e.id = ?`
        )
        .get(id)) as HeldEntry | undefined)
    : undefined;
  if (!e || e.user_id !== userId || e.status === "withdrawn") return refuse("PTN_NOT_YOURS", 404);
  // An entry made for somebody the account acts for invites no partner (yet): its partner stays a typed name.
  if (e.participant_id !== null) return refuse("PTN_FOR_CHILD");
  if (e.team_size !== 2 || (e.entry_kind ?? "player") === "team") return refuse("PTN_NOT_PAIRS");
  if (!["open", "closed", "drawn"].includes(e.t_status)) return refuse("PTN_CLOSED");
  return e;
}

/** Partner invitations count against the one daily limit, with those to games, groups and teams. */
export async function overInviteLimit(userId: number): Promise<boolean> {
  const db = getDb();
  const own = (await db.prepare("SELECT COUNT(*)::int AS n FROM entry_partners WHERE invited_by = ? AND created_at >= datetime('now', '-1 day')").get(userId)) as { n: number };
  const teams = (await db.prepare("SELECT COUNT(*)::int AS n FROM team_invitations WHERE invited_by = ? AND created_at >= datetime('now', '-1 day')").get(userId)) as { n: number };
  return (await invitesToday(userId)) + own.n + teams.n >= INVITES_PER_DAY;
}

/**
 * The holder of a pair's entry invites its partner by email. Inviting again replaces the link; an accepted partner is taken
 * off first. The answer is the same whoever holds the address.
 */
export async function invitePartner(user: { id: number; name: string }, entryId: unknown, email: unknown): Promise<PartnerResult<PartnerState>> {
  const e = await heldEntry(user.id, entryId);
  if ("ok" in e) return e;
  if ((await declaredAdult(user.id)) !== true) return refuse("PTN_ADULT_ONLY", 403);
  const address = await invitationAddress(user.id, email);
  if (!address.ok) return { ...address, status: 400 };
  if (await overInviteLimit(user.id)) return refuse("PTN_INVITES_TODAY", 429);
  const token = crypto.randomBytes(24).toString("base64url");
  const done = await withTransaction(async (): Promise<PartnerResult<null>> => {
    const db = getDb();
    await db.prepare("SELECT id FROM tournament_entries WHERE id = ? FOR UPDATE").get(e.id);
    if (await db.prepare(`SELECT 1 FROM entry_partners ep WHERE ep.tournament_entry_id = ? AND ${LIVE_PARTNER("ep")}`).get(e.id)) return refuse("PTN_HAVE");
    // One invitation out per entry: a new one replaces the last.
    await db.prepare("UPDATE entry_partners SET cancelled_at = datetime('now') WHERE tournament_entry_id = ? AND accepted_at IS NULL AND cancelled_at IS NULL").run(e.id);
    const at = (await db.prepare(`SELECT datetime('now', '+${PARTNER_INVITE_DAYS} days') AS at`).get()) as { at: string };
    await db
      .prepare("INSERT INTO entry_partners (tournament_entry_id, invited_by, token_hash, email_hash, expires_at) VALUES (?, ?, ?, ?, ?)")
      .run(e.id, user.id, tokenHash(token), emailHash(address.email), at.at);
    // Written in the holder's language: nothing about whoever holds the address is read.
    const locale = await accountLocale(user.id);
    await enqueue({
      venueId: null,
      kind: "account_email",
      channel: "email",
      recipient: address.email,
      locale,
      subject: "ptn.mail.invite.s",
      body: "ptn.mail.invite.b",
      vars: { by: firstName(user.name), t: e.t_name, days: PARTNER_INVITE_DAYS, link: linkIn(`${baseUrl()}/partner-invitation?token=${token}`, locale) },
      expiresMinutes: PARTNER_INVITE_DAYS * 24 * 60,
    });
    return { ok: true, value: null };
  });
  if (!done.ok) return done;
  void drainOutbox().catch(() => null);
  return { ok: true, value: await partnerState(e.id) };
}

/** The holder withdraws the invitation out for their entry: its link then fails like any other that cannot be used. */
export async function withdrawPartnerInvitation(userId: number, entryId: unknown): Promise<PartnerResult<PartnerState>> {
  const e = await heldEntry(userId, entryId);
  if ("ok" in e) return e;
  const done = await getDb()
    .prepare("UPDATE entry_partners SET cancelled_at = datetime('now') WHERE tournament_entry_id = ? AND accepted_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now')")
    .run(e.id);
  if (done.changes === 0) return invitationInvalid();
  return { ok: true, value: await partnerState(e.id) };
}

export interface InvitationRow {
  id: number;
  /** One of the three is set (migration 0363): a tournament entry's, a league player's or a ladder player's place. */
  tournament_entry_id: number | null;
  league_player_id: number | null;
  ladder_player_id: number | null;
  invited_by: number | null;
  email_hash: string;
}

/** The invitation a link carries, if this account may use it now; null for every other reason alike. */
async function usableInvitation(user: { id: number; email: string }, token: unknown): Promise<InvitationRow | null> {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const row = (await getDb()
    .prepare(
      `SELECT id, tournament_entry_id, league_player_id, ladder_player_id, invited_by, email_hash FROM entry_partners
        WHERE token_hash = ? AND accepted_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now')`
    )
    .get(tokenHash(token))) as InvitationRow | undefined;
  if (!row || row.invited_by === null || row.invited_by === user.id || row.email_hash !== emailHash(user.email)) return null;
  return row;
}

/** May this account accept: a declared adult, not across a block, for an entry still held by the one who invited and still in an event not over. */
async function acceptable(user: { id: number }, inv: InvitationRow): Promise<HeldEntry | null> {
  if ((await declaredAdult(user.id)) !== true) return null;
  if (await blockedBetween(inv.invited_by!, user.id)) return null;
  const e = await heldEntry(inv.invited_by!, inv.tournament_entry_id!);
  if ("ok" in e || e.user_id === user.id) return null;
  return e;
}

export type PartnerKind = "tournament" | "league" | "ladder";

export interface PartnerInvitationPreview {
  /** What it is a partner's place in: a tournament's entry, or a league's or a ladder's place. */
  kind: PartnerKind;
  event: string;
  eventId: number;
  by: string;
  /** The people this account acts for, who could be the partner instead of the account holder. */
  canActFor: { participantId: number; name: string }[];
}

/** What an invitation is for, to the account it is for: the event, the holder's first name, and the people they manage. */
export async function previewPartnerInvitation(user: { id: number; email: string }, token: unknown): Promise<PartnerResult<PartnerInvitationPreview>> {
  const inv = await usableInvitation(user, token);
  if (inv && inv.tournament_entry_id === null) return (await import("./place-partners")).previewPlaceInvitation(user, inv);
  const e = inv ? await acceptable(user, inv) : null;
  if (!inv || !e) return invitationInvalid();
  const by = (await getDb().prepare("SELECT name FROM users WHERE id = ?").get(inv.invited_by!)) as { name: string };
  const { guardianshipsOf } = await import("./participants");
  const kids = await guardianshipsOf(user.id);
  return {
    ok: true,
    value: { kind: "tournament", event: e.t_name, eventId: e.tournament_id, by: firstName(by.name), canActFor: kids.map((k) => ({ participantId: k.participant.id, name: k.participant.displayName })) },
  };
}

/** What was accepted: the event the partner's place is in, to open it. */
export interface PartnerAccepted {
  kind: PartnerKind;
  eventId: number;
  event: string;
}

/**
 * Accept an invitation, signed in with the address it went to: for oneself, or with `participantId` for a child the account
 * acts for now. The invitation is spent only when it is accepted; the holder is told, without a name.
 */
export async function acceptPartnerInvitation(
  user: { id: number; email: string; name: string },
  token: unknown,
  input: { participantId?: unknown } = {}
): Promise<PartnerResult<PartnerAccepted>> {
  const inv = await usableInvitation(user, token);
  if (inv && inv.tournament_entry_id === null) return (await import("./place-partners")).acceptPlaceInvitation(user, inv, input);
  const e = inv ? await acceptable(user, inv) : null;
  if (!inv || !e) return invitationInvalid();
  let child: { id: number; name: string } | null = null;
  if (input.participantId !== undefined && input.participantId !== null && input.participantId !== "") {
    const mine = await guardianshipOf(user.id, input.participantId, { live: true });
    if (!mine) return refuse("PTN_NOT_YOURS", 404);
    child = { id: mine.participant.id, name: mine.participant.displayName };
  }
  const done = await withTransaction(async (): Promise<PartnerResult<null>> => {
    const db = getDb();
    await db.prepare("SELECT id FROM tournament_entries WHERE id = ? FOR UPDATE").get(e.id);
    const still = (await db.prepare("SELECT status FROM tournament_entries WHERE id = ?").get(e.id)) as { status: string } | undefined;
    if (!still || still.status === "withdrawn") return invitationInvalid();
    if (await db.prepare(`SELECT 1 FROM entry_partners ep WHERE ep.tournament_entry_id = ? AND ep.accepted_at IS NOT NULL AND ep.ended_at IS NULL`).get(e.id))
      return invitationInvalid();
    const spent = await db
      .prepare(
        `UPDATE entry_partners SET accepted_at = datetime('now'), user_id = ?, participant_id = ?
          WHERE id = ? AND accepted_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now')`
      )
      .run(user.id, child?.id ?? null, inv.id);
    if (spent.changes !== 1) return invitationInvalid();
    await notePlayedBefore(inv.id, "tournament");
    if (child) await participantEvent(child.id, "tournament.partner", { userId: user.id, name: user.name }, { detail: e.t_name });
    return { ok: true, value: null };
  });
  if (!done.ok) return done;
  const { tellEntrant, tournamentById } = await import("./tournaments");
  const t = await tournamentById(e.tournament_id);
  if (t) await tellEntrant(e.user_id, t, (tr) => tr("ptn.mail.accepted.s", { t: t.name }), (tr) => tr("ptn.mail.accepted.b", { t: t.name }));
  return { ok: true, value: { kind: "tournament", eventId: e.tournament_id, event: e.t_name } };
}

/**
 * Take the partner off an entry: the holder, or the partner (the guardian, for a child). The typed name stays on the draw and
 * the entry stays entered; the partner stops seeing the entry as theirs, acting on it and being told about it, and keeps what
 * the pair played meanwhile as their history (ADR 0098). The other side is told, without a name.
 */
export async function endPartner(userId: number, entryId: unknown): Promise<PartnerResult<null>> {
  const id = Number(entryId);
  if (!Number.isInteger(id)) return refuse("PTN_NONE", 404);
  const db = getDb();
  const row = (await db
    .prepare(
      `SELECT ep.id, ep.user_id, e.user_id AS holder, e.tournament_id FROM entry_partners ep JOIN tournament_entries e ON e.id = ep.tournament_entry_id
        WHERE ep.tournament_entry_id = ? AND ep.accepted_at IS NOT NULL AND ep.ended_at IS NULL`
    )
    .get(id)) as { id: number; user_id: number; holder: number | null; tournament_id: number } | undefined;
  if (!row || (row.user_id !== userId && row.holder !== userId)) return refuse("PTN_NONE", 404);
  const byPartner = row.user_id === userId;
  if ((await endPartnerships("tournament", { rowId: row.id }, byPartner ? "partner_left" : "removed")) !== 1) return refuse("PTN_NONE", 404);
  const { tellEntrant, tournamentById } = await import("./tournaments");
  const t = await tournamentById(row.tournament_id);
  const other = byPartner ? row.holder : row.user_id;
  if (t && other !== null) await tellEntrant(other, t, (tr) => tr("ptn.mail.ended.s", { t: t.name }), (tr) => tr(byPartner ? "ptn.mail.ended.left" : "ptn.mail.ended.removed", { t: t.name }));
  return { ok: true, value: null };
}

/**
 * An entry out of its event (lib/tournaments.ts `takeOut`): any invitation out for it is withdrawn; before the draw, its
 * partner's place ends too, and the partner is told the entry was withdrawn. After the draw the place stays, as the record of
 * who played, and the entry, being out, is no longer among their matches.
 */
export async function endPartnersOfEntry(entryId: number, beforeDraw: boolean): Promise<void> {
  const db = getDb();
  await db.prepare("UPDATE entry_partners SET cancelled_at = datetime('now') WHERE tournament_entry_id = ? AND accepted_at IS NULL AND cancelled_at IS NULL").run(entryId);
  if (!beforeDraw) return;
  const told = await partnerAccounts(entryId);
  await endPartnerships("tournament", { placeId: entryId }, "withdrawn");
  if (told.length === 0) return;
  const { tellEntrant, tournamentById } = await import("./tournaments");
  const e = (await db.prepare("SELECT tournament_id FROM tournament_entries WHERE id = ?").get(entryId)) as { tournament_id: number };
  const t = await tournamentById(e.tournament_id);
  if (t) for (const p of told) await tellEntrant(p.userId, t, (tr) => tr("ptn.mail.ended.s", { t: t.name }), (tr) => tr("ptn.mail.ended.withdrawn", { t: t.name }));
}

/** Retention: invitations never accepted, run out or withdrawn more than two days ago, are deleted (only hashes were kept). */
export async function partnerHousekeeping(): Promise<number> {
  const done = await getDb()
    .prepare("DELETE FROM entry_partners WHERE accepted_at IS NULL AND (expires_at < datetime('now', '-2 days') OR cancelled_at < datetime('now', '-2 days'))")
    .run();
  return done.changes;
}

/** An account erased (lib/privacy.ts): its invitations out go, and so does its place as anybody's partner. */
export async function forgetPartnersOfUser(userId: number): Promise<void> {
  const db = getDb();
  await db.prepare("DELETE FROM entry_partners WHERE invited_by = ? AND accepted_at IS NULL").run(userId);
  await db.prepare("DELETE FROM entry_partners WHERE user_id = ?").run(userId);
}

/** A participant's record erased (lib/participants.ts): no longer anybody's partner. */
export async function forgetPartnersOfParticipant(participantId: number): Promise<void> {
  await getDb().prepare("DELETE FROM entry_partners WHERE participant_id = ?").run(participantId);
}

/** For the account's own copy of its data (lib/privacy.ts): the entries it was, or is, the partner on, and its invitations sent. */
export async function partnersExport(userId: number): Promise<unknown[]> {
  return (await getDb()
    .prepare(
      `SELECT t.name AS tournament, e.name AS entry, ep.created_at AS invited_at, ep.accepted_at, ep.ended_at, ep.ended_reason,
              (ep.invited_by = ?) AS invited_by_you, (ep.participant_id IS NOT NULL) AS for_somebody_you_act_for
         FROM entry_partners ep JOIN tournament_entries e ON e.id = ep.tournament_entry_id JOIN tournaments t ON t.id = e.tournament_id
        WHERE ep.user_id = ? OR (ep.invited_by = ? AND ep.accepted_at IS NOT NULL) ORDER BY ep.id`
    )
    .all(userId, userId, userId)) as unknown[];
}
