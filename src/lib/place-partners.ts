import crypto from "crypto";
import { getDb, withTransaction } from "./db";
import { linkIn } from "./link-locale";
import { accountLocale, baseUrl, drainOutbox, emailPlayer, enqueue, sentences, type Written } from "./outbox";
import { invitationAddress } from "./player-invitations";
import { blockedBetween } from "./player-safety";
import { declaredAdult } from "./player-profiles";
import { guardianshipOf, participantEvent } from "./participants";
import {
  emailHash,
  endPartnerships,
  notePlayedBefore,
  firstName,
  invitationInvalid,
  LIVE_PARTNER,
  overInviteLimit,
  PARTNER_INVITE_DAYS,
  refuse,
  tokenHash,
  type InvitationRow,
  type PartnerAccepted,
  type PartnerInvitationPreview,
  type PartnerResult,
  type PartnerState,
  type PartnerRefusal,
} from "./entry-partners";

/**
 * A doubles partner with an account of their own, for a box league's or a ladder's pair
 * (docs/features/tournaments.md#a-partner-with-their-own-account-in-leagues-and-ladders; migration 0363).
 *
 * The tournaments' version (lib/entry-partners.ts) on a league player's or a ladder player's place, with the same invitation, the
 * same rows and the same page: the place names its partner by a typed name, as it always has, and that stays the name in the boxes
 * and on the ladder. The account holding a pair's place may invite the partner by email; the address is never looked up, and only
 * keyed hashes are kept. A declared adult accepts **for themselves** only: a child is never invited as a partner here (a child joins a
 * league or a ladder only through their guardian's place, as before).
 *
 * The holder is a declared adult for themselves, or (in a league) **a guardian for a child they act for** (decided 22 November 2026):
 * the adult partner then sees the child only as the public does (lib/public-names.ts), never their full name, date of birth, contact
 * or guardian's details, and the emails they are sent are worded the same way; the guardian is told, and sees, who accepted. A junior
 * ladder's places are all children's and its pairs' partners would be children too, so a junior ladder invites none.
 *
 * Once accepted, the partner sees the place's matches in their own "Your matches" (lib/my-matches.ts) and on the page, is sent the
 * place's emails (lib/leagues.ts `tellPlace`, lib/ladders.ts `tellPlayer`), and reports, confirms and disputes its results as the
 * holder does: either account is that side, so one side never confirms its own report. Nothing else changes: the holder pays,
 * arranges, challenges and answers challenges, and leaves; box-mates' numbers and a match's messages stay the holder's; who is rated
 * stays as it was. Either side may take the partner off; the place leaving ends it, as does a block between the two. What the pair
 * played while it was live stays the former partner's history (ADR 0098, lib/entry-partners.ts `partnerHistory`).
 */

export type PlaceKind = "league" | "ladder";

const COLUMN: Record<PlaceKind, "league_player_id" | "ladder_player_id"> = { league: "league_player_id", ladder: "ladder_player_id" };
const TABLE: Record<PlaceKind, "league_players" | "ladder_players"> = { league: "league_players", ladder: "ladder_players" };
const PAGE: Record<PlaceKind, string> = { league: "leagues", ladder: "ladders" };

interface PlaceRow {
  id: number;
  event_id: number;
  event_name: string;
  venue_id: number;
  user_id: number | null;
  participant_id: number | null;
  child_name: string | null;
  status: string;
  team_size: number;
  event_status: string;
  audience: string | null;
  team_id: number | null;
}

async function placeRow(kind: PlaceKind, playerId: number): Promise<PlaceRow | undefined> {
  const sql =
    kind === "league"
      ? `SELECT lp.id, l.id AS event_id, l.name AS event_name, l.venue_id, lp.user_id, lp.participant_id, p.display_name AS child_name, lp.status,
                l.team_size, l.status AS event_status, NULL AS audience, NULL AS team_id
           FROM league_players lp JOIN leagues l ON l.id = lp.league_id LEFT JOIN participants p ON p.id = lp.participant_id WHERE lp.id = ?`
      : `SELECT lp.id, l.id AS event_id, l.name AS event_name, l.venue_id, lp.user_id, lp.participant_id, p.display_name AS child_name, lp.status,
                l.team_size, l.status AS event_status, l.audience, lp.team_id
           FROM ladder_players lp JOIN ladders l ON l.id = lp.ladder_id LEFT JOIN participants p ON p.id = lp.participant_id WHERE lp.id = ?`;
  return (await getDb().prepare(sql).get(playerId)) as PlaceRow | undefined;
}

