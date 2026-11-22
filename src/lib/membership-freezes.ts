import { logAction } from "./activity";
import { getDb, isUniqueViolation, withTransaction } from "./db";
import { refuse } from "./entitlements";
import { translator, type Phrase } from "./i18n";
import { accountLocale, baseUrl, emailPlain, enqueue } from "./outbox";
import { staffReaderLocale } from "./staff-locales";
import { staffTranslator } from "./staff-i18n";
import { addDays, isValidDateString, todayISO } from "./time";
import type { Refusal } from "./types";

/**
 * A member asks to freeze their membership (the team's decisions of 22 November 2026, the owner having left them to it;
 * docs/features/pricing.md#a-member-asks-to-freeze-their-membership; migration 0371).
 *
 * - **Who asks.** From their account: the account that holds the membership (or bought it), the holder whose proved number it
 *   is on, or, for a child's own membership, a live guardian of the child. An account that has said it is under 18 does not
 *   (`FRZ_ADULT`): a guardian asks for a child.
 * - **What is asked.** The first and last day, the first tomorrow or later and on or before the membership's end, from 7 to 90
 *   days long, or the plan's own limits where a manager set them (`membership_plans.freeze_min_days`, `freeze_max_days`, read
 *   as they are when asked); an optional reason. Not over a suspension it already has. One open request per membership
 *   (`FRZ_OPEN`, by the database). No fee in this version.
 * - **The venue decides.** Its managers see the request in a queue; the venue's change alert email is sent where it asked to
 *   hear of changes (lib/notify.ts `changeAlerts`), else only the queue. Approving applies the existing suspension
 *   (lib/membership-suspensions.ts `suspendMembership`), in the same transaction, so everything a suspension does still
 *   happens (flags, the holder's email, an extension where the plan says so, the activity log); declining needs a reason.
 *   Front desk does neither (lib/roles.ts). The member is told either way, by email through the outbox, in their language.
 * - **Withdrawn** by the member while it is open.
 * - **The member's reason** is theirs: shown to the venue's staff, never copied into the suspension, cleared 90 days after the
 *   request closed (lib/privacy.ts) and when the account that asked is erased.
 */

export const FREEZE_MIN_DAYS = 7;
export const FREEZE_MAX_DAYS = 90;
export const MAX_FREEZE_REASON = 300;

export type FreezeStatus = "open" | "approved" | "declined" | "withdrawn";

export interface FreezeRequest {
  id: number;
  membershipId: number;
  membershipCode: string;
  venueId: number;
  venueName: string;
  /** Whose the membership is, as staff see it: the holder's name, and a child's own membership's child. */
  holderName: string;
  holderParticipantName: string | null;
  requestedAs: "holder" | "guardian";
  /** The account that asked, by name, for staff; null once it is erased. */
  requestedBy: string | null;
  from: string;
  until: string;
  days: number;
  reason: string | null;
  status: FreezeStatus;
  createdAt: string;
  closedAt: string | null;
  decidedBy: string | null;
  declineReason: string | null;
  suspensionId: number | null;
}

interface Row {
  id: number;
  membership_id: number;
  code: string;
  venue_id: number;
  venue_name: string;
  holder_name: string;
  holder_participant_name: string | null;
  requested_as: "holder" | "guardian";
  requested_by_user_id: number | null;
  requested_by: string | null;
  starts_on: string;
  until_on: string;
  reason: string | null;
  status: FreezeStatus;
  created_at: unknown;
  closed_at: unknown;
  decided_by_name: string | null;
  decline_reason: string | null;
  suspension_id: number | null;
}

const SELECT = `
  SELECT f.*, m.code, v.name AS venue_name, m.holder_name, hp.display_name AS holder_participant_name, u.name AS requested_by
    FROM membership_freeze_requests f JOIN memberships m ON m.id = f.membership_id JOIN venues v ON v.id = f.venue_id
    LEFT JOIN participants hp ON hp.id = m.holder_participant_id LEFT JOIN users u ON u.id = f.requested_by_user_id`;

