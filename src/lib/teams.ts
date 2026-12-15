import crypto from "crypto";
import { getDb, withTransaction } from "./db";
import { isActivity } from "./activities";
import { errorText, translator, type ErrorCode, type Vars } from "./i18n";
import { linkIn } from "./link-locale";
import { baseUrl, enqueue, accountLocale, emailPlayer, drainOutbox, sentences, type Written } from "./outbox";
import { keyedHash } from "./secrets";
import { invitationAddress } from "./player-invitations";
import { INVITES_PER_DAY, invitesToday } from "./games";
import { blockedBetween } from "./player-safety";
import { declaredAdult } from "./player-profiles";
import { ACTS_FOR, actingAccounts, guardianshipOf, participantEvent, restrictedFrom, TEAM_MEMBER_FOR, TEAM_MEMBER_REACHABLE, teamMemberArgs } from "./participants";
import { entrantMembership, entrantVenueRefusal } from "./competition-entrants";
import { categoryRefusal, categoryRefusalFor, isPartnerGender, type Category } from "./who";
import { isValidDateString, todayISO } from "./time";
import type { Refusal } from "./types";

/**
 * Teams that persist across events (docs/features/tournaments.md#teams;
 * migration 0269).
 *
 * A team is an entity of its own: a name, a sport, a captain, and members who
 * joined with their own accounts. It holds no court and no money. Tournaments
 * and team leagues take entries that name a team, and the roster for that
 * event is picked from the members, each checked against the event's rules
 * (`rosterRefusal`): an age range and a women's or men's category by what the
 * member declared (their word, never verified), a members-only or private
 * venue by the member's own standing there. The level is shown, not enforced,
 * as for every event.
 *
 * **Who joins how.** A member joins by accepting an invitation (by email, or a
 * link the captain shares, single use, run out after a fortnight), so both
 * sides have agreed; nobody is added. Being invited is for declared adults only
 * (ADR 0016), and every invitation that cannot be used is refused in the same
 * words, so an address is never shown to have an account. A child is never
 * invited and never has an account here: they are a participant their guardian
 * manages (ADR 0022/0023), put on a team only by the guardian's account (the
 * guardian accepting for them, or a captain adding their own child), whose
 * agreement is recorded as declared, never verified. The place is the child's
 * (ADR 0102): whoever acts for the child now, any of their guardians, sees it
 * and acts on it; the account that enrolled them (`acting_user_id`) is kept as
 * history and has no say once it no longer acts for them. A child nobody acts
 * for stays on the team, flagged as needing a guardian. A child's name is
 * shown to the captain and to their own guardians only; to other members, and
 * to anybody outside the team, the child is "a junior player", and so to a
 * captain whom a safeguarding step keeps from the child (`restrictedFrom`).
 *
 * **Who sees what.** Members see the team and its roster; anybody sees only its
 * name and sport, and only if the captain published it. An event a team is
 * entered in shows the name the captain entered it as (the captain's act),
 * as a typed team always did.
 *
 * **Captaincy is accepted, never handed over** (ADR 0102, decided 11 December
 * 2026). The captain asks a member with an account of their own who has said
 * they are an adult (never a child); that member becomes captain only by
 * accepting, and until then the captain stays captain. The captain may
 * withdraw the request and the member may decline; it lapses if the member
 * leaves, is taken off or erased, or no longer says they are an adult. A team
 * whose captain's account is erased has no captain until a member it asks
 * accepts (`askNextCaptain`).
 */

export const MAX_TEAMS_PER_CAPTAIN = 5;
export const TEAM_MAX_MEMBERS = 40;
export const TEAM_INVITE_DAYS = 14;
/** What a member who left or was taken off declared is kept this long, then cleared; the place itself stays for their history (B118). */
export const LEFT_MEMBER_KEEP_DAYS = 365;

export type TeamRefusal = Refusal & { status?: number };
export type TeamResult<T> = { ok: true; value: T } | TeamRefusal;

const ENGLISH = translator("en");
/** A refusal with its code, so every language says it, and the status a route answers with. */
export function teamRefusal(code: ErrorCode, vars: Record<string, string | number> = {}, status = 409): TeamRefusal {
  return { ok: false, error: errorText(ENGLISH, code, vars), code, ...(Object.keys(vars).length > 0 ? { vars } : {}), status };
}
const notFound = () => teamRefusal("TM_NOT_FOUND", {}, 404);
const invitationInvalid = () => teamRefusal("TM_INVITE_INVALID", {}, 404);

export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

export type MemberRole = "captain" | "member";

/** A person on a team, as the one looking may see them. */
export interface TeamMember {
  id: number;
  role: MemberRole;
  /** A first name for an adult; for a child, their name only to the captain and their own guardians ("a junior player" otherwise: `name` is null). */
  name: string | null;
  junior: boolean;
  /** Is this you, or somebody you act for? */
  mine: boolean;
  /** Said a date of birth / woman or man, for an event that asks (never shown: only whether). */
  birthDeclared: boolean;
  genderDeclared: boolean;
  /** For a child you act for now: the participant (never to a captain who does not: the roster is managed by the member's id). */
  participantId?: number;
  /** To the captain: a child nobody acts for now (their guardian's authority ended), kept on the team for review. Nothing else is said. */
  needsGuardian?: boolean;
  joinedAt: string;
}

export interface TeamInvitationOut {
  id: number;
  kind: "email" | "link";
  expiresAt: string;
}

export interface Team {
  id: number;
  name: string;
  sport: string;
  venueId: number | null;
  venueName: string | null;
  groupId: number | null;
  groupName: string | null;
  description: string | null;
  published: boolean;
  status: "active" | "archived";
  captainName: string | null;
  members: number;
  /** Members only. */
  roster?: TeamMember[];
  /** The people on it this account is, or acts for. Empty for anybody else. */
  mine?: { memberId: number; participantId: number | null; role: MemberRole }[];
  isCaptain?: boolean;
  /** For the captain: invitations out and not yet used. */
  invitations?: TeamInvitationOut[];
  /**
   * An open request that a member become the captain (ADR 0102, decided 11 December 2026: captaincy is accepted, never handed
   * over): to the captain, whom they asked and since when; to the member asked, that it is them and who asked (`by` null: the app
   * asked, the team having no captain). Nobody else sees it.
   */
  captainProposal?: { memberId: number; name: string; at: string; toYou: boolean; by: string | null };
  /** To somebody who was on the team (or a child they act for was) and is no longer: the team's name and sport only, and its history of their time on it (B118). */
  former?: boolean;
}

interface TeamRow {
  id: number;
  name: string;
  sport: string;
  venue_id: number | null;
  venue_name: string | null;
  group_id: number | null;
  group_name: string | null;
  description: string | null;
  published: boolean;
  status: "active" | "archived";
  captain_user_id: number | null;
  captain_name: string | null;
  members: number;
}

const TEAM_SELECT = `
  SELECT t.id, t.name, t.sport, t.venue_id, v.name AS venue_name, t.group_id, g.name AS group_name, t.description, t.published, t.status,
         t.captain_user_id, u.name AS captain_name,
         (SELECT COUNT(*)::int FROM team_members m WHERE m.team_id = t.id AND m.status = 'member') AS members
    FROM teams t
    LEFT JOIN venues v ON v.id = t.venue_id
    LEFT JOIN community_groups g ON g.id = t.group_id
    LEFT JOIN users u ON u.id = t.captain_user_id`;

const toTeam = (r: TeamRow): Team => ({
  id: r.id,
  name: r.name,
  sport: r.sport,
  venueId: r.venue_id,
  venueName: r.venue_name,
  groupId: r.group_id,
  groupName: r.group_name,
  description: r.description,
  published: r.published === true,
  status: r.status,
  captainName: r.captain_name ? firstName(r.captain_name) : null,
  members: r.members,
});

export async function teamRow(id: number): Promise<(Team & { captainUserId: number | null }) | null> {
  const r = (await getDb().prepare(`${TEAM_SELECT} WHERE t.id = ?`).get(id)) as TeamRow | undefined;
  return r ? { ...toTeam(r), captainUserId: r.captain_user_id } : null;
}

interface MemberRow {
  id: number;
  team_id: number;
  user_id: number | null;
  participant_id: number | null;
  acting_user_id: number | null;
  role: MemberRole;
  status: "member" | "left" | "removed";
  birth_date: string | null;
  gender: "woman" | "man" | null;
  agreed_at: string | null;
  joined_at: string;
  user_name: string | null;
  participant_name: string | null;
  /** Whether an account is behind the member now: their own, or for a child any account that acts for them now (ADR 0102). */
  reachable: boolean;
}

const MEMBER_SELECT = `
  SELECT m.id, m.team_id, m.user_id, m.participant_id, m.acting_user_id, m.role, m.status, m.birth_date, m.gender, m.agreed_at, m.joined_at,
         u.name AS user_name, p.display_name AS participant_name, ${TEAM_MEMBER_REACHABLE("m")} AS reachable
    FROM team_members m
    LEFT JOIN users u ON u.id = m.user_id
    LEFT JOIN participants p ON p.id = m.participant_id`;

async function memberRow(id: number): Promise<MemberRow | undefined> {
  return (await getDb().prepare(`${MEMBER_SELECT} WHERE m.id = ?`).get(id)) as MemberRow | undefined;
}

async function liveMembers(teamId: number): Promise<MemberRow[]> {
  return (await getDb().prepare(`${MEMBER_SELECT} WHERE m.team_id = ? AND m.status = 'member' ORDER BY (m.role = 'captain') DESC, m.id`).all(teamId)) as MemberRow[];
}

/**
 * The members of a team this account is, or acts for now: a child on the team whom it acts for now, whoever enrolled them, so a
 * guardian whose guardianship was revoked or suspended sees and does nothing as the child's, and any other guardian of the child does
 * (S41, ADR 0102). Every check of whether an account is on a team, or which of its members are its own, goes through here.
 */
async function myMembers(teamId: number, userId: number): Promise<MemberRow[]> {
  return (await getDb()
    .prepare(`${MEMBER_SELECT} WHERE m.team_id = ? AND m.status = 'member' AND ${TEAM_MEMBER_FOR("m")} ORDER BY m.id`)
    .all(teamId, ...teamMemberArgs(userId))) as MemberRow[];
}

// ------------------------------------------------------------ what people see

/** Rows this account was, or acts for now, that are no longer on the team (left or taken off): its former places (B118). */
async function formerMembers(teamId: number, userId: number): Promise<MemberRow[]> {
  return (await getDb()
    .prepare(`${MEMBER_SELECT} WHERE m.team_id = ? AND m.status IN ('left', 'removed') AND ${TEAM_MEMBER_FOR("m")} ORDER BY m.id`)
    .all(teamId, ...teamMemberArgs(userId))) as MemberRow[];
}

/**
 * One team as this person may see it: its members see the roster (a child
 * named only to the captain and their own guardians, and not to a captain a
 * safeguarding step keeps from the child); somebody who was on it and is no
 * longer sees its name and sport (and what anybody sees, if it is published),
 * to read its history of their time (`former`, B118); anybody else sees a published, active team by name and
 * sport, and nothing else; a team not published is not found for anybody who
 * is not on it.
 */