/** A pair's place this account holds and acts for now, still in a league running or a ladder open, that may invite a partner. */
async function heldPlace(userId: number, kind: PlaceKind, playerId: unknown): Promise<PlaceRow | PartnerRefusal> {
  const id = Number(playerId);
  const p = Number.isInteger(id) ? await placeRow(kind, id) : undefined;
  if (!p || p.user_id !== userId || p.status !== "active") return refuse("PTP_NOT_YOURS", 404);
  // A child's place: only while the account still acts for them.
  if (p.participant_id !== null && !(await guardianshipOf(userId, p.participant_id, { live: true }))) return refuse("PTP_NOT_YOURS", 404);
  if (p.team_size !== 2 || p.team_id !== null) return refuse("PTP_NOT_PAIRS");
  // A junior ladder's partner would be a child, and a child is never invited as a partner.
  if (kind === "ladder" && p.audience === "juniors") return refuse("PTP_JUNIORS", 403);
  if ((kind === "league" ? "running" : "open") !== p.event_status) return refuse("PTP_CLOSED");
  return p;
}

const live = (kind: PlaceKind) => `SELECT ep.id, ep.user_id, ep.accepted_at FROM entry_partners ep WHERE ep.${COLUMN[kind]} = ? AND ${LIVE_PARTNER("ep")}`;

/** What the holder sees of the place's partner: an invitation out, or that one accepted; and who, for a child's place only. */
export async function placePartnerState(kind: PlaceKind, playerId: number): Promise<PartnerState> {
  const db = getDb();
  const accepted = (await db.prepare(live(kind)).get(playerId)) as { user_id: number; accepted_at: string } | undefined;
  const invited = (await db
    .prepare(`SELECT expires_at FROM entry_partners WHERE ${COLUMN[kind]} = ? AND accepted_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now') ORDER BY id DESC LIMIT 1`)
    .get(playerId)) as { expires_at: string } | undefined;
  let name: string | undefined;
  if (accepted) {
    // A guardian sees which adult partners their child (decided 22 November 2026); an adult's own place is told it was accepted, never by whom.
    const place = await placeRow(kind, playerId);
    if (place?.participant_id !== null && place?.participant_id !== undefined)
      name = ((await db.prepare("SELECT name FROM users WHERE id = ?").get(accepted.user_id)) as { name: string } | undefined)?.name;
  }
  return { invited: invited ? { expiresAt: invited.expires_at } : null, accepted: accepted ? { at: accepted.accepted_at, ...(name ? { name } : {}) } : null };
}

/** The accounts of the place's partner now (none, or one). */
export async function placePartnerAccounts(kind: PlaceKind, playerId: number): Promise<number[]> {
  const rows = (await getDb().prepare(live(kind)).all(playerId)) as { user_id: number }[];
  return rows.map((r) => r.user_id);
}

/** Of these places, the account(s) partnering each now. */
export async function partnersOfPlaces(kind: PlaceKind, playerIds: number[]): Promise<Map<number, number[]>> {
  const out = new Map<number, number[]>();
  if (playerIds.length === 0) return out;
  const rows = (await getDb()
    .prepare(`SELECT ep.${COLUMN[kind]} AS place, ep.user_id FROM entry_partners ep WHERE ep.${COLUMN[kind]} IN (${playerIds.map(() => "?").join(",")}) AND ${LIVE_PARTNER("ep")}`)
    .all(...playerIds)) as { place: number; user_id: number }[];
  for (const r of rows) out.set(r.place, [...(out.get(r.place) ?? []), r.user_id]);
  return out;
}