const iso = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v));

/** Days from the first to the last, both counted. */
export function freezeDays(from: string, until: string): number {
  const at = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
  return Math.round((at(until) - at(from)) / 86_400_000) + 1;
}

const toView = (r: Row): FreezeRequest => ({
  id: r.id,
  membershipId: r.membership_id,
  membershipCode: r.code,
  venueId: r.venue_id,
  venueName: r.venue_name,
  holderName: r.holder_name,
  holderParticipantName: r.holder_participant_name,
  requestedAs: r.requested_as,
  requestedBy: r.requested_by,
  from: r.starts_on,
  until: r.until_on,
  days: freezeDays(r.starts_on, r.until_on),
  reason: r.reason,
  status: r.status,
  createdAt: iso(r.created_at) ?? "",
  closedAt: iso(r.closed_at),
  decidedBy: r.decided_by_name,
  declineReason: r.decline_reason,
  suspensionId: r.suspension_id,
});

type Refused = Refusal & { status: number };
const refused = (status: number, ...args: Parameters<typeof refuse>): Refused => ({ ...refuse(...args), status });

interface MembershipRow {
  id: number;
  code: string;
  venue_id: number;
  venue_name: string;
  user_id: number | null;
  holder_kind: "customer" | "participant";
  holder_phone: string;
  holder_participant_id: number | null;
  holder_participant_name: string | null;
  status: string;
  starts_on: string;
  expires_on: string;
  plan: number | null;
}

const MEMBERSHIP = `SELECT m.id, m.code, m.venue_id, v.name AS venue_name, m.user_id, m.holder_kind, m.holder_phone, m.holder_participant_id,
       hp.display_name AS holder_participant_name, m.status, m.starts_on, m.expires_on, COALESCE(m.tier_id, m.plan_id) AS plan
  FROM memberships m JOIN venues v ON v.id = m.venue_id LEFT JOIN participants hp ON hp.id = m.holder_participant_id`;

/** How this account may ask for this membership: as its holder, or a guardian of the child whose own it is; null: it may not. */
async function askingAs(userId: number, m: MembershipRow): Promise<"holder" | "guardian" | null> {
  if (m.holder_kind === "participant") {
    if (m.holder_participant_id === null) return null;
    if (m.user_id === userId) return "guardian";
    const { guardianshipOf } = await import("./participants");
    return (await guardianshipOf(userId, m.holder_participant_id, { live: true })) ? "guardian" : null;
  }
  if (m.user_id === userId) return "holder";
  // Sold at the counter on the account's proved number, and not yet linked.
  const proved = await getDb()
    .prepare("SELECT 1 AS x FROM users WHERE id = ? AND verified_phone IS NOT NULL AND phone_key(verified_phone) = phone_key(?)")
    .get(userId, m.holder_phone);
  return proved ? "holder" : null;
}

/** The shortest and longest freeze a member may ask for on this membership: its plan's, where a manager set them, else 7 and 90. */
export async function freezeLimits(planId: number | null): Promise<{ min: number; max: number }> {
  const row = planId === null ? undefined : ((await getDb().prepare("SELECT freeze_min_days, freeze_max_days FROM membership_plans WHERE id = ?").get(planId)) as
    | { freeze_min_days: number | null; freeze_max_days: number | null }
    | undefined);
  return { min: row?.freeze_min_days ?? FREEZE_MIN_DAYS, max: row?.freeze_max_days ?? FREEZE_MAX_DAYS };
}

/** A membership the account may ask to freeze, with its limits and its latest request. */
export interface Freezable {
  membershipId: number;
  code: string;
  venueName: string;
  startsOn: string;
  expiresOn: string;
  /** A child's own membership: the child's name (the account is their guardian). */
  forName: string | null;
  limits: { min: number; max: number };
  /** Its open request, or the last one closed in the past 30 days. */
  request: FreezeRequest | null;
}

