import { declaredAdult } from "./player-profiles";
import { linkIn } from "./link-locale";
import crypto from "crypto";
import { getDb, withTransaction } from "./db";
import { errorText, translator, type ErrorCode, type Locale, type Phrase, type Vars } from "./i18n";
import { abandonUnsent, accountLocale, drainOutbox, enqueue } from "./outbox";
import { keyedHash, seal, unseal } from "./secrets";
import { blockedBetween } from "./player-safety";
import type { Refusal } from "./types";

/**
 * Players invited to an open game or a community group by email address.
 *
 * **No account enumeration** (the owner's decision of 27 October 2026;
 * docs/architecture/security.md#no-account-enumeration). The address typed is
 * never looked up: whether or not an account holds it, and whether or not
 * whoever does may be invited, the inviter gets the same answer and the same
 * work is done. The invitation counts against the inviter's daily limit, and
 * the address is sent an email, through the outbox, with a single-use link.
 * Only the link's keyed hash is kept, with a keyed hash of the address. The
 * host or organiser sees "invited (email)", never a name, until the account
 * that signs in with that address accepts it; the rules on who may be invited
 * (ADR 0016) are applied then, and an invitation they do not allow is refused
 * in the same words as one that does not exist. Inviting the same address to
 * the same game or group again replaces the link.
 *
 * Inviting somebody the inviter already knows here, picked from their lists
 * (lib/games.ts, invitePlayer), is unchanged: it names an account the
 * inviter has already seen.
 *
 * An invitation not yet accepted can be **withdrawn** (the owner's decision
 * of 28 October 2026): by the game's host or the player who sent it, or the
 * group's organiser (withdrawPlayerInvitation). Its link is then refused in
 * the same words as any other that cannot be used.
 */

/** How long an emailed invitation to a group can be accepted. */
export const GROUP_INVITE_DAYS = 7;

/** A plausible email address: its shape only, never whether an account holds it. */
const EMAIL_SHAPE = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/;

const tokenHash = (token: string) => keyedHash("player-invitation", token);
const emailHash = (email: string) => keyedHash("player-invitation-email", email.trim().toLowerCase());

const ENGLISH = translator("en");
function refuse(code: ErrorCode, status?: number): Refusal & { status?: number } {
  return { ok: false, error: errorText(ENGLISH, code), code, ...(status ? { status } : {}) };
}

/** Every invitation that cannot be used, for whatever reason, is refused in these words. */
export const invitationInvalid = () => refuse("PLAYER_INVITATION_INVALID", 404);

/** The invitee has not said whether they are 18 or over: the invitation page asks, and they accept after. */
export const ageToDeclare = () => refuse("PLAYER_INVITATION_AGE", 409);

/**
 * Accepting an invitation emailed to this account's own address is the account holder's agreement with that one
 * sender, for that one game or group (ADR 0119): the address must be one the account has confirmed
 * (`email_confirmed_at`: proved by a link emailed to it, by Google, or by a password reset), and they must have
 * declared they are 18 or over. It makes nobody findable or invitable by anybody else and changes no setting of theirs.
 *
 * Null when that agreement stands. Otherwise the refusal that says what they can do: say their age (asked on the
 * invitation page, recorded as declared), confirm their address, or, declared under 18, be invited through a group
 * both sides agreed to. A block between them gets the one answer every unusable invitation gets, so nobody learns of
 * it. Only ever called for the account usableInvitation matched, so nothing here is told to anybody else.
 */