export async function teamView(teamId: number, viewerId: number | null): Promise<Team | null> {
  const base = await teamRow(teamId);
  if (!base) return null;
  const { captainUserId, ...team } = base;
  const mine = viewerId === null ? [] : await myMembers(teamId, viewerId);
  if (mine.length === 0) {
    const bare = { id: team.id, name: team.name, sport: team.sport, venueId: null, venueName: null, groupId: null, groupName: null, description: null, captainName: null, members: 0 };
    // What anybody sees of a published, active team: its name, sport and venue.
    const shown = team.published && team.status === "active" ? { ...bare, venueId: team.venueId, venueName: team.venueName } : null;
    // Somebody who was on it sees no less than that, and its history of their time.
    if (viewerId !== null && (await formerMembers(teamId, viewerId)).length > 0) return { ...(shown ?? bare), published: team.published, status: team.status, former: true };
    if (!shown) return null;
    return { ...shown, published: true, status: "active" };
  }
  const captain = viewerId !== null && captainUserId === viewerId;
  const ownIds = new Set(mine.map((m) => m.id));
  const live = await liveMembers(teamId);
  // A safeguarding step on the captain's own guardianship of a child outranks the captain's sight of that child (ADR 0102).
  const kept = captain ? await restrictedFrom(viewerId!, live.filter((m) => m.participant_id !== null && !ownIds.has(m.id)).map((m) => m.participant_id!)) : new Set<number>();
  const roster = live.map((m) => {
    const junior = m.participant_id !== null;
    const own = ownIds.has(m.id);
    const named = own || (captain && !kept.has(m.participant_id ?? 0));
    return {
      id: m.id,
      role: m.role,
      name: junior ? (named ? m.participant_name : null) : m.user_name ? firstName(m.user_name) : null,
      junior,
      mine: own,
      birthDeclared: m.birth_date !== null,
      genderDeclared: m.gender !== null,
      ...(junior && own ? { participantId: m.participant_id! } : {}),
      ...(junior && captain && !m.reachable ? { needsGuardian: true } : {}),
      joinedAt: m.joined_at,
    } satisfies TeamMember;
  });
  const proposal = await openProposal(teamId);
  const askedMe = proposal !== null && proposal.userId === viewerId;
  return {
    ...team,
    roster,
    mine: mine.map((m) => ({ memberId: m.id, participantId: m.participant_id, role: m.role })),
    isCaptain: captain,
    ...(captain ? { invitations: await openInvitations(teamId) } : {}),
    ...(proposal && (captain || askedMe)
      ? { captainProposal: { memberId: proposal.memberId, name: firstName(proposal.name), at: proposal.at, toYou: askedMe, by: proposal.byName ? firstName(proposal.byName) : null } }
      : {}),
  };
}

/** Every team this account is on, or acts for a child who is now: active first, then archived. */
export async function myTeams(userId: number): Promise<Team[]> {
  const ids = (await getDb()
    .prepare(
      `SELECT DISTINCT t.id, t.status FROM teams t JOIN team_members m ON m.team_id = t.id
        WHERE m.status = 'member' AND ${TEAM_MEMBER_FOR("m")} ORDER BY t.status, t.id`
    )
    .all(...teamMemberArgs(userId))) as { id: number }[];
  const out: Team[] = [];
  for (const { id } of ids) {
    const t = await teamView(id, userId);
    if (t) out.push(t);
  }
  return out;
}

/** The teams this account captains, active, for choosing one to enter an event. */
export async function captainedTeams(userId: number, sport?: string): Promise<{ id: number; name: string; sport: string; members: number }[]> {
  const rows = (await getDb()
    .prepare(
      `${TEAM_SELECT} WHERE t.captain_user_id = ? AND t.status = 'active' ${sport ? "AND t.sport = ?" : ""} ORDER BY t.name`
    )
    .all(...(sport ? [userId, sport] : [userId]))) as TeamRow[];
  return rows.map((r) => ({ id: r.id, name: r.name, sport: r.sport, members: r.members }));
}

// ------------------------------------------------------------ making and changing one

function cleanName(v: unknown): string | null {
  const name = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
  return name.length >= 3 && name.length <= 60 ? name : null;
}

/** Only a declared adult runs a team: it invites people, and being invited is for adults (ADR 0016). */
async function adultRefusal(userId: number): Promise<TeamRefusal | null> {
  return (await declaredAdult(userId)) === true ? null : teamRefusal("TM_ADULT_ONLY", {}, 403);
}

export interface TeamInput {
  name?: unknown;
  sport?: unknown;
  venueId?: unknown;
  groupId?: unknown;
  description?: unknown;
  published?: unknown;
}

async function placeRefusals(userId: number, input: TeamInput): Promise<TeamRefusal | { venueId: number | null; groupId: number | null }> {
  let venueId: number | null = null;
  if (input.venueId !== undefined && input.venueId !== null && input.venueId !== "") {
    const id = Number(input.venueId);
    const found = Number.isInteger(id) ? await getDb().prepare("SELECT 1 FROM venues WHERE id = ?").get(id) : undefined;
    if (!found) return teamRefusal("TM_VENUE", {}, 400);
    venueId = id;
  }
  let groupId: number | null = null;
  if (input.groupId !== undefined && input.groupId !== null && input.groupId !== "") {
    const id = Number(input.groupId);
    const mine = Number.isInteger(id)
      ? await getDb().prepare("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ? AND status = 'member'").get(id, userId)
      : undefined;
    if (!mine) return teamRefusal("TM_GROUP", {}, 400);
    groupId = id;
  }
  return { venueId, groupId };
}

/** A new team, its creator the captain and its first member. */
export async function createTeam(userId: number, input: TeamInput): Promise<TeamResult<Team>> {
  const adult = await adultRefusal(userId);
  if (adult) return adult;
  const name = cleanName(input.name);
  if (!name) return teamRefusal("TM_NAME", {}, 400);
  if (typeof input.sport !== "string" || !(await isActivity(input.sport))) return teamRefusal("TM_SPORT", {}, 400);
  const place = await placeRefusals(userId, input);
  if ("ok" in place) return place;
  const description = typeof input.description === "string" ? input.description.trim().slice(0, 500) || null : null;
  return withTransaction(async (): Promise<TeamResult<Team>> => {
    const db = getDb();
    // One captain's teams are counted and made together, under their own row.
    await db.prepare("SELECT id FROM users WHERE id = ? FOR UPDATE").get(userId);
    const { n } = (await db.prepare("SELECT COUNT(*)::int AS n FROM teams WHERE captain_user_id = ? AND status = 'active'").get(userId)) as { n: number };
    if (n >= MAX_TEAMS_PER_CAPTAIN) return teamRefusal("TM_TOO_MANY", { n: MAX_TEAMS_PER_CAPTAIN });
    const same = await db.prepare("SELECT 1 FROM teams WHERE captain_user_id = ? AND status = 'active' AND lower(name) = lower(?)").get(userId, name);
    if (same) return teamRefusal("TM_NAME_TAKEN");
    const made = (await db
      .prepare("INSERT INTO teams (name, sport, venue_id, group_id, captain_user_id, description, published) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id")
      .get(name, input.sport, place.venueId, place.groupId, userId, description, input.published === true)) as { id: number };
    await db.prepare("INSERT INTO team_members (team_id, user_id, role, status) VALUES (?, ?, 'captain', 'member')").run(made.id, userId);
    return { ok: true, value: (await teamView(made.id, userId))! };
  });
}

/** The captain's changes to the team: its name, details, venue, group and whether it is published. */
export async function updateTeam(userId: number, teamId: number, input: TeamInput): Promise<TeamResult<Team>> {
  const team = await teamRow(teamId);
  if (!team || !(await myMembers(teamId, userId)).length) return notFound();
  if (team.captainUserId !== userId) return teamRefusal("TM_CAPTAIN_ONLY", {}, 403);
  if (team.status !== "active") return teamRefusal("TM_ARCHIVED");
  const sets: string[] = [];
  const args: (string | number | boolean | null)[] = [];
  if (input.name !== undefined) {
    const name = cleanName(input.name);
    if (!name) return teamRefusal("TM_NAME", {}, 400);
    const same = await getDb().prepare("SELECT 1 FROM teams WHERE captain_user_id = ? AND status = 'active' AND lower(name) = lower(?) AND id <> ?").get(userId, name, teamId);
    if (same) return teamRefusal("TM_NAME_TAKEN");
    sets.push("name = ?");
    args.push(name);
  }
  if (input.description !== undefined) {
    sets.push("description = ?");
    args.push(typeof input.description === "string" ? input.description.trim().slice(0, 500) || null : null);
  }
  if (input.venueId !== undefined || input.groupId !== undefined) {
    const place = await placeRefusals(userId, { venueId: input.venueId ?? team.venueId, groupId: input.groupId ?? team.groupId });
    if ("ok" in place) return place;
    if (input.venueId !== undefined) {
      sets.push("venue_id = ?");
      args.push(place.venueId);
    }
    if (input.groupId !== undefined) {
      sets.push("group_id = ?");
      args.push(place.groupId);
    }
  }
  if (input.published !== undefined) {
    sets.push("published = ?");
    args.push(input.published === true);
  }
  if (sets.length > 0) await getDb().prepare(`UPDATE teams SET ${sets.join(", ")} WHERE id = ?`).run(...args, teamId);
  return { ok: true, value: (await teamView(teamId, userId))! };
}

// ------------------------------------------------------------ telling people

/**
 * An email to the account behind a member: a child's goes to every account that acts for the child now (any of their guardians,
 * whoever enrolled them), saying whose it is, and to nobody who no longer does (S41, ADR 0102). A child nobody acts for is told
 * nothing: the captain sees that they need a guardian.
 */
async function tellMember(m: MemberRow, venueId: number | null, subject: Written, body: Written, link: string, decision = false): Promise<void> {
  const to = m.participant_id !== null ? await actingAccounts(m.participant_id) : m.user_id !== null ? [m.user_id] : [];
  const forName = m.participant_id !== null ? m.participant_name : null;
  for (const userId of to)
    await emailPlayer({
      venueId,
      userId,
      subject,
      body: (tr) => sentences(tr, forName && tr("tm.mail.for", { name: forName }), body(tr)),
      link,
      decision,
    });
}

/** How a child is named to the team's captain: by name, unless a safeguarding step keeps that captain from the child (ADR 0102). */
async function childNameForCaptain(teamId: number, participantId: number, name: string): Promise<string | null> {
  const t = await teamRow(teamId);
  if (t?.captainUserId && (await restrictedFrom(t.captainUserId, [participantId])).has(participantId)) return null;
  return name;
}

/**
 * Names of a team's people as `viewerId` may be told them, in a refusal or on an entry of theirs (ADR 0102): an adult's as recorded;
 * a child's only to the team's captain (unless a safeguarding step keeps that captain from the child, `restrictedFrom`) and to an
 * account that acts for the child now; to anybody else, a former captain or a former guardian among them, "a junior player".
 */
export async function namesAsSeenBy(teamId: number | null, viewerId: number, rows: { participantId: number | null; name: string }[]): Promise<string[]> {
  const ids = [...new Set(rows.map((r) => r.participantId).filter((x): x is number => x !== null))];
  if (ids.length === 0) return rows.map((r) => r.name);
  const captain = teamId !== null && (await teamRow(teamId))?.captainUserId === viewerId;
  const kept = captain ? await restrictedFrom(viewerId, ids) : new Set<number>();
  const own = new Set(
    ((await getDb()
      .prepare(`SELECT p.id FROM participants p WHERE p.id IN (${ids.map(() => "?").join(",")}) AND ${ACTS_FOR("p")}`)
      .all(...ids, viewerId, viewerId)) as { id: number }[]).map((r) => Number(r.id))
  );
  return rows.map((r) => (r.participantId === null || own.has(r.participantId) || (captain && !kept.has(r.participantId)) ? r.name : ENGLISH("rt.junior")));
}