/** The places this account is the partner on now, still active, in one league or ladder or all. */
export async function partneredPlaces(userId: number, kind: PlaceKind, eventId?: number): Promise<{ playerId: number; eventId: number }[]> {
  const event = kind === "league" ? "league_id" : "ladder_id";
  const rows = (await getDb()
    .prepare(
      `SELECT lp.id, lp.${event} AS event_id FROM entry_partners ep JOIN ${TABLE[kind]} lp ON lp.id = ep.${COLUMN[kind]}
        WHERE ep.user_id = ? AND lp.status = 'active' AND ${LIVE_PARTNER("ep")}${eventId !== undefined ? ` AND lp.${event} = ?` : ""} ORDER BY ep.id`
    )
    .all(...(eventId !== undefined ? [userId, eventId] : [userId]))) as { id: number; event_id: number }[];
  return rows.map((r) => ({ playerId: r.id, eventId: r.event_id }));
}

/**
 * The holder of a pair's place invites its partner by email. Inviting again replaces the link; an accepted partner is taken off
 * first. The answer is the same whoever holds the address. A guardian's invitation for a child's place does not name the child.
 */
export async function invitePlacePartner(user: { id: number; name: string }, kind: PlaceKind, playerId: unknown, email: unknown): Promise<PartnerResult<PartnerState>> {
  const p = await heldPlace(user.id, kind, playerId);
  if ("ok" in p) return p;
  if ((await declaredAdult(user.id)) !== true) return refuse("PTN_ADULT_ONLY", 403);
  const address = await invitationAddress(user.id, email);
  if (!address.ok) return { ...address, status: 400 };
  if (await overInviteLimit(user.id)) return refuse("PTN_INVITES_TODAY", 429);
  const token = crypto.randomBytes(24).toString("base64url");
  const done = await withTransaction(async (): Promise<PartnerResult<null>> => {
    const db = getDb();
    await db.prepare(`SELECT id FROM ${TABLE[kind]} WHERE id = ? FOR UPDATE`).get(p.id);
    if (await db.prepare(live(kind)).get(p.id)) return refuse("PTN_HAVE");
    await db.prepare(`UPDATE entry_partners SET cancelled_at = datetime('now') WHERE ${COLUMN[kind]} = ? AND accepted_at IS NULL AND cancelled_at IS NULL`).run(p.id);
    const at = (await db.prepare(`SELECT datetime('now', '+${PARTNER_INVITE_DAYS} days') AS at`).get()) as { at: string };
    await db
      .prepare(`INSERT INTO entry_partners (${COLUMN[kind]}, invited_by, token_hash, email_hash, expires_at) VALUES (?, ?, ?, ?, ?)`)
      .run(p.id, user.id, tokenHash(token), emailHash(address.email), at.at);
    const locale = await accountLocale(user.id);
    await enqueue({
      venueId: null,
      kind: "account_email",
      channel: "email",
      recipient: address.email,
      locale,
      subject: "ptp.mail.invite.s",
      body: p.participant_id !== null ? "ptp.mail.inviteChild.b" : "ptp.mail.invite.b",
      vars: { by: firstName(user.name), l: p.event_name, days: PARTNER_INVITE_DAYS, link: linkIn(`${baseUrl()}/partner-invitation?token=${token}`, locale) },
      expiresMinutes: PARTNER_INVITE_DAYS * 24 * 60,
    });
    return { ok: true, value: null };
  });
  if (!done.ok) return done;
  void drainOutbox().catch(() => null);
  return { ok: true, value: await placePartnerState(kind, p.id) };
}

/** The holder withdraws the invitation out for their place. */
export async function withdrawPlaceInvitation(userId: number, kind: PlaceKind, playerId: unknown): Promise<PartnerResult<PartnerState>> {
  const p = await heldPlace(userId, kind, playerId);
  if ("ok" in p) return p;
  const done = await getDb()
    .prepare(`UPDATE entry_partners SET cancelled_at = datetime('now') WHERE ${COLUMN[kind]} = ? AND accepted_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now')`)
    .run(p.id);
  if (done.changes === 0) return invitationInvalid();
  return { ok: true, value: await placePartnerState(kind, p.id) };
}