export async function ownAddressRefusal(userId: number, invitedBy: number): Promise<(Refusal & { status?: number }) | null> {
  if (userId === invitedBy || (await blockedBetween(invitedBy, userId))) return invitationInvalid();
  // Agreement with the sender counts only where the sender is a declared adult too, as a friend's invitation always
  // required (B175): a child's account never brings an adult it has not met into contact through an address it typed.
  // The same one answer as any unusable link, so nothing is said about the sender's age.
  if ((await declaredAdult(invitedBy)) !== true) return invitationInvalid();
  const who = (await getDb()
    .prepare("SELECT u.email_confirmed_at IS NOT NULL AS confirmed, p.adult FROM users u LEFT JOIN player_profiles p ON p.user_id = u.id WHERE u.id = ?")
    .get(userId)) as { confirmed: boolean; adult: number | null } | undefined;
  if (!who) return invitationInvalid();
  if (who.adult === null || who.adult === undefined) return ageToDeclare();
  if (who.adult !== 1) return refuse("PLAYER_INVITATION_UNDER_18", 403);
  if (!who.confirmed) return refuse("PLAYER_INVITATION_CONFIRM_EMAIL", 403);
  return null;
}

/**
 * The address as typed, trimmed, if it has the shape of one; otherwise a
 * refusal. The inviter's own address is refused too: compared with their own
 * account only, which they know; no other account is looked at.
 */
export async function invitationAddress(inviterId: number, email: unknown): Promise<{ ok: true; email: string } | (Refusal & { status?: number })> {
  const address = typeof email === "string" ? email.trim() : "";
  if (address.length > 200 || !EMAIL_SHAPE.test(address)) return refuse("INVITE_EMAIL_INVALID", 400);
  const me = (await getDb().prepare("SELECT email FROM users WHERE id = ?").get(inviterId)) as { email: string } | undefined;
  if (me && me.email.trim().toLowerCase() === address.toLowerCase()) return refuse("INVITE_EMAIL_SELF", 400);
  return { ok: true, email: address };
}

/** A new link's secret: 24 random bytes. Made before a transaction that may run again, so it is the same either time. */
export const newInvitationToken = () => crypto.randomBytes(24).toString("base64url");

/** SQL: email invitations this person (one `?`) has sent in the last day, accepted or not: every one counts. */
export const EMAIL_INVITES_TODAY = `(SELECT COUNT(*) FROM player_invitations WHERE invited_by = ? AND created_at >= datetime('now', '-1 day'))`;

/** SQL: the row `alias` came from an accepted email invitation, already counted as one (`target` is game_id or group_id). */
export const FROM_EMAIL_INVITATION = (alias: string, target: "game_id" | "group_id") =>
  `EXISTS (SELECT 1 FROM player_invitations i WHERE i.${target} = ${alias}.${target} AND i.used_by = ${alias}.user_id AND i.invited_by = ${alias}.invited_by)`;

/**
 * An invitation by email the host or organiser sees: that one is out, and until when; nothing about who holds the
 * address, and the address itself only to the account that typed it (B298).
 */
export interface EmailInvitation {
  id: number;
  expiresAt: string;
  /** The address it was sent to, for whoever invited only: never whether an account holds it. */
  address?: string;
  /** Withdrawn before it was accepted: shown as such until it would have run out. */
  withdrawn?: true;
  /** A friend's invitation that goes with this player's row (its id): joining a game with a friend (lib/games.ts). */
  pairOf?: number;
}

/**
 * The email invitations out for a game or a group, not yet accepted or run out, and those withdrawn that would not
 * have run out yet; with `viewerId`, the address of each that account sent (B298).
 */
export async function openEmailInvitations(target: { gameId: number } | { groupId: number }, viewerId?: number | null): Promise<EmailInvitation[]> {
  const [column, id] = "gameId" in target ? ["game_id", target.gameId] : ["group_id", target.groupId];
  const rows = (await getDb()
    .prepare(
      `SELECT id, expires_at, revoked_at IS NOT NULL AS withdrawn, pair_player_id, CASE WHEN invited_by = ? THEN address_sealed END AS address_sealed FROM player_invitations
        WHERE ${column} = ? AND used_at IS NULL AND (cancelled_at IS NULL OR revoked_at IS NOT NULL) AND expires_at > datetime('now') ORDER BY id`
    )
    .all(viewerId ?? 0, id)) as { id: number; expires_at: string; withdrawn: boolean; pair_player_id: number | null; address_sealed: string | null }[];
  return rows.map((r) => {
    const address = r.address_sealed ? unseal(r.address_sealed) : null;
    return {
      id: r.id,
      expiresAt: r.expires_at,
      ...(address ? { address } : {}),
      ...(r.withdrawn === true ? { withdrawn: true as const } : {}),
      ...(r.pair_player_id !== null ? { pairOf: Number(r.pair_player_id) } : {}),
    };
  });
}