/**
 * The roster of names on a tournament entry that names a team, as the account that made the entry may see it now: a child named only
 * while it is the team's captain and not kept from the child, or acts for them (`namesAsSeenBy`). Null for an entry naming no team.
 */
export async function entryRosterAsSeenBy(entryId: number, viewerId: number): Promise<string[] | null> {
  const rows = (await getDb()
    .prepare(
      `SELECT x.name, m.participant_id, e.team_id FROM tournament_entry_members x JOIN tournament_entries e ON e.id = x.entry_id
         LEFT JOIN team_members m ON m.id = x.team_member_id WHERE x.entry_id = ? ORDER BY x.id`
    )
    .all(entryId)) as { name: string; participant_id: number | null; team_id: number | null }[];
  if (rows.length === 0) return null;
  return namesAsSeenBy(rows[0].team_id, viewerId, rows.map((r) => ({ participantId: r.participant_id, name: r.name })));
}

/** Everybody on the team (a child's guardian for them) is told, but for the one who acted. */
export async function tellTeam(teamId: number, subject: Written, body: Written, opts: { except?: number[]; link?: string } = {}): Promise<void> {
  const t = await teamRow(teamId);
  if (!t) return;
  for (const m of await liveMembers(teamId)) {
    if (opts.except?.includes(m.id)) continue;
    await tellMember(m, null, subject, body, opts.link ?? `${baseUrl()}/teams/${teamId}`);
  }
}

async function tellCaptain(teamId: number, subject: Written, body: Written): Promise<void> {
  const t = await teamRow(teamId);
  if (!t?.captainUserId) return;
  await emailPlayer({ venueId: null, userId: t.captainUserId, subject, body, link: `${baseUrl()}/teams/${teamId}` });
}

// ------------------------------------------------------------ invitations

const tokenHash = (token: string) => keyedHash("team-invitation", token);
const emailHash = (email: string) => keyedHash("team-invitation-email", email.trim().toLowerCase());
const newToken = () => crypto.randomBytes(24).toString("base64url");

async function teamInvitesToday(userId: number): Promise<number> {
  const row = (await getDb()
    .prepare("SELECT COUNT(*)::int AS n FROM team_invitations WHERE invited_by = ? AND created_at >= datetime('now', '-1 day')")
    .get(userId)) as { n: number };
  return row.n;
}

/** Invitations count against the one daily limit, with those to games and groups. */
async function overInviteLimit(userId: number): Promise<boolean> {
  return (await invitesToday(userId)) + (await teamInvitesToday(userId)) >= INVITES_PER_DAY;
}

async function openInvitations(teamId: number): Promise<TeamInvitationOut[]> {
  const rows = (await getDb()
    .prepare("SELECT id, kind, expires_at FROM team_invitations WHERE team_id = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now') ORDER BY id")
    .all(teamId)) as { id: number; kind: "email" | "link"; expires_at: string }[];
  return rows.map((r) => ({ id: r.id, kind: r.kind, expiresAt: r.expires_at }));
}

/** The captain of an active team, or why not (a refusal that does not say whether the team exists to anybody else). */
async function captainOf(userId: number, teamId: number): Promise<TeamResult<{ name: string; full: boolean }>> {
  const team = await teamRow(teamId);
  if (!team || !(await myMembers(teamId, userId)).length) return notFound();
  if (team.captainUserId !== userId) return teamRefusal("TM_CAPTAIN_ONLY", {}, 403);
  if (team.status !== "active") return teamRefusal("TM_ARCHIVED");
  return { ok: true, value: { name: team.name, full: team.members >= TEAM_MAX_MEMBERS } };
}

const expiry = async () => ((await getDb().prepare(`SELECT datetime('now', '+${TEAM_INVITE_DAYS} days') AS at`).get()) as { at: string }).at;

/**
 * The captain inviting somebody by email. The address is never looked up:
 * whoever holds it and whether or not they may be invited, the answer and the
 * work done are the same (docs/architecture/security.md#no-account-enumeration).
 * The email carries a single-use link; the captain sees "invited" and when it
 * runs out, never who.
 */
export async function inviteByEmail(captainId: number, teamId: number, email: unknown): Promise<TeamResult<{ invitations: TeamInvitationOut[] }>> {
  const cap = await captainOf(captainId, teamId);
  if (!cap.ok) return cap;
  const address = await invitationAddress(captainId, email);
  if (!address.ok) return { ...address, status: 400 };
  if (await overInviteLimit(captainId)) return teamRefusal("TM_INVITES_TODAY", {}, 429);
  const token = newToken();
  const expiresAt = await expiry();
  const by = (await getDb().prepare("SELECT name FROM users WHERE id = ?").get(captainId)) as { name: string };
  await withTransaction(async () => {
    const db = getDb();
    await db.prepare("SELECT id FROM teams WHERE id = ? FOR UPDATE").get(teamId);
    // Inviting the same address again replaces the link.
    await db.prepare("UPDATE team_invitations SET cancelled_at = datetime('now') WHERE team_id = ? AND email_hash = ? AND used_at IS NULL AND cancelled_at IS NULL").run(teamId, emailHash(address.email));
    await db
      .prepare("INSERT INTO team_invitations (team_id, invited_by, kind, token_hash, email_hash, expires_at) VALUES (?, ?, 'email', ?, ?, ?)")
      .run(teamId, captainId, tokenHash(token), emailHash(address.email), expiresAt);
    const locale = await accountLocale(captainId);
    await enqueue({
      venueId: null,
      kind: "account_email",
      channel: "email",
      recipient: address.email,
      locale,
      subject: "tm.mail.invite.s",
      body: "tm.mail.invite.b",
      vars: { by: firstName(by.name), team: cap.value.name, days: TEAM_INVITE_DAYS, link: linkIn(`${baseUrl()}/team-invitation?token=${token}`, locale) },
      expiresMinutes: TEAM_INVITE_DAYS * 24 * 60,
    });
  });
  void drainOutbox().catch(() => null);
  return { ok: true, value: { invitations: await openInvitations(teamId) } };
}

/**
 * A link the captain shares however they like (a message, WhatsApp), shown
 * once: only its hash is kept. Whoever opens it signed in, a declared adult,
 * may accept it, once.
 */
export async function createInviteLink(captainId: number, teamId: number): Promise<TeamResult<{ link: string; expiresAt: string; invitations: TeamInvitationOut[] }>> {
  const cap = await captainOf(captainId, teamId);
  if (!cap.ok) return cap;
  if (await overInviteLimit(captainId)) return teamRefusal("TM_INVITES_TODAY", {}, 429);
  const token = newToken();
  const expiresAt = await expiry();
  await getDb()
    .prepare("INSERT INTO team_invitations (team_id, invited_by, kind, token_hash, expires_at) VALUES (?, ?, 'link', ?, ?)")
    .run(teamId, captainId, tokenHash(token), expiresAt);
  return { ok: true, value: { link: `${baseUrl()}/team-invitation?token=${token}`, expiresAt, invitations: await openInvitations(teamId) } };
}

/** The captain withdrawing an invitation not yet used: its link then fails like any other that cannot be used. */
export async function withdrawInvitation(captainId: number, teamId: number, invitationId: unknown): Promise<TeamResult<{ invitations: TeamInvitationOut[] }>> {
  const cap = await captainOf(captainId, teamId);
  if (!cap.ok) return cap;
  if (!Number.isInteger(invitationId)) return invitationInvalid();
  const done = await getDb()
    .prepare("UPDATE team_invitations SET cancelled_at = datetime('now') WHERE id = ? AND team_id = ? AND used_at IS NULL AND cancelled_at IS NULL")
    .run(invitationId as number, teamId);
  if (done.changes !== 1) return invitationInvalid();
  return { ok: true, value: { invitations: await openInvitations(teamId) } };
}

interface InvitationRow {
  id: number;
  team_id: number;
  invited_by: number | null;
  kind: "email" | "link";
  email_hash: string | null;
}

/**
 * Which invitation is meant: the token its link carries, or, for an invitation by email, its number as the invitee's
 * own teams page lists it (`pendingInvitationsFor`). The number is only ever good for the account whose proved email
 * it was sent to, so it is no way in for anybody else.
 */
export type InvitationRef = unknown; // a token (string), or { invitationId }

const byNumber = (ref: unknown): ref is { invitationId: unknown } => typeof ref === "object" && ref !== null && "invitationId" in ref;

/** The account's email once it has proved it (`users.email_confirmed_at`), else null. */
async function provedEmail(userId: number): Promise<string | null> {
  const row = (await getDb().prepare("SELECT email FROM users WHERE id = ? AND email_confirmed_at IS NOT NULL").get(userId)) as { email: string | null } | undefined;
  return row?.email ? row.email : null;
}

/** The invitation meant, if this account may use it now; null for every other reason alike. */
async function usableInvitation(user: { id: number; email: string }, ref: InvitationRef): Promise<InvitationRow | null> {
  if (byNumber(ref)) return invitationToMe(user, ref.invitationId);
  const token = ref;
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const row = (await getDb()
    .prepare(
      `SELECT id, team_id, invited_by, kind, email_hash FROM team_invitations
        WHERE token_hash = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now')`
    )
    .get(tokenHash(token))) as InvitationRow | undefined;
  if (!row || row.invited_by === null || row.invited_by === user.id) return null;
  if (row.kind === "email" && row.email_hash !== emailHash(user.email)) return null;
  return row;
}

/**
 * An invitation by email, by its number, to this account: sent to the address the account has proved, not used,
 * withdrawn or run out, and not its own. Without a proved address there is none: an address only typed in is no proof
 * that the mail was theirs to read.
 */
async function invitationToMe(user: { id: number }, invitationId: unknown): Promise<InvitationRow | null> {
  if (!Number.isInteger(invitationId) || (invitationId as number) <= 0) return null;
  const address = await provedEmail(user.id);
  if (!address) return null;
  const row = (await getDb()
    .prepare(
      `SELECT id, team_id, invited_by, kind, email_hash FROM team_invitations
        WHERE id = ? AND kind = 'email' AND email_hash = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now')`
    )
    .get(invitationId as number, emailHash(address))) as InvitationRow | undefined;
  if (!row || row.invited_by === null || row.invited_by === user.id) return null;
  return row;
}

export interface PendingTeamInvitation {
  id: number;
  team: string;
  sport: string;
  /** The captain's first name. */
  by: string;
  expiresAt: string;
}

/**
 * The invitations by email waiting for this account, for its own teams page: those sent to the address it has proved
 * that it may accept now (`mayAccept`: a declared adult, not across a block, the team still active and captained by
 * whoever invited). What each says is what its link would show; accepting is `acceptInvitation` with its number, by
 * the same rules as the link (staging walk of 15 December 2026, B231). A link shared by other means is not listed: it
 * names nobody.
 */
export async function pendingInvitationsFor(user: { id: number }): Promise<PendingTeamInvitation[]> {
  const address = await provedEmail(user.id);
  if (!address) return [];
  const rows = (await getDb()
    .prepare(
      `SELECT i.id, i.team_id, i.invited_by, i.kind, i.email_hash, i.expires_at, t.name AS team, t.sport, u.name AS by_name
         FROM team_invitations i JOIN teams t ON t.id = i.team_id JOIN users u ON u.id = i.invited_by
        WHERE i.kind = 'email' AND i.email_hash = ? AND i.used_at IS NULL AND i.cancelled_at IS NULL AND i.expires_at > datetime('now')
          AND i.invited_by <> ?
        ORDER BY i.id`
    )
    .all(emailHash(address), user.id)) as (InvitationRow & { expires_at: string; team: string; sport: string; by_name: string })[];
  const out: PendingTeamInvitation[] = [];
  for (const r of rows) {
    if (!(await mayAccept(user, r))) continue;
    out.push({ id: Number(r.id), team: r.team, sport: r.sport, by: firstName(r.by_name), expiresAt: r.expires_at });
  }
  return out;
}