/** The memberships this account may ask to freeze (running, or yet to start), each with its limits and latest request. */
export async function freezableFor(userId: number): Promise<Freezable[]> {
  const today = todayISO();
  const db = getDb();
  const rows = (await db
    .prepare(
      `${MEMBERSHIP} WHERE m.status = 'active' AND m.expires_on >= ?
          AND (m.user_id = ?
               OR (m.holder_kind = 'customer' AND EXISTS (SELECT 1 FROM users u WHERE u.id = ? AND u.verified_phone IS NOT NULL AND phone_key(u.verified_phone) = phone_key(m.holder_phone)))
               OR (m.holder_kind = 'participant' AND EXISTS (SELECT 1 FROM participant_guardians g WHERE g.participant_id = m.holder_participant_id AND g.user_id = ?)))
        ORDER BY m.expires_on, m.id`
    )
    .all(today, userId, userId, userId)) as MembershipRow[];
  const out: Freezable[] = [];
  for (const m of rows) {
    if (!(await askingAs(userId, m))) continue;
    const last = (await db
      .prepare(`${SELECT} WHERE f.membership_id = ? AND (f.status = 'open' OR f.closed_at >= now() - interval '30 days') ORDER BY f.id DESC LIMIT 1`)
      .get(m.id)) as Row | undefined;
    out.push({
      membershipId: m.id,
      code: m.code,
      venueName: m.venue_name,
      startsOn: m.starts_on,
      expiresOn: m.expires_on,
      forName: m.holder_kind === "participant" ? m.holder_participant_name : null,
      limits: await freezeLimits(m.plan),
      request: last ? toView(last) : null,
    });
  }
  return out;
}

export type AskResult = { ok: true; request: FreezeRequest } | Refused;

/**
 * The member asks (`{ membershipId, from, until, reason? }`): checked as above, recorded open, the venue told where it asked to
 * hear of changes. A second open request for the membership is refused by the database (`FRZ_OPEN`).
 */
export async function askToFreeze(userId: number, input: { membershipId?: unknown; from?: unknown; until?: unknown; reason?: unknown }): Promise<AskResult> {
  const { declaredAdult } = await import("./player-profiles");
  if ((await declaredAdult(userId)) === false) return refused(403, "FRZ_ADULT");
  const id = Number(input.membershipId);
  if (!Number.isInteger(id) || id <= 0) return refused(404, "FRZ_NOT_FOUND");
  const from = typeof input.from === "string" ? input.from : "";
  const until = typeof input.until === "string" ? input.until : "";
  if (!isValidDateString(from) || !isValidDateString(until) || until < from) return refused(400, "FRZ_DATES");
  if (input.reason !== undefined && input.reason !== null && typeof input.reason !== "string") return refused(400, "FRZ_REASON", { max: MAX_FREEZE_REASON });
  const reason = typeof input.reason === "string" && input.reason.trim() !== "" ? input.reason.trim() : null;
  if (reason !== null && reason.length > MAX_FREEZE_REASON) return refused(400, "FRZ_REASON", { max: MAX_FREEZE_REASON });
  const db = getDb();
  try {
    return await withTransaction(async (): Promise<AskResult> => {
      const m = (await db.prepare(`${MEMBERSHIP} WHERE m.id = ? FOR UPDATE OF m`).get(id)) as MembershipRow | undefined;
      if (!m) return refused(404, "FRZ_NOT_FOUND");
      const as = await askingAs(userId, m);
      if (!as) return refused(404, "FRZ_NOT_FOUND");
      const today = todayISO();
      if (m.status !== "active" || m.expires_on < today) return refused(409, "FRZ_NOT_ACTIVE");
      if (from <= today) return refused(400, "FRZ_FROM_FUTURE", { date: addDays(today, 1) });
      if (from > m.expires_on) return refused(400, "FRZ_AFTER_END", { until: m.expires_on });
      const limits = await freezeLimits(m.plan);
      const days = freezeDays(from, until);
      if (days < limits.min || days > limits.max) return refused(400, "FRZ_LENGTH", { min: limits.min, max: limits.max });
      const clash = (await db
        .prepare(
          `SELECT starts_on, ends_on FROM membership_suspensions WHERE membership_id = ? AND (ends_on IS NULL OR ends_on >= starts_on)
              AND (ends_on IS NULL OR ends_on >= ?) AND starts_on <= ? LIMIT 1`
        )
        .get(m.id, from, until)) as { starts_on: string; ends_on: string | null } | undefined;
      if (clash) return refused(409, "FRZ_OVERLAP", { from: clash.starts_on, until: clash.ends_on ?? "" });
      if (await db.prepare("SELECT 1 AS x FROM membership_freeze_requests WHERE membership_id = ? AND status = 'open'").get(m.id)) return refused(409, "FRZ_OPEN");
      const info = await db
        .prepare(
          `INSERT INTO membership_freeze_requests (membership_id, venue_id, requested_by_user_id, requested_as, starts_on, until_on, reason)
           VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`
        )
        .get(m.id, m.venue_id, userId, as, from, until, reason) as { id: number };
      const request = toView((await db.prepare(`${SELECT} WHERE f.id = ?`).get(info.id)) as Row);
      await alertVenue(request);
      return { ok: true, request };
    });
  } catch (err) {
    if (isUniqueViolation(err)) return refused(409, "FRZ_OPEN");
    throw err;
  }
}