const kindOf = (inv: InvitationRow): { kind: PlaceKind; id: number } =>
  inv.league_player_id !== null ? { kind: "league", id: inv.league_player_id } : { kind: "ladder", id: inv.ladder_player_id! };

/** May this account accept: a declared adult, for themselves, not across a block, for a place still held by the one who invited. */
async function acceptablePlace(user: { id: number }, inv: InvitationRow): Promise<(PlaceRow & { kind: PlaceKind }) | null> {
  if ((await declaredAdult(user.id)) !== true) return null;
  if (await blockedBetween(inv.invited_by!, user.id)) return null;
  const { kind, id } = kindOf(inv);
  const p = await heldPlace(inv.invited_by!, kind, id);
  if ("ok" in p || p.user_id === user.id) return null;
  return { ...p, kind };
}

/** Called from lib/entry-partners.ts for an invitation to a place: the league or ladder and the holder's first name. Nobody to act for. */
export async function previewPlaceInvitation(user: { id: number }, inv: InvitationRow): Promise<PartnerResult<PartnerInvitationPreview>> {
  const p = await acceptablePlace(user, inv);
  if (!p) return invitationInvalid();
  const by = (await getDb().prepare("SELECT name FROM users WHERE id = ?").get(inv.invited_by!)) as { name: string };
  return { ok: true, value: { kind: p.kind, event: p.event_name, eventId: p.event_id, by: firstName(by.name), canActFor: [] } };
}

/** Accept, for oneself only: a child is never the partner by this route. The holder is told (a guardian, by whom). */
export async function acceptPlaceInvitation(user: { id: number; name: string }, inv: InvitationRow, input: { participantId?: unknown }): Promise<PartnerResult<PartnerAccepted>> {
  if (input.participantId !== undefined && input.participantId !== null && input.participantId !== "") return refuse("PTP_NO_CHILD", 403);
  const p = await acceptablePlace(user, inv);
  if (!p) return invitationInvalid();
  const done = await withTransaction(async (): Promise<PartnerResult<null>> => {
    const db = getDb();
    await db.prepare(`SELECT id FROM ${TABLE[p.kind]} WHERE id = ? FOR UPDATE`).get(p.id);
    const still = (await db.prepare(`SELECT status FROM ${TABLE[p.kind]} WHERE id = ?`).get(p.id)) as { status: string } | undefined;
    if (still?.status !== "active") return invitationInvalid();
    if (await db.prepare(`SELECT 1 FROM entry_partners ep WHERE ep.${COLUMN[p.kind]} = ? AND ep.accepted_at IS NOT NULL AND ep.ended_at IS NULL`).get(p.id)) return invitationInvalid();
    const spent = await db
      .prepare(
        `UPDATE entry_partners SET accepted_at = datetime('now'), user_id = ?, participant_id = NULL
          WHERE id = ? AND accepted_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now')`
      )
      .run(user.id, inv.id);
    if (spent.changes !== 1) return invitationInvalid();
    await notePlayedBefore(inv.id, p.kind);
    // A child's place: who partners them is on their record, for the guardians who act for them.
    if (p.participant_id !== null) await participantEvent(p.participant_id, `${p.kind}.partner`, { userId: user.id, name: user.name }, { venueId: p.venue_id, detail: p.event_name });
    return { ok: true, value: null };
  });
  if (!done.ok) return done;
  if (p.user_id !== null)
    await tellAccount(
      p.user_id,
      p,
      (tr) => tr("ptp.mail.accepted.s", { l: p.event_name }),
      (tr) =>
        p.participant_id !== null
          ? sentences(tr, tr("lg5.mail.placeFor", { name: p.child_name ?? "" }), tr("ptp.mail.acceptedBy.b", { name: user.name, l: p.event_name }))
          : tr("ptp.mail.accepted.b", { l: p.event_name })
    );
  return { ok: true, value: { kind: p.kind, eventId: p.event_id, event: p.event_name } };
}