/** May this account be invited by this captain: a declared adult, not across a block, to a team that is still there and has room. */
async function mayAccept(user: { id: number }, inv: InvitationRow): Promise<boolean> {
  if ((await declaredAdult(user.id)) !== true) return false;
  if (inv.invited_by !== null && (await blockedBetween(inv.invited_by, user.id))) return false;
  const team = await teamRow(inv.team_id);
  return !!team && team.status === "active" && team.captainUserId === inv.invited_by;
}

export interface InvitationPreview {
  team: string;
  sport: string;
  by: string;
  /** The people this account manages, who could be put on the team instead of the account holder. */
  canActFor: { participantId: number; name: string }[];
  /** Sent to this account's address, so it can be declined (`declineInvitation`); a shared link cannot be. */
  byEmail: boolean;
}

/**
 * What an invitation is for, to the account it is for: the team's name, the
 * captain's first name, and the people they manage (a child is put on a team
 * by the guardian, through this). Anything that cannot be used is refused in
 * the same words.
 */
export async function previewInvitation(user: { id: number; email: string }, token: InvitationRef): Promise<TeamResult<InvitationPreview>> {
  const inv = await usableInvitation(user, token);
  if (!inv || !(await mayAccept(user, inv))) return invitationInvalid();
  const team = (await teamRow(inv.team_id))!;
  const by = (await getDb().prepare("SELECT name FROM users WHERE id = ?").get(inv.invited_by!)) as { name: string };
  const { guardianshipsOf } = await import("./participants");
  const kids = await guardianshipsOf(user.id);
  return { ok: true, value: { team: team.name, sport: team.sport, by: firstName(by.name), canActFor: kids.map((k) => ({ participantId: k.participant.id, name: k.participant.displayName })), byEmail: inv.kind === "email" } };
}

/**
 * Decline an invitation by email, signed in with the account it is for: the invitee alone, by its number on their teams page
 * or the token its email carries, found as accepting finds it (`usableInvitation`). Being an adult, a block or the team's state
 * are no bar: saying no is always theirs. It is closed as a withdrawn one is, and recorded as declined, by whom and when
 * (migration 0516). A link shared by other means names nobody and may be meant for others too, so it is not declined: it runs
 * out, or the captain withdraws it. The captain may invite again; nothing else is said to them.
 */
export async function declineInvitation(user: { id: number; email: string }, ref: InvitationRef): Promise<TeamResult<{ declined: true }>> {
  const inv = await usableInvitation(user, ref);
  if (!inv || inv.kind !== "email") return invitationInvalid();
  const done = await getDb()
    .prepare(
      `UPDATE team_invitations SET cancelled_at = datetime('now'), declined_at = datetime('now'), declined_by = ?
        WHERE id = ? AND kind = 'email' AND used_at IS NULL AND cancelled_at IS NULL`
    )
    .run(user.id, inv.id);
  if (done.changes !== 1) return invitationInvalid();
  return { ok: true, value: { declined: true } };
}

/** What a member says about themselves, only so an event's age range and category can be checked: their word. */
export interface MemberDeclaration {
  birthDate?: unknown;
  gender?: unknown;
}

function readDeclaration(d: MemberDeclaration): TeamRefusal | { birthDate: string | null; gender: "woman" | "man" | null } {
  let birthDate: string | null = null;
  if (d.birthDate !== undefined && d.birthDate !== null && d.birthDate !== "") {
    if (typeof d.birthDate !== "string" || !isValidDateString(d.birthDate) || d.birthDate >= todayISO()) return teamRefusal("TM_BIRTH", {}, 400);
    birthDate = d.birthDate;
  }
  let gender: "woman" | "man" | null = null;
  if (d.gender !== undefined && d.gender !== null && d.gender !== "") {
    if (!isPartnerGender(d.gender)) return teamRefusal("TM_GENDER", {}, 400);
    gender = d.gender;
  }
  return { birthDate, gender };
}

/**
 * Accept an invitation, signed in with the account it is for, for oneself or,
 * where `participantId` is given, for a child the account manages (their
 * guardian's agreement, recorded as declared). Both sides agreeing makes them
 * a member, if there is room; the invitation is spent only then.
 */
export async function acceptInvitation(
  user: { id: number; email: string; name: string },
  token: InvitationRef,
  input: { participantId?: unknown } & MemberDeclaration = {}
): Promise<TeamResult<{ teamId: number; name: string }>> {
  const inv = await usableInvitation(user, token);
  if (!inv || !(await mayAccept(user, inv))) return invitationInvalid();
  const declared = readDeclaration(input);
  if ("ok" in declared) return declared;
  let participant: { id: number; name: string } | null = null;
  if (input.participantId !== undefined && input.participantId !== null && input.participantId !== "") {
    const mine = await guardianshipOf(user.id, input.participantId, { live: true });
    if (!mine) return teamRefusal("TM_NOT_YOURS", {}, 404);
    participant = { id: mine.participant.id, name: mine.participant.displayName };
  }
  const done = await withTransaction(async (): Promise<TeamResult<{ teamId: number; name: string; memberId: number }>> => {
    const db = getDb();
    await db.prepare("SELECT id FROM teams WHERE id = ? FOR UPDATE").get(inv.team_id);
    const team = await teamRow(inv.team_id);
    if (!team || team.status !== "active") return invitationInvalid();
    const already = participant
      ? await db.prepare("SELECT 1 FROM team_members WHERE team_id = ? AND participant_id = ? AND status = 'member'").get(inv.team_id, participant.id)
      : await db.prepare("SELECT 1 FROM team_members WHERE team_id = ? AND user_id = ? AND status = 'member'").get(inv.team_id, user.id);
    if (already) return teamRefusal("TM_ALREADY", { name: participant ? participant.name : firstName(user.name) });
    if (team.members >= TEAM_MAX_MEMBERS) return teamRefusal("TM_FULL", { n: TEAM_MAX_MEMBERS });
    const spent = await db
      .prepare(
        `UPDATE team_invitations SET used_at = datetime('now'), used_by = ?
          WHERE id = ? AND used_at IS NULL AND cancelled_at IS NULL AND expires_at > datetime('now')`
      )
      .run(user.id, inv.id);
    if (spent.changes !== 1) return invitationInvalid();
    const made = (await db
      .prepare(
        `INSERT INTO team_members (team_id, user_id, participant_id, acting_user_id, role, status, birth_date, gender, agreed_at, invited_by)
         VALUES (?, ?, ?, ?, 'member', 'member', ?, ?, ${participant ? "datetime('now')" : "NULL"}, ?) RETURNING id`
      )
      .get(inv.team_id, participant ? null : user.id, participant?.id ?? null, participant ? user.id : null, declared.birthDate, declared.gender, inv.invited_by)) as { id: number };
    if (participant)
      await participantEvent(participant.id, "team.joined", { userId: user.id, name: user.name }, { detail: team.name });
    return { ok: true, value: { teamId: team.id, name: team.name, memberId: made.id } };
  });
  if (!done.ok) return done;
  const who = participant ? await childNameForCaptain(done.value.teamId, participant.id, participant.name) : firstName(user.name);
  await tellCaptain(
    done.value.teamId,
    (tr) => tr("tm.mail.joined.s", { team: done.value.name, name: who ?? tr("rt.junior") }),
    (tr) => tr("tm.mail.joined.b", { team: done.value.name, name: who ?? tr("rt.junior") })
  );
  return { ok: true, value: { teamId: done.value.teamId, name: done.value.name } };
}

/** The captain putting a child they manage themselves on the team: their own agreement, as the child's guardian. */
export async function addOwnChild(captainId: number, teamId: number, participantId: unknown, declared: MemberDeclaration = {}): Promise<TeamResult<Team>> {
  const cap = await captainOf(captainId, teamId);
  if (!cap.ok) return cap;
  const mine = await guardianshipOf(captainId, participantId, { live: true });
  if (!mine) return teamRefusal("TM_NOT_YOURS", {}, 404);
  const said = readDeclaration(declared);
  if ("ok" in said) return said;
  const done = await withTransaction(async (): Promise<TeamResult<null>> => {
    const db = getDb();
    await db.prepare("SELECT id FROM teams WHERE id = ? FOR UPDATE").get(teamId);
    const team = await teamRow(teamId);
    if (!team || team.status !== "active") return notFound();
    if (await db.prepare("SELECT 1 FROM team_members WHERE team_id = ? AND participant_id = ? AND status = 'member'").get(teamId, mine.participant.id))
      return teamRefusal("TM_ALREADY", { name: mine.participant.displayName });
    if (team.members >= TEAM_MAX_MEMBERS) return teamRefusal("TM_FULL", { n: TEAM_MAX_MEMBERS });
    await db
      .prepare(
        `INSERT INTO team_members (team_id, participant_id, acting_user_id, role, status, birth_date, gender, agreed_at, invited_by)
         VALUES (?, ?, ?, 'member', 'member', ?, ?, datetime('now'), ?)`
      )
      .run(teamId, mine.participant.id, captainId, said.birthDate, said.gender, captainId);
    await participantEvent(mine.participant.id, "team.joined", { userId: captainId }, { detail: team.name });
    return { ok: true, value: null };
  });
  if (!done.ok) return done;
  return { ok: true, value: (await teamView(teamId, captainId))! };
}

// ------------------------------------------------------------ leaving, removing, handing over

/** Drop a member from the event rosters not yet played (a tournament not drawn, a league not yet scheduled), and tell the captain of any roster that is now short. */
async function dropFromRosters(memberId: number, why: "left" | "removed"): Promise<void> {
  const db = getDb();
  const m = await memberRow(memberId);
  if (!m) return;
  const entries = (await db
    .prepare(
      `SELECT x.id AS row_id, e.id AS entry_id, t.name AS event, t.roster_min AS min, e.team_id
         FROM tournament_entry_members x JOIN tournament_entries e ON e.id = x.entry_id JOIN tournaments t ON t.id = e.tournament_id
        WHERE x.team_member_id = ? AND e.status <> 'withdrawn' AND t.status IN ('open', 'closed')`
    )
    .all(memberId)) as { row_id: number; entry_id: number; event: string; min: number | null; team_id: number }[];
  for (const e of entries) {
    await db.prepare("DELETE FROM tournament_entry_members WHERE id = ?").run(e.row_id);
    const names = (await db.prepare("SELECT name FROM tournament_entry_members WHERE entry_id = ? ORDER BY id").all(e.entry_id)) as { name: string }[];
    await db.prepare("UPDATE tournament_entries SET roster = ? WHERE id = ?").run(JSON.stringify(names.map((n) => n.name)), e.entry_id);
    if (e.min !== null && names.length < e.min)
      await tellCaptain(
        e.team_id,
        (tr) => tr("tm.mail.short.s", { event: e.event }),
        (tr) => tr("tm.mail.short.b", { event: e.event, n: names.length, min: e.min! })
      );
  }
  const { dropFromLeagueRosters } = await import("./team-leagues");
  await dropFromLeagueRosters(memberId, why);
  // Out of the lineups of ladder challenges not yet played (lib/team-ladders.ts).
  await (await import("./team-ladders")).dropFromLadderLineups(memberId);
}