/** How many email invitations are out for a game, for its limit on invitations waiting for an answer. */
export async function openEmailInvitationCount(gameId: number): Promise<number> {
  const row = (await getDb()
    .prepare("SELECT COUNT(*)::int AS n FROM player_invitations WHERE game_id = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now')")
    .get(gameId)) as { n: number };
  return row.n;
}

/**
 * Record an invitation and queue its email, in the caller's transaction. Any
 * invitation still out to the same address for the same game or group is
 * replaced. Written in the inviter's language: nothing about whoever holds
 * the address is read, so the email is the same whether or not anybody does.
 * Like a password reset's, it belongs to no venue (staff never see it), its
 * text is not kept once sent, and it is not sent once it can no longer be
 * accepted.
 */
export async function issueInvitation(input: {
  target: { gameId: number } | { groupId: number };
  invitedBy: number;
  email: string;
  token: string;
  /** As stored: "YYYY-MM-DD HH:MM:SS", UTC. */
  expiresAt: string;
  subject: Phrase;
  body: Phrase;
  vars: Vars;
  /** A friend's invitation going with this player's row (joining a game with a friend): it holds a place while that row is in. */
  pairPlayerId?: number;
}): Promise<void> {
  const db = getDb();
  const [column, id] = "gameId" in input.target ? ["game_id", input.target.gameId] : ["group_id", input.target.groupId];
  await db
    .prepare(`UPDATE player_invitations SET cancelled_at = datetime('now'), address_sealed = NULL WHERE ${column} = ? AND email_hash = ? AND used_at IS NULL AND cancelled_at IS NULL`)
    .run(id, emailHash(input.email));
  // The address, sealed, for the inviter's own list only (B298; migration 0618): accepting checks its hash, never this.
  const made = await db
    .prepare(`INSERT INTO player_invitations (${column}, invited_by, token_hash, email_hash, expires_at, pair_player_id, address_sealed) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(id, input.invitedBy, tokenHash(input.token), emailHash(input.email), input.expiresAt, input.pairPlayerId ?? null, seal(input.email));
  const locale = await accountLocale(input.invitedBy);
  // The link opens the invitation in the email's language (lib/link-locale.ts).
  const vars = typeof input.vars.link === "string" ? { ...input.vars, link: linkIn(input.vars.link, locale) } : input.vars;
  await enqueue({
    venueId: null,
    kind: "account_email",
    channel: "email",
    recipient: input.email,
    locale,
    subject: input.subject,
    body: input.body,
    vars,
    expiresMinutes: Math.max(1, (Date.parse(`${input.expiresAt.replace(" ", "T")}Z`) - Date.now()) / 60000),
    // Found again by this if the invitation is withdrawn (tellInvitationWithdrawn).
    dedupeKey: invitationMailKey("player", Number(made.lastInsertRowid)),
  });
}

/** An invitation as accepting it finds it. */
export interface InvitationRow {
  id: number;
  gameId: number | null;
  groupId: number | null;
  invitedBy: number;
  /** A friend's invitation: the inviter's own row in the game it goes with (lib/games.ts, joining with a friend). */
  pairPlayerId?: number | null;
}

/**
 * The invitation a link carries, if it can still be used by this account:
 * not used, replaced or run out, sent to the address this account signs in
 * with, and not this account's own. Null for every other reason alike.
 */
export async function usableInvitation(user: { id: number; email: string }, token: unknown): Promise<InvitationRow | null> {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const row = (await getDb()
    .prepare(
      `SELECT id, game_id, group_id, invited_by, email_hash, pair_player_id FROM player_invitations
        WHERE token_hash = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now')`
    )
    .get(tokenHash(token))) as
    | { id: number; game_id: number | null; group_id: number | null; invited_by: number; email_hash: string; pair_player_id: number | null }
    | undefined;
  if (!row || row.email_hash !== emailHash(user.email) || row.invited_by === user.id) return null;
  return { id: row.id, gameId: row.game_id, groupId: row.group_id, invitedBy: row.invited_by, pairPlayerId: row.pair_player_id };
}