/** The member takes back an open request (any account that may ask for the membership). */
export async function withdrawFreeze(userId: number, requestId: number): Promise<{ ok: true; request: FreezeRequest } | Refused> {
  if (!Number.isInteger(requestId) || requestId <= 0) return refused(404, "FRZ_NOT_FOUND");
  const db = getDb();
  return withTransaction(async () => {
    const row = (await db.prepare(`${SELECT} WHERE f.id = ? FOR UPDATE OF f`).get(requestId)) as Row | undefined;
    if (!row) return refused(404, "FRZ_NOT_FOUND");
    const m = (await db.prepare(`${MEMBERSHIP} WHERE m.id = ?`).get(row.membership_id)) as MembershipRow;
    if (row.requested_by_user_id !== userId && !(await askingAs(userId, m))) return refused(404, "FRZ_NOT_FOUND");
    if (row.status !== "open") return refused(409, "FRZ_CLOSED");
    await db.prepare("UPDATE membership_freeze_requests SET status = 'withdrawn', closed_at = now() WHERE id = ? AND status = 'open'").run(requestId);
    return { ok: true as const, request: toView((await db.prepare(`${SELECT} WHERE f.id = ?`).get(requestId)) as Row) };
  });
}

/** A venue's open requests, oldest first, and those closed in the past 30 days, newest first. */
export async function freezeQueue(venueId: number): Promise<{ open: FreezeRequest[]; recent: FreezeRequest[] }> {
  const db = getDb();
  const open = (await db.prepare(`${SELECT} WHERE f.venue_id = ? AND f.status = 'open' ORDER BY f.starts_on, f.id`).all(venueId)) as Row[];
  const recent = (await db
    .prepare(`${SELECT} WHERE f.venue_id = ? AND f.status <> 'open' AND f.closed_at >= now() - interval '30 days' ORDER BY f.closed_at DESC, f.id DESC LIMIT 20`)
    .all(venueId)) as Row[];
  return { open: open.map(toView), recent: recent.map(toView) };
}

/** One request, for a route to check which venue it is at. */
export async function freezeRequestById(id: number): Promise<FreezeRequest | null> {
  const row = (await getDb().prepare(`${SELECT} WHERE f.id = ?`).get(id)) as Row | undefined;
  return row ? toView(row) : null;
}