async function endMembership(m: MemberRow, status: "left" | "removed"): Promise<void> {
  await getDb().prepare("UPDATE team_members SET status = ?, left_at = datetime('now'), role = 'member' WHERE id = ?").run(status, m.id);
  await dropFromRosters(m.id, status);
  // A request that they captain the team lapses with their place (ADR 0102).
  await proposalLapses(m);
}

/**
 * Leave a team: the member themself, or the guardian for a child. The captain
 * asks somebody else to captain it, who accepts, first (or archives it); leaving takes the
 * member off event rosters not yet played, as it does for a team entered in
 * an event. What was played stays in the team's history.
 */
export async function leaveTeam(userId: number, teamId: number, participantId?: unknown): Promise<TeamResult<null>> {
  const rows = await myMembers(teamId, userId);
  const m = participantId === undefined || participantId === null ? rows.find((r) => r.user_id === userId) : rows.find((r) => r.participant_id === Number(participantId));
  if (!m) return teamRefusal("TM_NOT_MEMBER", {}, 404);
  if (m.role === "captain") return teamRefusal("TM_CAPTAIN_LEAVES");
  await withTransaction(async () => {
    await getDb().prepare("SELECT id FROM teams WHERE id = ? FOR UPDATE").get(teamId);
    await endMembership(m, "left");
  });
  const team = (await teamRow(teamId))!;
  // In the child's own history: taken off by which guardian (ADR 0102: who acted, whoever enrolled them).
  if (m.participant_id !== null) await participantEvent(m.participant_id, "team.left", { userId }, { detail: team.name });
  const who = m.participant_id !== null ? await childNameForCaptain(teamId, m.participant_id, m.participant_name ?? "") : firstName(m.user_name ?? "");
  await tellCaptain(
    teamId,
    (tr) => tr("tm.mail.left.s", { team: team.name, name: who ?? tr("rt.junior") }),
    (tr) => tr("tm.mail.left.b", { team: team.name, name: who ?? tr("rt.junior") })
  );
  return { ok: true, value: null };
}

/** The captain taking somebody off the team. */
export async function removeMember(captainId: number, teamId: number, memberId: unknown): Promise<TeamResult<Team>> {
  const cap = await captainOf(captainId, teamId);
  if (!cap.ok) return cap;
  const m = Number.isInteger(memberId) ? await memberRow(memberId as number) : undefined;
  if (!m || m.team_id !== teamId || m.status !== "member") return teamRefusal("TM_NOT_MEMBER", {}, 404);
  if (m.role === "captain") return teamRefusal("TM_CAPTAIN_LEAVES");
  await withTransaction(async () => {
    await getDb().prepare("SELECT id FROM teams WHERE id = ? FOR UPDATE").get(teamId);
    await endMembership(m, "removed");
  });
  if (m.participant_id !== null) await participantEvent(m.participant_id, "team.removed", { userId: captainId }, { detail: cap.value.name });
  await tellMember(
    m,
    null,
    (tr) => tr("tm.mail.removed.s", { team: cap.value.name }),
    (tr) => tr("tm.mail.removed.b", { team: cap.value.name }),
    `${baseUrl()}/teams`
  );
  return { ok: true, value: (await teamView(teamId, captainId))! };
}

// ------------------------------------------------------------ captaincy, accepted (ADR 0102)

/**
 * The open request that a member become this team's captain, if it can still be accepted: the member is on the team with an
 * account of their own and has said they are an adult, and the team is active. One that can no longer be (they left, were taken
 * off or erased, or no longer say they are an adult) has lapsed and reads as none (owner's decision of 11 December 2026).
 */
async function openProposal(teamId: number): Promise<{ memberId: number; userId: number; name: string; joinedAt: string; byName: string | null; byUserId: number | null; at: string } | null> {
  const r = (await getDb()
    .prepare(
      `SELECT m.id, m.user_id, m.status, m.joined_at, u.name, t.status AS team_status, t.proposed_captain_by AS by_id, b.name AS by_name, t.proposed_captain_at AS at
         FROM teams t JOIN team_members m ON m.id = t.proposed_captain_member_id LEFT JOIN users u ON u.id = m.user_id LEFT JOIN users b ON b.id = t.proposed_captain_by
        WHERE t.id = ?`
    )
    .get(teamId)) as
    | { id: number; user_id: number | null; status: string; joined_at: string; name: string | null; team_status: string; by_id: number | null; by_name: string | null; at: string }
    | undefined;
  if (!r || r.user_id === null || r.status !== "member" || r.team_status !== "active" || (await declaredAdult(r.user_id)) !== true) return null;
  return { memberId: r.id, userId: r.user_id, name: r.name ?? "", joinedAt: r.joined_at, byName: r.by_name, byUserId: r.by_id, at: r.at };
}

const clearProposal = (teamId: number) =>
  getDb().prepare("UPDATE teams SET proposed_captain_member_id = NULL, proposed_captain_by = NULL, proposed_captain_at = NULL WHERE id = ?").run(teamId);

/** Who may be asked to captain a team: a member with an account of their own (never a child) who has said they are 18 or over. */
async function captainRefusal(to: MemberRow | undefined, teamId: number): Promise<TeamRefusal | null> {
  if (!to || to.team_id !== teamId || to.status !== "member") return teamRefusal("TM_NOT_MEMBER", {}, 404);
  if (to.user_id === null || to.role === "captain" || (await declaredAdult(to.user_id)) !== true) return teamRefusal("TM_TRANSFER_TO");
  return null;
}

/**
 * The captain asking a member with an account of their own who has said they are 18 or over to take the team on. Nothing changes
 * until they accept: the captain stays captain, and may withdraw the request; the member is emailed and answers on the team's page.
 * One request at a time (`TM_CAPTAIN_ASKED`: withdraw the one open first).
 */
export async function proposeCaptain(captainId: number, teamId: number, toMemberId: unknown): Promise<TeamResult<Team>> {
  const cap = await captainOf(captainId, teamId);
  if (!cap.ok) return cap;
  const to = Number.isInteger(toMemberId) ? await memberRow(toMemberId as number) : undefined;
  const refused = await captainRefusal(to, teamId);
  if (refused) return refused;
  const done = await withTransaction(async (): Promise<TeamResult<boolean>> => {
    const db = getDb();
    await db.prepare("SELECT id FROM teams WHERE id = ? FOR UPDATE").get(teamId);
    const open = await openProposal(teamId);
    if (open?.memberId === to!.id) return { ok: true, value: false };
    if (open) return teamRefusal("TM_CAPTAIN_ASKED", { name: firstName(open.name) });
    await db.prepare("UPDATE teams SET proposed_captain_member_id = ?, proposed_captain_by = ?, proposed_captain_at = datetime('now') WHERE id = ?").run(to!.id, captainId, teamId);
    return { ok: true, value: true };
  });
  if (!done.ok) return done;
  if (done.value) {
    const by = (await getDb().prepare("SELECT name FROM users WHERE id = ?").get(captainId)) as { name: string };
    await tellMember(
      to!,
      null,
      (tr) => tr("tm.mail.captainAsk.s", { by: firstName(by.name), team: cap.value.name }),
      (tr) => tr("tm.mail.captainAsk.b", { by: firstName(by.name), team: cap.value.name }),
      `${baseUrl()}/teams/${teamId}`,
      true
    );
  }
  return { ok: true, value: (await teamView(teamId, captainId))! };
}

/** The captain withdrawing their request before it is answered: nothing changes, and the member asked is told. */
export async function withdrawCaptainProposal(captainId: number, teamId: number): Promise<TeamResult<Team>> {
  const cap = await captainOf(captainId, teamId);
  if (!cap.ok) return cap;
  const open = await withTransaction(async () => {
    await getDb().prepare("SELECT id FROM teams WHERE id = ? FOR UPDATE").get(teamId);
    const was = await openProposal(teamId);
    await clearProposal(teamId);
    return was;
  });
  if (!open) return teamRefusal("TM_NO_CAPTAIN_PROPOSAL", {}, 404);
  const m = await memberRow(open.memberId);
  if (m)
    await tellMember(
      m,
      null,
      (tr) => tr("tm.mail.captainWithdrawn.s", { team: cap.value.name }),
      (tr) => tr("tm.mail.captainWithdrawn.b", { team: cap.value.name }),
      `${baseUrl()}/teams/${teamId}`
    );
  return { ok: true, value: (await teamView(teamId, captainId))! };
}

/**
 * The member asked answering. Accepting makes them the captain (checked again: still on the team, their own account, a declared
 * adult; and within the limit of teams one person captains, with no other active team of theirs by that name); the captain who asked
 * becomes an ordinary member and is told. Declining changes nothing, and whoever asked is told; on a team with no captain, the next
 * longest-standing adult member is asked instead (`askNextCaptain`).
 */
export async function answerCaptainProposal(userId: number, teamId: number, accept: boolean): Promise<TeamResult<Team | null>> {
  const done = await withTransaction(async (): Promise<TeamResult<{ name: string; memberId: number; joinedAt: string; by: number | null; captainless: boolean }>> => {
    const db = getDb();
    await db.prepare("SELECT id FROM teams WHERE id = ? FOR UPDATE").get(teamId);
    const team = await teamRow(teamId);
    const open = team ? await openProposal(teamId) : null;
    if (!team || !open || open.userId !== userId) return teamRefusal("TM_NO_CAPTAIN_PROPOSAL", {}, 404);
    const out = { name: team.name, memberId: open.memberId, joinedAt: open.joinedAt, by: team.captainUserId, captainless: team.captainUserId === null };
    if (!accept) {
      await clearProposal(teamId);
      return { ok: true, value: out };
    }
    // One person captains at most a few active teams, no two of them by the same name (as when they start one).
    await db.prepare("SELECT id FROM users WHERE id = ? FOR UPDATE").get(userId);
    const { n } = (await db.prepare("SELECT COUNT(*)::int AS n FROM teams WHERE captain_user_id = ? AND status = 'active'").get(userId)) as { n: number };
    if (n >= MAX_TEAMS_PER_CAPTAIN) return teamRefusal("TM_TOO_MANY", { n: MAX_TEAMS_PER_CAPTAIN });
    if (await db.prepare("SELECT 1 FROM teams WHERE captain_user_id = ? AND status = 'active' AND lower(name) = lower(?) AND id <> ?").get(userId, team.name, teamId))
      return teamRefusal("TM_NAME_TAKEN");
    // The same captain must not control opposing sides in an active team league (B156).
    // League entry and acceptance are serializable; both read the relevant entry/captain rows.
    const conflict = await db.prepare(
      `SELECT 1 FROM team_league_teams mine
        JOIN team_leagues l ON l.id = mine.league_id
        JOIN team_league_teams other ON other.league_id = mine.league_id AND other.team_id <> mine.team_id AND other.status = 'entered'
        JOIN teams t ON t.id = other.team_id
        WHERE mine.team_id = ? AND mine.status = 'entered' AND l.status IN ('forming', 'scheduled') AND t.captain_user_id = ? LIMIT 1`
    ).get(teamId, userId);
    if (conflict) return teamRefusal("TL_CAPTAIN_TWICE");
    await db.prepare("UPDATE team_members SET role = 'member' WHERE team_id = ? AND role = 'captain' AND status = 'member'").run(teamId);
    await db.prepare("UPDATE team_members SET role = 'captain' WHERE id = ?").run(open.memberId);
    await db.prepare("UPDATE teams SET captain_user_id = ? WHERE id = ?").run(userId, teamId);
    await clearProposal(teamId);
    return { ok: true, value: out };
  });
  if (!done.ok) return done;
  const { name, by, captainless } = done.value;
  const who = (await getDb().prepare("SELECT name FROM users WHERE id = ?").get(userId)) as { name: string };
  const link = `${baseUrl()}/teams/${teamId}`;
  if (accept) {
    await emailPlayer({ venueId: null, userId, subject: (tr) => tr("tm.mail.captain.s", { team: name }), body: (tr) => tr("tm.mail.captain.b", { team: name }), link });
    if (by !== null)
      await emailPlayer({
        venueId: null,
        userId: by,
        subject: (tr) => tr("tm.mail.captainAccepted.s", { name: firstName(who.name), team: name }),
        body: (tr) => tr("tm.mail.captainAccepted.b", { name: firstName(who.name), team: name }),
        link,
      });
  } else if (!captainless && by !== null) {
    await emailPlayer({
      venueId: null,
      userId: by,
      subject: (tr) => tr("tm.mail.captainDeclined.s", { name: firstName(who.name), team: name }),
      body: (tr) => tr("tm.mail.captainDeclined.b", { name: firstName(who.name), team: name }),
      link,
    });
  } else if (captainless) await askNextCaptain(teamId, { after: { joinedAt: done.value.joinedAt, id: done.value.memberId }, tell: true });
  return { ok: true, value: await teamView(teamId, userId) };
}