/**
 * Spend an invitation, in the caller's transaction, after its game's or
 * group's row is locked. False if it was used, replaced or ran out meanwhile.
 */
export async function claimInvitation(id: number, userId: number): Promise<boolean> {
  const done = await getDb()
    .prepare(
      `UPDATE player_invitations SET used_at = datetime('now'), used_by = ?, address_sealed = NULL
        WHERE id = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now')`
    )
    .run(userId, id);
  return done.changes === 1;
}

/** Invitations long past their time: nothing is left to check against them. */
export async function forgetOldInvitations(): Promise<number> {
  const done = await getDb().prepare("DELETE FROM player_invitations WHERE expires_at < datetime('now', '-2 days')").run();
  return done.changes;
}

export interface GameInvitationPreview {
  kind: "game";
  venue: string;
  date: string;
  startHour: number;
  endHour: number;
  timeZone: string;
  share: number;
  payOnline: boolean;
  courtPaid: boolean;
  paymentMinutes: number | null;
  version: string;
}

export type PlayerInvitationPreview = GameInvitationPreview | { kind: "group" };

/**
 * Preview is read-only and only available to the account matching a live token: what accepting would take, or the
 * refusal accepting would give now (an age to declare, an address to confirm, under 18), so the page can ask for
 * what is missing before the tap. Anything else that cannot be used is the one PLAYER_INVITATION_INVALID.
 */
export async function previewPlayerInvitation(user: { id: number; email: string }, token: unknown): Promise<PlayerInvitationPreview | (Refusal & { status?: number })> {
  const invitation = await usableInvitation(user, token);
  if (!invitation) return invitationInvalid();
  if (invitation.gameId !== null) return (await import("./games")).previewGameInvitation(user, invitation);
  // No group identity or roster is disclosed; acceptance checks the group itself again under its lock.
  const refused = await (await import("./groups")).groupInvitationRefusal(user.id, invitation);
  return refused ?? { kind: "group" };
}

export type PlayerAcceptResult =
  | { ok: true; kind: "game"; gameId: number; status: string }
  | { ok: true; kind: "group"; groupId: number; name: string }
  | (Refusal & { status?: number });

/**
 * Accept an emailed invitation, signed in with the address it was sent to:
 * a game's is taking up a place in it (or asking, or the waiting list), as
 * an invitation by name is; a group's is joining it.
 */
export async function acceptPlayerInvitation(user: { id: number; email: string; phone: string }, token: unknown, expectedTerms?: unknown): Promise<PlayerAcceptResult> {
  const invitation = await usableInvitation(user, token);
  if (!invitation) return invitationInvalid();
  if (invitation.gameId !== null) return (await import("./games")).acceptGameInvitation(user, invitation, expectedTerms);
  return (await import("./groups")).acceptGroupInvitation(user, invitation);
}

/**
 * Turn down an emailed invitation to a game, signed in with the address it was sent to: it can no longer be accepted,
 * and a friend's place it kept is passed on (lib/games.ts declineGameInvitation). Anything that cannot be used, a
 * group's invitation included, gets the one answer.
 */
export async function declinePlayerInvitation(user: { id: number; email: string }, token: unknown): Promise<{ ok: true } | (Refusal & { status?: number })> {
  const invitation = await usableInvitation(user, token);
  if (!invitation || invitation.gameId === null) return invitationInvalid();
  return (await import("./games")).declineGameInvitation(invitation);
}

/** The outbox key of the email that carried an invitation, to find it again if the invitation is withdrawn. */
export const invitationMailKey = (kind: "guest" | "player", id: number) => `${kind}-invitation:${id}`;