type Staff = { id: number; name: string };

export type DecideResult = { ok: true; request: FreezeRequest; flagged: number } | Refused;

/**
 * A manager decides an open request. `approve`: the membership is suspended for the days asked, through `suspendMembership`
 * in this transaction (its own checks, flags, email to the holder and log), the request linked to the suspension; refused
 * where the first day has passed (`FRZ_PAST`: decline it, or suspend from today by hand) or the suspension is. `decline`:
 * with a reason (`FRZ_DECLINE_REASON`), which the member is told. Either way the member who asked is emailed, in their
 * language, unless the suspension's own email to the same account already says it.
 */
export async function decideFreeze(staff: Staff, requestId: number, input: { decision?: unknown; reason?: unknown }): Promise<DecideResult> {
  if (input.decision !== "approve" && input.decision !== "decline") return refused(400, "FRZ_DECISION");
  const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, MAX_FREEZE_REASON) : "";
  if (input.decision === "decline" && reason.length < 3) return refused(400, "FRZ_DECLINE_REASON");
  const db = getDb();
  const done = await withTransaction(async (): Promise<DecideResult & { holderUser?: number | null }> => {
    const row = (await db.prepare(`${SELECT} WHERE f.id = ? FOR UPDATE OF f`).get(requestId)) as Row | undefined;
    if (!row) return refused(404, "FRZ_NOT_FOUND");
    if (row.status !== "open") return refused(409, "FRZ_CLOSED");
    if (input.decision === "decline") {
      await db
        .prepare("UPDATE membership_freeze_requests SET status = 'declined', closed_at = now(), decided_by_admin_id = ?, decided_by_name = ?, decline_reason = ? WHERE id = ?")
        .run(staff.id, staff.name, reason, row.id);
      await logAction(staff, {
        venueId: row.venue_id,
        action: "membership.freeze_declined",
        detail: `${row.code}: the member's request to freeze it from ${row.starts_on} until ${row.until_on} declined. Reason: ${reason}`,
      });
      return { ok: true, request: toView((await db.prepare(`${SELECT} WHERE f.id = ?`).get(row.id)) as Row), flagged: 0 };
    }
    if (row.starts_on <= todayISO()) return refused(409, "FRZ_PAST", { from: row.starts_on });
    const { suspendMembership } = await import("./membership-suspensions");
    // The suspension's reason says whose it was; the member's own words stay on the request alone.
    const suspended = await suspendMembership(staff, row.membership_id, { from: row.starts_on, until: row.until_on, reason: `Asked for by the member (request ${row.id})` });
    if (!suspended.ok) return suspended;
    await db
      .prepare("UPDATE membership_freeze_requests SET status = 'approved', closed_at = now(), decided_by_admin_id = ?, decided_by_name = ?, suspension_id = ? WHERE id = ?")
      .run(staff.id, staff.name, suspended.suspension.id, row.id);
    await logAction(staff, {
      venueId: row.venue_id,
      action: "membership.freeze_approved",
      detail: `${row.code}: the member's request to freeze it from ${row.starts_on} until ${row.until_on} approved and applied as a suspension`,
    });
    const holder = (await db.prepare("SELECT user_id FROM memberships WHERE id = ?").get(row.membership_id)) as { user_id: number | null };
    return { ok: true, request: toView((await db.prepare(`${SELECT} WHERE f.id = ?`).get(row.id)) as Row), flagged: suspended.flagged, holderUser: holder.user_id };
  });
  if (!done.ok) return done;
  const { holderUser, ...result } = done;
  const asker = ((await db.prepare("SELECT requested_by_user_id AS u FROM membership_freeze_requests WHERE id = ?").get(requestId)) as { u: number | null }).u;
  // Approved: the holder's account had the suspension's own email; the member who asked hears too where that was another account.
  if (asker !== null && (result.request.status === "declined" || asker !== holderUser)) await tellMember(asker, result.request);
  return result;
}