/**
 * A team with no captain (its captain's account erased, or the member asked to take it on declined, left or can no longer): the
 * longest-standing member with an account of their own who has said they are an adult, after `after` in that order, is asked to take
 * it on, and becomes captain only by accepting (never appointed). With nobody left to ask, it is withdrawn from what it is entered in
 * and archived, as a team nobody can lead always was; with `tell`, its members are told why.
 */
async function askNextCaptain(teamId: number, opts: { after?: { joinedAt: string; id: number }; except?: number; tell?: boolean } = {}): Promise<void> {
  const db = getDb();
  const next = (await db
    .prepare(
      `SELECT m.id FROM team_members m JOIN player_profiles p ON p.user_id = m.user_id
        WHERE m.team_id = ? AND m.status = 'member' AND m.user_id IS NOT NULL AND m.user_id <> ? AND p.adult = 1
          ${opts.after ? "AND (m.joined_at > ? OR (m.joined_at = ? AND m.id > ?))" : ""}
        ORDER BY m.joined_at, m.id LIMIT 1`
    )
    .get(teamId, opts.except ?? 0, ...(opts.after ? [opts.after.joinedAt, opts.after.joinedAt, opts.after.id] : []))) as { id: number } | undefined;
  const team = (await teamRow(teamId))!;
  if (next) {
    await db.prepare("UPDATE teams SET proposed_captain_member_id = ?, proposed_captain_by = NULL, proposed_captain_at = datetime('now') WHERE id = ?").run(next.id, teamId);
    await tellMember(
      (await memberRow(next.id))!,
      null,
      (tr) => tr("tm.mail.captainNeeded.s", { team: team.name }),
      (tr) => tr("tm.mail.captainNeeded.b", { team: team.name }),
      `${baseUrl()}/teams/${teamId}`,
      true
    );
    return;
  }
  // Nobody to ask: withdrawn from what it is entered in, then archived.
  await db
    .prepare("UPDATE teams SET captain_user_id = NULL, status = 'archived', archived_at = datetime('now'), published = false, proposed_captain_member_id = NULL, proposed_captain_by = NULL, proposed_captain_at = NULL WHERE id = ?")
    .run(teamId);
  const { withdrawTeamFromEvents } = await import("./team-leagues");
  await withdrawTeamFromEvents(teamId);
  if (opts.tell)
    await tellTeam(
      teamId,
      (tr) => tr("tm.mail.noCaptain.s", { team: team.name }),
      (tr) => tr("tm.mail.noCaptain.b", { team: team.name })
    );
}

/** The request to captain a team lapsing because its member is no longer on it; on a team with no captain, the next is asked. */
async function proposalLapses(m: { id: number; team_id: number; joined_at: string }, except?: number): Promise<void> {
  const t = (await getDb().prepare("SELECT proposed_captain_member_id AS asked, captain_user_id, status FROM teams WHERE id = ?").get(m.team_id)) as
    | { asked: number | null; captain_user_id: number | null; status: string }
    | undefined;
  if (!t || t.asked !== m.id) return;
  await clearProposal(m.team_id);
  if (t.captain_user_id === null && t.status === "active") await askNextCaptain(m.team_id, { after: { joinedAt: m.joined_at, id: m.id }, except, tell: true });
}

/** The events a team is still entered in, which stop it being archived (names for the refusal). */
async function liveEntries(teamId: number): Promise<string[]> {
  const db = getDb();
  const tournaments = (await db
    .prepare(
      `SELECT t.name FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id
        WHERE e.team_id = ? AND e.status <> 'withdrawn' AND t.status IN ('open', 'closed', 'drawn')`
    )
    .all(teamId)) as { name: string }[];
  const leagues = (await db
    .prepare(
      `SELECT l.name FROM team_league_teams x JOIN team_leagues l ON l.id = x.league_id
        WHERE x.team_id = ? AND x.status = 'entered' AND l.status IN ('forming', 'scheduled')`
    )
    .all(teamId)) as { name: string }[];
  const ladders = await (await import("./team-ladders")).ladderNamesOfTeam(teamId);
  return [...[...tournaments, ...leagues].map((r) => r.name), ...ladders];
}

/** The captain archiving the team: not while it is entered in an event still to be played (withdraw it first). Nothing is deleted. */
export async function archiveTeam(captainId: number, teamId: number): Promise<TeamResult<Team>> {
  const cap = await captainOf(captainId, teamId);
  if (!cap.ok) return cap;
  const entered = await liveEntries(teamId);
  if (entered.length > 0) return teamRefusal("TM_ARCHIVE_ENTERED", { team: cap.value.name, event: entered[0] });
  // A request to captain it goes with it.
  await getDb()
    .prepare("UPDATE teams SET status = 'archived', archived_at = datetime('now'), published = false, proposed_captain_member_id = NULL, proposed_captain_by = NULL, proposed_captain_at = NULL WHERE id = ?")
    .run(teamId);
  await tellTeam(
    teamId,
    (tr) => tr("tm.mail.archived.s", { team: cap.value.name }),
    (tr) => tr("tm.mail.archived.b", { team: cap.value.name }),
    { except: [] }
  );
  return { ok: true, value: (await teamView(teamId, captainId))! };
}

/** Bringing an archived team back, if its captain still has room for another. */
export async function restoreTeam(captainId: number, teamId: number): Promise<TeamResult<Team>> {
  const team = await teamRow(teamId);
  if (!team || team.captainUserId !== captainId) return notFound();
  if (team.status !== "archived") return { ok: true, value: (await teamView(teamId, captainId))! };
  const { n } = (await getDb().prepare("SELECT COUNT(*)::int AS n FROM teams WHERE captain_user_id = ? AND status = 'active'").get(captainId)) as { n: number };
  if (n >= MAX_TEAMS_PER_CAPTAIN) return teamRefusal("TM_TOO_MANY", { n: MAX_TEAMS_PER_CAPTAIN });
  const clash = await getDb().prepare("SELECT 1 FROM teams WHERE captain_user_id = ? AND status = 'active' AND lower(name) = lower(?)").get(captainId, team.name);
  if (clash) return teamRefusal("TM_NAME_TAKEN");
  await getDb().prepare("UPDATE teams SET status = 'active', archived_at = NULL WHERE id = ?").run(teamId);
  return { ok: true, value: (await teamView(teamId, captainId))! };
}

/** A member (or the guardian of a child member) changing what they declared about themself: a date of birth, woman or man. */
export async function setMemberDetails(userId: number, memberId: unknown, input: MemberDeclaration): Promise<TeamResult<Team>> {
  const m = Number.isInteger(memberId) ? await memberRow(memberId as number) : undefined;
  if (!m || m.status !== "member" || !(await myMembers(m.team_id, userId)).some((x) => x.id === m.id)) return teamRefusal("TM_NOT_MEMBER", {}, 404);
  const said = readDeclaration({ birthDate: input.birthDate ?? "", gender: input.gender ?? "" });
  if ("ok" in said) return said;
  await getDb()
    .prepare("UPDATE team_members SET birth_date = ?, gender = ? WHERE id = ?")
    .run(input.birthDate === undefined ? m.birth_date : said.birthDate, input.gender === undefined ? m.gender : said.gender, m.id);
  return { ok: true, value: (await teamView(m.team_id, userId))! };
}

// ------------------------------------------------------------ naming a team in an event

export interface EventRules {
  venueId: number;
  name: string;
  sport: string;
  category: Category;
  ageRange: { min: number | null; max: number | null } | null;
  /** The first day: ages are on this day. */
  startsOn: string;
  membersOnly: boolean;
}

export interface PickedMember {
  memberId: number;
  name: string;
  declaredMinor: boolean;
  guardianAgreedAt: string | null;
  userId: number | null;
}

const ageText = (r: { min: number | null; max: number | null }) => (r.min !== null && r.max !== null ? `${r.min} to ${r.max}` : r.min !== null ? `${r.min} and over` : `${r.max} and under`);