/**
 * An invitation just withdrawn, in the withdrawing transaction: its email,
 * if it has not gone yet, never goes (and the link in it is not kept); if it
 * went, the address it went to is sent a short notice that it was withdrawn,
 * in the language the invitation was written in, never saying by whom or
 * why. Nothing about whoever holds the address is read or looked up, so the
 * work is the same whether or not an account holds it.
 */
export async function tellInvitationWithdrawn(mailKey: string, notice: { subject: Phrase; body: Phrase; vars: Vars }): Promise<void> {
  if ((await abandonUnsent([mailKey], "Not sent: the invitation was withdrawn.")) > 0) return;
  const sent = (await getDb().prepare("SELECT recipient, locale FROM messages WHERE dedupe_key = ? AND status = 'sent'").get(mailKey)) as
    | { recipient: string; locale: Locale }
    | undefined;
  if (!sent) return;
  await enqueue({
    venueId: null,
    kind: "account_email",
    channel: "email",
    recipient: sent.recipient,
    locale: sent.locale,
    subject: notice.subject,
    body: notice.body,
    vars: notice.vars,
    dedupeKey: `${mailKey}:withdrawn`,
  });
}

/** Withdrawn now (`changed`), or already withdrawn before: the same answer either way. */
export type WithdrawResult = { ok: true; changed: boolean } | (Refusal & { status: number });

/** No such invitation, or not one this person may withdraw: the same answer, never saying which. */
export const invitationNotFound = (): Refusal & { status: number } => ({ ...refuse("INVITATION_NOT_FOUND"), status: 404 });

/**
 * Withdraw one invitation by email to a game or a group, once the caller has
 * checked who is asking. Under the game's or the group's row lock (`lock`),
 * which accepting takes too, and only while it is open: a withdrawal racing
 * an acceptance is one or the other. Withdrawing one already withdrawn
 * answers the same and changes nothing; one accepted, run out or replaced is
 * refused, changing nothing, an accepted one pointing to taking the person
 * out of the game or the group instead.
 */
export async function withdrawPlayerInvitation(input: {
  id: number;
  target: { gameId: number } | { groupId: number };
  by: number;
  lock: () => Promise<unknown>;
  notice: { subject: Phrase; body: Phrase; vars: Vars };
  /** Run in the same transaction once it is withdrawn: a friend's held place passed on (lib/games.ts). */
  released?: () => Promise<void>;
}): Promise<WithdrawResult> {
  const db = getDb();
  const [column, targetId] = "gameId" in input.target ? ["game_id", input.target.gameId] : ["group_id", input.target.groupId];
  const outcome = await withTransaction(async (): Promise<WithdrawResult> => {
    await input.lock();
    const row = (await db
      .prepare(
        `SELECT used_at, cancelled_at, revoked_at, expires_at > datetime('now') AS live FROM player_invitations
          WHERE id = ? AND ${column} = ? FOR UPDATE`
      )
      .get(input.id, targetId)) as { used_at: string | null; cancelled_at: string | null; revoked_at: string | null; live: boolean } | undefined;
    if (!row) return invitationNotFound();
    if (row.revoked_at !== null) return { ok: true, changed: false };
    if (row.used_at !== null) return { ...refuse("gameId" in input.target ? "INVITATION_ACCEPTED_GAME" : "INVITATION_ACCEPTED_GROUP"), status: 409 };
    if (row.cancelled_at !== null || row.live !== true) return { ...refuse("INVITATION_NOT_PENDING"), status: 409 };
    await db
      .prepare(
        `UPDATE player_invitations SET cancelled_at = datetime('now'), revoked_at = datetime('now'), revoked_by = ?
          WHERE id = ? AND used_at IS NULL AND cancelled_at IS NULL`
      )
      .run(input.by, input.id);
    await tellInvitationWithdrawn(invitationMailKey("player", input.id), input.notice);
    await input.released?.();
    return { ok: true, changed: true };
  });
  if (outcome.ok && outcome.changed) void drainOutbox().catch(() => null);
  return outcome;
}