/** The member who asked, by email through the outbox, in the language their account last used. */
async function tellMember(userId: number, request: FreezeRequest): Promise<void> {
  const user = (await getDb().prepare("SELECT name, email FROM users WHERE id = ?").get(userId)) as { name: string; email: string | null } | undefined;
  if (!user?.email) return;
  const { siteName } = await import("./site");
  const { linkIn } = await import("./link-locale");
  const locale = await accountLocale(userId);
  const t = translator(locale, siteName());
  const vars = { venue: request.venueName, code: request.membershipCode, from: request.from, until: request.until, reason: request.declineReason ?? "" };
  const approved = request.status === "approved";
  const subject: Phrase = approved ? "frz.mail.approvedSubject" : "frz.mail.declinedSubject";
  const body: Phrase[] = approved ? ["frz.mail.approved"] : ["frz.mail.declined", "frz.mail.declinedReason"];
  const text = `${t("mail.hi", { name: user.name.split(/\s+/)[0] })}\n\n${body.map((k) => t(k, vars)).join(t.locale === "zh" ? "" : " ")}\n\n${linkIn(`${baseUrl()}/account`, locale)}\n\n${siteName()}`;
  await enqueue({
    venueId: request.venueId,
    kind: "account_email",
    channel: "email",
    recipient: user.email,
    locale,
    subject: "msg.programmeSubject",
    body: "msg.programmeBody",
    vars: { subject: t(subject, vars), text },
    dedupeKey: `freeze:${request.id}:${request.status}`,
  });
}

/**
 * The venue hears of a new request where it asked to hear of customers' changes (its change alerts, at the address its
 * new-booking alerts go to), in the staff language it chose; otherwise the request waits in the queue alone.
 */
async function alertVenue(request: FreezeRequest): Promise<void> {
  const { bookingAlerts, changeAlerts } = await import("./notify");
  if (!(await changeAlerts(request.venueId)).changes) return;
  const alerts = await bookingAlerts(request.venueId);
  if (!alerts.email) return;
  const t = staffTranslator(staffReaderLocale(alerts.locale));
  const vars = { code: request.membershipCode, venue: request.venueName, from: request.from, until: request.until, days: request.days };
  const { siteName } = await import("./site");
  await emailPlain({
    to: alerts.email,
    subject: t("frz.alert.subject", vars),
    text: `${t("frz.alert.body", vars)}\n\n${baseUrl()}/admin\n\n${siteName()}`,
    kind: "staff_alert",
    venueId: request.venueId,
    dedupeKey: `freeze-alert:${request.id}`,
    locale: t.locale,
  });
}

/** An account erased: its open requests withdrawn, every reason it gave cleared, and the requests no longer name it. */
export async function forgetFreezeRequestsOfUser(userId: number): Promise<void> {
  const db = getDb();
  await db.prepare("UPDATE membership_freeze_requests SET status = 'withdrawn', closed_at = now() WHERE requested_by_user_id = ? AND status = 'open'").run(userId);
  await db.prepare("UPDATE membership_freeze_requests SET reason = NULL, requested_by_user_id = NULL WHERE requested_by_user_id = ?").run(userId);
}

/** The requests an account made, for its data export: the dates, its own reason, and how each ended. */
export async function freezeRequestsExport(userId: number): Promise<Record<string, unknown>[]> {
  const rows = (await getDb().prepare(`${SELECT} WHERE f.requested_by_user_id = ? ORDER BY f.id`).all(userId)) as Row[];
  return rows.map((r) => {
    const v = toView(r);
    return { membership: v.membershipCode, venue: v.venueName, from: v.from, until: v.until, reason: v.reason, status: v.status, askedAt: v.createdAt, closedAt: v.closedAt, declineReason: v.declineReason };
  });
}