function ageOn(birthDate: string, day: string): number {
  const [by, bm, bd] = birthDate.split("-").map(Number);
  const [y, m, d] = day.split("-").map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

/** The age at which an entry needs a guardian's agreement (lib/tournaments.ts `GUARDIAN_AGE`). */
const MINOR_AGE = 18;

/**
 * Whether these members of a team may be on the roster of an event, each by
 * the event's own rules and what each declared (never verified): an age range
 * on the first day, a women's or men's category, a members-only venue's
 * membership, a private venue's list. A child is a member through their
 * guardian's agreement, recorded when they joined. The level is shown, not
 * enforced. Refused naming the first member who does not fit, and why.
 */
export async function rosterRefusal(
  teamId: number,
  memberIds: unknown,
  rules: EventRules,
  today: string,
  opts: { min?: number; max?: number } = {}
): Promise<TeamResult<PickedMember[]>> {
  const ids = Array.isArray(memberIds) ? [...new Set(memberIds.filter((x): x is number => Number.isInteger(x)))] : [];
  if (ids.length !== (Array.isArray(memberIds) ? memberIds.length : 0)) return teamRefusal("TM_PICK_BAD", {}, 400);
  const min = opts.min ?? 1;
  const max = opts.max ?? TEAM_MAX_MEMBERS;
  if (ids.length < min || ids.length > max) return teamRefusal("TM_ROSTER_SIZE", { min, max });
  const live = new Map((await liveMembers(teamId)).map((m) => [m.id, m]));
  // A refusal names the member to the captain who picks: a child a safeguarding step keeps the captain from is not named (ADR 0102).
  const captainId = (await teamRow(teamId))?.captainUserId ?? null;
  const kept = captainId === null ? new Set<number>() : await restrictedFrom(captainId, [...live.values()].filter((m) => m.participant_id !== null).map((m) => m.participant_id!));
  const picked: PickedMember[] = [];
  for (const id of ids) {
    const m = live.get(id);
    if (!m) return teamRefusal("TM_PICK_NOT_ON");
    const name = m.participant_id !== null ? m.participant_name ?? "" : m.user_name ?? "";
    const said = m.participant_id !== null && kept.has(m.participant_id) ? ENGLISH("rt.junior") : name;
    // A child nobody acts for now is picked for nothing new: nobody could be told, or act for them (ADR 0102). Rosters already made stand.
    if (m.participant_id !== null && !m.reachable) return teamRefusal("TM_MEMBER_NO_GUARDIAN", { name: said });
    let minor = false;
    if (rules.ageRange) {
      if (!m.birth_date || m.birth_date >= rules.startsOn) return teamRefusal("TM_MEMBER_BIRTH", { name: said, range: ageText(rules.ageRange) });
      const age = ageOn(m.birth_date, rules.startsOn);
      if ((rules.ageRange.min !== null && age < rules.ageRange.min) || (rules.ageRange.max !== null && age > rules.ageRange.max))
        return teamRefusal("TM_MEMBER_AGE", { name: said, age, date: rules.startsOn, range: ageText(rules.ageRange) });
      minor = age < MINOR_AGE;
      // A young player is on a team through a guardian's account: an account that says under 18 is not.
      if (minor && m.participant_id === null) return teamRefusal("TM_MEMBER_MINOR_ACCOUNT", { name: said });
    }
    if (rules.category !== "open") {
      const pair = null;
      const refusal =
        m.participant_id === null
          ? await categoryRefusal(m.user_id!, rules.category, pair)
          : m.gender === null
            ? teamRefusal("TM_MEMBER_GENDER", { name: said })
            : categoryRefusalFor(m.gender, rules.category, pair);
      if (refusal) {
        // Not said (their account's, or what a guardian declared): asked for. Said, and not this event's: does not fit.
        if (refusal.code === "TM_MEMBER_GENDER") return refusal as TeamRefusal;
        if (refusal.code === "GENDER_NEEDED") return teamRefusal("TM_MEMBER_GENDER", { name: said });
        return teamRefusal(rules.category === "women" ? "TM_MEMBER_WOMEN" : "TM_MEMBER_MEN", { name: said });
      }
    }
    // A child is checked through the accounts that act for them now (a private venue's list is a guardian's), never the one that
    // enrolled them once it no longer does: any one of them on the list will do (ADR 0102).
    const entrants =
      m.participant_id === null
        ? [{ kind: "self", userId: m.user_id!, name } as const]
        : (await actingAccounts(m.participant_id)).map((userId) => ({ kind: "participant", userId, guardianName: "", participantId: m.participant_id!, name }) as const);
    if (rules.membersOnly && !(await entrantMembership(rules.venueId, entrants[0], today))) return teamRefusal("TM_MEMBER_MEMBERS_ONLY", { name: said });
    let here = false;
    for (const entrant of entrants) if (!(await entrantVenueRefusal(rules.venueId, entrant, today))) here = true;
    if (!here) return teamRefusal("TM_MEMBER_VENUE", { name: said });
    picked.push({ memberId: m.id, name, declaredMinor: minor, guardianAgreedAt: minor || m.participant_id !== null ? m.agreed_at : null, userId: m.user_id });
  }
  return { ok: true, value: picked };
}

/** Is the team this account's to enter in an event: its captain's, active, and playing the event's sport? */
export async function teamForEntry(userId: number, teamId: unknown, sport: string): Promise<TeamResult<{ id: number; name: string }>> {
  const id = Number(teamId);
  const team = Number.isInteger(id) ? await teamRow(id) : null;
  if (!team || !(await myMembers(id, userId)).length) return notFound();
  if (team.captainUserId !== userId) return teamRefusal("TM_ENTRY_CAPTAIN", {}, 403);
  if (team.status !== "active") return teamRefusal("TM_ARCHIVED");
  if (team.sport !== sport) return teamRefusal("TM_ENTRY_SPORT", { team: team.name, sport: team.sport });
  return { ok: true, value: { id: team.id, name: team.name } };
}

/** Everybody on a roster told they are on it (a child's guardian, naming the child): they hear it here, not from the captain alone. */
export async function tellRoster(memberIds: number[], event: string, venueId: number, link: string, what: "tournament" | "league"): Promise<void> {
  for (const id of memberIds) {
    const m = await memberRow(id);
    if (!m) continue;
    await tellMember(
      m,
      venueId,
      (tr) => tr(what === "league" ? "tm.mail.rostered.league.s" : "tm.mail.rostered.s", { event }),
      (tr) => tr(what === "league" ? "tm.mail.rostered.league.b" : "tm.mail.rostered.b", { event }),
      link
    );
  }
}

/** Tell the account behind a member something about an event, in their language (a child's guardian, naming the child). */
export async function tellMemberById(memberId: number, venueId: number | null, subject: Written, body: Written, link: string, decision = false): Promise<void> {
  const m = await memberRow(memberId);
  if (m) await tellMember(m, venueId, subject, body, link, decision);
}

// ------------------------------------------------------------ history

export interface TeamHistory {
  /** Read by somebody no longer on the team: only what the team played while they were on it (B118). */
  former?: boolean;
  tournaments: { entryId: number; tournament: string; tournamentId: number; venue: string; startsOn: string; entryStatus: string; tournamentStatus: string; results: { opponent: string; score: string | null; won: boolean | null; round: number | null; stage: string }[] }[];
  leagues: { leagueId: number; league: string; venue: string; status: string; fixtures: { fixtureId: number; date: string; opponent: string; home: boolean; status: string; score: string | null; won: boolean | null }[] }[];
}

/** The days a member was on the team, from joining to leaving (the date parts of `joined_at` and `left_at`). */
const periodOf = (m: { joined_at: string; left_at?: string | null }) => ({ from: String(m.joined_at).slice(0, 10), to: m.left_at ? String(m.left_at).slice(0, 10) : "9999-12-31" });

/**
 * What a team has entered and how it went, for its members (a child's
 * guardians included): tournaments entered and each match's result, and
 * league fixtures with theirs. Nothing about who else was in it but the
 * opposing teams' names. Somebody who was on the team and is no longer (or a
 * guardian, acting for them now, of a child who was) reads the same for the
 * days they were on it only: a tournament that started, and a league fixture
 * played, between their joining and their leaving (B118). A former member
 * gets results alone: no roster, messages or anything to manage.
 */
export async function teamHistory(userId: number, teamId: number): Promise<TeamResult<TeamHistory>> {
  const current = (await myMembers(teamId, userId)).length > 0;
  const periods = current ? [] : ((await getDb()
    .prepare(`SELECT m.joined_at, m.left_at FROM team_members m WHERE m.team_id = ? AND m.status IN ('left', 'removed') AND ${TEAM_MEMBER_FOR("m")}`)
    .all(teamId, ...teamMemberArgs(userId))) as { joined_at: string; left_at: string | null }[]).map(periodOf);
  if (!current && periods.length === 0) return notFound();
  const during = (day: string) => current || periods.some((p) => day >= p.from && day <= p.to);
  const db = getDb();
  const entries = (await db
    .prepare(
      `SELECT e.id AS entry_id, e.status AS entry_status, t.id AS tournament_id, t.name AS tournament, t.starts_on, t.status AS tournament_status, v.name AS venue
         FROM tournament_entries e JOIN tournaments t ON t.id = e.tournament_id JOIN venues v ON v.id = t.venue_id
        WHERE e.team_id = ? ORDER BY t.starts_on DESC, e.id DESC`
    )
    .all(teamId)) as { entry_id: number; entry_status: string; tournament_id: number; tournament: string; starts_on: string; tournament_status: string; venue: string }[];
  const tournaments: TeamHistory["tournaments"] = [];
  for (const e of entries) {
    if (!during(e.starts_on)) continue;
    const matches = (await db
      .prepare(
        `SELECT m.entry_a, m.entry_b, m.winner, m.score, m.round, m.stage, a.name AS name_a, b.name AS name_b
           FROM tournament_matches m LEFT JOIN tournament_entries a ON a.id = m.entry_a LEFT JOIN tournament_entries b ON b.id = m.entry_b
          WHERE m.tournament_id = ? AND (m.entry_a = ? OR m.entry_b = ?) AND m.status IN ('played', 'walkover', 'retired') ORDER BY m.id`
      )
      .all(e.tournament_id, e.entry_id, e.entry_id)) as { entry_a: number | null; entry_b: number | null; winner: number | null; score: string | null; round: number | null; stage: string; name_a: string | null; name_b: string | null }[];
    tournaments.push({
      entryId: e.entry_id,
      tournament: e.tournament,
      tournamentId: e.tournament_id,
      venue: e.venue,
      startsOn: e.starts_on,
      entryStatus: e.entry_status,
      tournamentStatus: e.tournament_status,
      results: matches.map((m) => ({
        opponent: (m.entry_a === e.entry_id ? m.name_b : m.name_a) ?? "",
        score: m.score,
        won: m.winner === null ? null : m.winner === e.entry_id,
        round: m.round,
        stage: m.stage,
      })),
    });
  }
  const { teamLeagueHistory } = await import("./team-leagues");
  const leagues = (await teamLeagueHistory(teamId))
    .map((l) => ({ ...l, fixtures: l.fixtures.filter((f) => during(f.date)) }))
    .filter((l) => current || l.fixtures.length > 0);
  return { ok: true, value: { ...(current ? {} : { former: true }), tournaments, leagues } };
}

// ------------------------------------------------------------ for review: a child nobody acts for

/** A child on a team nobody acts for now, as needs-attention shows it: the team, and since when; never the child (ADR 0102). */
export interface ChildWithoutGuardian {
  teamId: number;
  team: string;
  venueName: string | null;
  /** When the last guardian stopped acting for the child (revoked, paused or erased), or they joined, whichever is later. */
  since: string;
}

/**
 * The children on active teams whom nobody acts for now, for the people entitled to review them under *Needs attention* (the owner's
 * decision of 11 December 2026: the existing interface, no separate subsystem): the platform owner, every one; a venue's managers,
 * those on a team that names their venue or is entered in a tournament, league of teams or ladder still to be played there. Front desk,
 * none (null). One line per child, naming the team and since when, and nothing of the child: not their name, id or anything they or a
 * guardian declared. The review is what it always was: the captain taking the child off, or a guardian being recorded for them by the
 * existing routes; a line goes when either happens. Nothing is deleted.
 */
export async function childrenWithoutGuardian(admin: { venueIds: number[] | null; role: string; venueId: number | null; businessId: number | null }): Promise<ChildWithoutGuardian[] | null> {
  const { isOwner } = await import("./admin-auth");
  if (admin.role === "desk" && !isOwner(admin)) return null;
  const venues = admin.venueIds;
  if (venues !== null && venues.length === 0) return [];
  const inList = venues === null ? "" : `(${venues.map(() => "?").join(",")})`;
  const scope =
    venues === null
      ? ""
      : `AND (t.venue_id IN ${inList}
          OR EXISTS (SELECT 1 FROM tournament_entries e JOIN tournaments tt ON tt.id = e.tournament_id
                      WHERE e.team_id = t.id AND e.status <> 'withdrawn' AND tt.status IN ('open', 'closed', 'drawn') AND tt.venue_id IN ${inList})
          OR EXISTS (SELECT 1 FROM team_league_teams x JOIN team_leagues l ON l.id = x.league_id
                      WHERE x.team_id = t.id AND x.status = 'entered' AND l.status IN ('forming', 'scheduled') AND l.venue_id IN ${inList})
          OR EXISTS (SELECT 1 FROM ladder_players lp JOIN ladders ld ON ld.id = lp.ladder_id
                      WHERE lp.team_id = t.id AND lp.status = 'active' AND ld.status = 'open' AND ld.venue_id IN ${inList}))`;
  const rows = (await getDb()
    .prepare(
      `SELECT t.id AS team_id, t.name AS team, v.name AS venue_name,
              GREATEST((m.joined_at::timestamp AT TIME ZONE 'UTC'),
                       (SELECT MAX(COALESCE(g.revoked_at, g.suspended_at)) FROM participant_guardians g WHERE g.participant_id = m.participant_id),
                       (SELECT MAX(e.created_at) FROM participant_events e WHERE e.participant_id = m.participant_id AND e.action = 'guardian.account_closed')) AS since
         FROM team_members m JOIN teams t ON t.id = m.team_id LEFT JOIN venues v ON v.id = t.venue_id
        WHERE m.status = 'member' AND m.participant_id IS NOT NULL AND t.status = 'active' AND NOT ${TEAM_MEMBER_REACHABLE("m")} ${scope}
        ORDER BY since, t.id, m.id`
    )
    .all(...(venues === null ? [] : Array<number[]>(4).fill(venues).flat()))) as { team_id: number; team: string; venue_name: string | null; since: unknown }[];
  return rows.map((r) => ({
    teamId: r.team_id,
    team: r.team,
    venueName: r.venue_name,
    since: r.since instanceof Date ? r.since.toISOString() : String(r.since),
  }));
}

// ------------------------------------------------------------ their own data

/**
 * What the data export holds of an account's teams (ADR 0102), nothing about others on the team:
 *
 * - its own places on teams, with what it declared;
 * - the places of children it acts for now (whoever enrolled them), with what was declared for them and whether it enrolled them;
 * - for a child it enrolled and no longer acts for (its guardianship revoked or paused), its own act and nothing of the child's: when
 *   it put a child on a team, the team's name as recorded with that act, and when it agreed; and when it took a child off. Never the
 *   child's name, date of birth or gender as declared, what happened on the team since, or the team as it is now. Nothing is deleted
 *   to keep it out: the rows stay the child's (and the team's) record.
 */
export async function teamsExport(userId: number): Promise<unknown[]> {
  const db = getDb();
  const own = (await db
    .prepare(
      `SELECT t.name AS team, t.sport, m.role, m.status, m.joined_at, m.left_at, m.birth_date AS declared_birth_date, m.gender AS declared_gender,
              NULL AS on_behalf_of, NULL AS guardian_agreed_at
         FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.user_id = ? ORDER BY m.id`
    )
    .all(userId)) as Record<string, unknown>[];
  const children = (await db
    .prepare(
      `SELECT t.name AS team, t.sport, m.role, m.status, m.joined_at, m.left_at, m.birth_date AS declared_birth_date, m.gender AS declared_gender,
              p.display_name AS on_behalf_of, m.agreed_at AS guardian_agreed_at, (m.acting_user_id IS NOT DISTINCT FROM ?) AS enrolled_by_you
         FROM team_members m JOIN teams t ON t.id = m.team_id JOIN participants p ON p.id = m.participant_id
        WHERE ${ACTS_FOR("p")} ORDER BY m.id`
    )
    .all(userId, userId, userId)) as Record<string, unknown>[];
  const enrolled = (await db
    .prepare(
      `SELECT 'you put a child on a team, and no longer act for them' AS record, m.joined_at AS enrolled_at, m.agreed_at AS guardian_agreed_at,
              (SELECT e.detail FROM participant_events e WHERE e.participant_id = m.participant_id AND e.action = 'team.joined' AND e.actor_user_id = ?
                ORDER BY abs(extract(epoch FROM (e.created_at - (m.joined_at::timestamp AT TIME ZONE 'UTC')))), e.id LIMIT 1) AS team_when_enrolled
         FROM team_members m JOIN participants p ON p.id = m.participant_id
        WHERE m.acting_user_id = ? AND (${ACTS_FOR("p")}) IS NOT TRUE ORDER BY m.id`
    )
    .all(userId, userId, userId, userId)) as Record<string, unknown>[];
  const tookOff = (await db
    .prepare(
      `SELECT 'you took a child off a team, and no longer act for them' AS record, e.created_at AS at, e.detail AS team_then
         FROM participant_events e JOIN participants p ON p.id = e.participant_id
        WHERE e.actor_user_id = ? AND e.action = 'team.left' AND (${ACTS_FOR("p")}) IS NOT TRUE
          AND EXISTS (SELECT 1 FROM participant_guardians g WHERE g.participant_id = p.id AND g.user_id = ?) ORDER BY e.id`
    )
    .all(userId, userId, userId, userId)) as Record<string, unknown>[];
  return [...own, ...children, ...enrolled, ...tookOff.map((r) => ({ ...r, at: r.at instanceof Date ? r.at.toISOString() : r.at }))];
}

/** What a participant's own record holds of teams, for their export. */
export async function participantTeamsExport(participantId: number): Promise<unknown[]> {
  return (await getDb()
    .prepare(
      `SELECT t.name AS team, t.sport, m.status, m.joined_at, m.left_at, m.birth_date AS declared_birth_date, m.gender AS declared_gender, m.agreed_at AS guardian_agreed_at
         FROM team_members m JOIN teams t ON t.id = m.team_id WHERE m.participant_id = ? ORDER BY m.id`
    )
    .all(participantId)) as unknown[];
}

/**
 * Names kept as history on event rosters (a tournament's roster of names, a league's roster and lineups) for these members become
 * `anonymous`: what they played stays, who they were does not.
 */
async function anonymiseHistory(memberIds: number[], anonymous: string): Promise<void> {
  const db = getDb();
  for (const id of memberIds) {
    const entries = (await db.prepare("SELECT DISTINCT entry_id FROM tournament_entry_members WHERE team_member_id = ?").all(id)) as { entry_id: number }[];
    await db.prepare("UPDATE tournament_entry_members SET name = ? WHERE team_member_id = ?").run(anonymous, id);
    for (const e of entries) {
      const names = (await db.prepare("SELECT name FROM tournament_entry_members WHERE entry_id = ? ORDER BY id").all(e.entry_id)) as { name: string }[];
      await db.prepare("UPDATE tournament_entries SET roster = ? WHERE id = ?").run(JSON.stringify(names.map((n) => n.name)), e.entry_id);
    }
    await db.prepare("UPDATE team_league_roster SET name = ? WHERE team_member_id = ?").run(anonymous, id);
    await db.prepare("UPDATE team_fixture_lineups SET name = ? WHERE team_member_id = ?").run(anonymous, id);
    await (await import("./team-ladders")).anonymiseLadderLineups(id, anonymous);
  }
}

/**
 * An account erased: off every team. A team it captained has no captain from then on (a request it made goes with it): the
 * longest-standing member who has an account of their own and has said they are an adult is asked to take it on, and becomes captain
 * only by accepting, the next in order of joining when one declines or can no longer (`askNextCaptain`); with nobody to ask, the team
 * is archived and withdrawn from what it is entered in. A request that the account captain a team lapses (on a team with no captain,
 * the next is asked). Invitations they sent are cancelled. What they
 * played stays in the events' records, their name anonymised. A child they enrolled is not taken off: the place is the child's (ADR
 * 0102). One another guardian acts for stays as it was; one nobody is left to act for stays too, flagged as needing a guardian for the
 * captain's and staff's review, unless the team was archived here for want of a captain, when the child's record goes with the
 * guardian's as before (lib/participants.ts `eraseGuardian`). The enrolment's account link goes with the account.
 */
export async function forgetTeamsOfUser(userId: number, anonymous: string): Promise<void> {
  const db = getDb();
  const live = (await db.prepare("SELECT id, team_id, role, joined_at FROM team_members WHERE user_id = ? AND status = 'member'").all(userId)) as {
    id: number;
    team_id: number;
    role: MemberRole;
    joined_at: string;
  }[];
  for (const m of live) {
    if (m.role === "captain") {
      // The team has no captain from now on; nobody is appointed. Any request the captain made goes with them, and the members are
      // asked in the order they joined, the longest-standing adult first, each becoming captain only by accepting; with nobody to
      // ask, it is archived (ADR 0102).
      await db.prepare("UPDATE team_members SET role = 'member' WHERE id = ?").run(m.id);
      await db.prepare("UPDATE teams SET captain_user_id = NULL WHERE id = ?").run(m.team_id);
      await clearProposal(m.team_id);
      await askNextCaptain(m.team_id, { except: userId });
    } else await proposalLapses(m, userId);
    await dropFromRosters(m.id, "left");
  }
  const all = (await db.prepare("SELECT id FROM team_members WHERE user_id = ?").all(userId)) as { id: number }[];
  await anonymiseHistory(
    all.map((r) => r.id),
    anonymous
  );
  await db.prepare("DELETE FROM team_members WHERE user_id = ?").run(userId);
  await db.prepare("UPDATE team_members SET acting_user_id = NULL WHERE acting_user_id = ?").run(userId);
  await db.prepare("UPDATE team_invitations SET cancelled_at = COALESCE(cancelled_at, datetime('now')) WHERE invited_by = ? AND used_at IS NULL").run(userId);
}

/** A participant's record erased: off every team and the event rosters not yet played; the names the history kept are anonymised. */
export async function forgetTeamsOfParticipant(participantId: number, anonymous: string): Promise<void> {
  const db = getDb();
  const rows = (await db.prepare("SELECT id, status FROM team_members WHERE participant_id = ?").all(participantId)) as { id: number; status: string }[];
  for (const r of rows) if (r.status === "member") await dropFromRosters(r.id, "left");
  await anonymiseHistory(
    rows.map((r) => r.id),
    anonymous
  );
  await db.prepare("DELETE FROM team_members WHERE participant_id = ?").run(participantId);
}

/**
 * Retention: a year after a member left or was taken off, what they declared for events (a date of birth, woman or man) is cleared,
 * being of use only for an event to come; the row itself stays, as long as the account or the child's record does, as the link
 * between them and the team that their history of it (`teamHistory`) and *Past competitions* read (B118): which team, when they
 * joined and left, and for a child who enrolled them and when that guardian agreed. Invitations long past their time are deleted. A
 * team with no captain whose request to take it on has lapsed asks the next member (`captaincies`). Returns how many of each.
 */
export async function teamHousekeeping(): Promise<{ members: number; invitations: number; captaincies: number }> {
  const db = getDb();
  const done = await db
    .prepare(
      `UPDATE team_members SET birth_date = NULL, gender = NULL
        WHERE status <> 'member' AND left_at < datetime('now', '-${LEFT_MEMBER_KEEP_DAYS} days') AND (birth_date IS NOT NULL OR gender IS NOT NULL)`
    )
    .run();
  const inv = await db.prepare("DELETE FROM team_invitations WHERE expires_at < datetime('now', '-2 days')").run();
  // A team with no captain whose request to take it on has lapsed (the member asked no longer says they are an adult, say): the next
  // is asked, or, with nobody, it is archived (ADR 0102).
  const captainless = (await db
    .prepare(
      `SELECT t.id, m.id AS member_id, m.joined_at FROM teams t LEFT JOIN team_members m ON m.id = t.proposed_captain_member_id
        WHERE t.status = 'active' AND t.captain_user_id IS NULL ORDER BY t.id`
    )
    .all()) as { id: number; member_id: number | null; joined_at: string | null }[];
  let asked = 0;
  for (const t of captainless) {
    if (await openProposal(t.id)) continue;
    await clearProposal(t.id);
    await askNextCaptain(t.id, { ...(t.member_id !== null && t.joined_at !== null ? { after: { joinedAt: t.joined_at, id: t.member_id } } : {}), tell: true });
    asked++;
  }
  return { members: done.changes, invitations: inv.changes, captaincies: asked };
}

export type { Vars };