async function tellAccount(userId: number, p: Pick<PlaceRow, "venue_id" | "event_id"> & { kind: PlaceKind }, subject: Written, body: Written): Promise<void> {
  await emailPlayer({ venueId: p.venue_id, userId, subject, body, link: `${baseUrl()}/${PAGE[p.kind]}/${p.event_id}` });
}

/**
 * Take the partner off a place: its holder, or the partner. The typed name stays and the place stays in; the partner stops seeing
 * the place as theirs, acting on it and being told about it, and keeps what the pair played meanwhile as their history (ADR 0098).
 * The other side is told, without a name.
 */
export async function endPlacePartner(userId: number, kind: PlaceKind, playerId: unknown): Promise<PartnerResult<null>> {
  const id = Number(playerId);
  if (!Number.isInteger(id)) return refuse("PTP_NONE", 404);
  const db = getDb();
  const row = (await db
    .prepare(`SELECT ep.id, ep.user_id FROM entry_partners ep WHERE ep.${COLUMN[kind]} = ? AND ep.accepted_at IS NOT NULL AND ep.ended_at IS NULL`)
    .get(id)) as { id: number; user_id: number } | undefined;
  const p = row ? await placeRow(kind, id) : undefined;
  if (!row || !p || (row.user_id !== userId && p.user_id !== userId)) return refuse("PTP_NONE", 404);
  const byPartner = row.user_id === userId;
  if ((await endPartnerships(kind, { rowId: row.id }, byPartner ? "partner_left" : "removed")) !== 1) return refuse("PTP_NONE", 404);
  const other = byPartner ? p.user_id : row.user_id;
  if (other !== null)
    await tellAccount(other, { ...p, kind }, (tr) => tr("ptp.mail.ended.s", { l: p.event_name }), (tr) => tr(byPartner ? "ptp.mail.ended.left" : "ptp.mail.ended.removed", { l: p.event_name }));
  return { ok: true, value: null };
}

/**
 * A place out of its league or ladder (it left, or staff removed it): any invitation out for it is withdrawn and its partner's place
 * ends, the partner told. Ended rather than kept, so a player who joins the league again does not bring an old partner back with them.
 */
export async function endPartnersOfPlace(kind: PlaceKind, playerId: number): Promise<void> {
  const db = getDb();
  await db.prepare(`UPDATE entry_partners SET cancelled_at = datetime('now') WHERE ${COLUMN[kind]} = ? AND accepted_at IS NULL AND cancelled_at IS NULL`).run(playerId);
  const told = await placePartnerAccounts(kind, playerId);
  if (told.length === 0) return;
  await endPartnerships(kind, { placeId: playerId }, "withdrawn");
  const p = await placeRow(kind, playerId);
  if (p) for (const u of told) await tellAccount(u, { ...p, kind }, (tr) => tr("ptp.mail.ended.s", { l: p.event_name }), (tr) => tr("ptp.mail.ended.withdrawn", { l: p.event_name }));
}

/** For the account's own copy of its data (lib/privacy.ts): the league and ladder places it was, or is, the partner on, and its invitations accepted. */
export async function placePartnersExport(userId: number): Promise<unknown[]> {
  return (await getDb()
    .prepare(
      `SELECT CASE WHEN ep.league_player_id IS NOT NULL THEN 'league' ELSE 'ladder' END AS kind, COALESCE(lg.name, ld.name) AS event,
              ep.created_at AS invited_at, ep.accepted_at, ep.ended_at, ep.ended_reason, (ep.invited_by = ?) AS invited_by_you
         FROM entry_partners ep
         LEFT JOIN league_players lp ON lp.id = ep.league_player_id LEFT JOIN leagues lg ON lg.id = lp.league_id
         LEFT JOIN ladder_players dp ON dp.id = ep.ladder_player_id LEFT JOIN ladders ld ON ld.id = dp.ladder_id
        WHERE ep.tournament_entry_id IS NULL AND (ep.user_id = ? OR (ep.invited_by = ? AND ep.accepted_at IS NOT NULL)) ORDER BY ep.id`
    )
    .all(userId, userId, userId)) as unknown[];
}
