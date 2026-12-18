import { getAdminById, roleAt, type Admin } from "./admin-auth";
import { getDb, withTransaction } from "./db";
import { recruitmentAdmissionsPaused } from "./recruitment-operations";
import { validPlanToken, type GroupPlanView } from "./group-plans";
import { instantOf, rangeLiteral } from "./interval";
import { LISTED_PUBLICLY } from "./listing";
import { venueZoneOf } from "./zones";
import { recruitmentApprovalPolicy, recruitmentSlotEligible, type RecruitmentSlot } from "./recruitment-approval-eligibility";

/** Staged endpoints fail closed while this and the capacity gate are false. */
export const RECRUITMENT_APPROVAL_READY = false;
const MINUTE = 60_000;
const COOLDOWN = 1440 * MINUTE;
const REQUEST_MINUTES = 30;
// Pending requests consume no court space, but must not overwhelm managers.
export const RECRUITMENT_PENDING_LIMITS = { account: 3, venue: 24 } as const;
const timestamp = (ms: number) => new Date(ms).toISOString();
const int = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

interface Proposal extends RecruitmentSlot {
  planId: string;
  ownerId: number;
  generation: number;
  revision: number;
  zone: string;
  startsAtMs: number;
  planExpiresAtMs: number;
}

export interface RecruitmentRequestInput {
  planId: string;
  generation: number;
  revision: number;
  venueId: number;
  courtId: number;
  date: string;
  startMin: number;
  endMin: number;
  minutes: number;
}
type RequestRow = {
  id: number; plan_id: string; owner_id: number; venue_id: number; court_id: number;
  proposal_generation: number; recovery_revision: number; slot_date: string;
  start_min: number; end_min: number; requested_minutes: number;
  request_expires_ms: number; approved_at: unknown | null; request_closed_at: unknown | null;
};
type Refusal = { ok: false; reason: "invalid" | "notFound" | "stale" | "disabled" | "ineligible" | "planUsed" |
  "accountLimit" | "venueLimit" | "cooldown" | "tooLate" | "pending" | "accountPending" | "queueFull" };
const refuse = (reason: Refusal["reason"]): Refusal => ({ ok: false, reason });

async function clock(): Promise<number> {
  const row = await getDb().prepare("SELECT (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS ms").get() as { ms: number };
  return Math.floor(row.ms);
}

/** Read and lock the current exact proposal inside an existing transaction. */
export async function recruitmentProposal(planId: string, ownerId: number, lock = false): Promise<Proposal | null> {
  const row = await getDb().prepare(`
    SELECT p.choices, p.dates, p.selected_option, p.recovery_revision, p.recruitment_proposal_generation,
      p.proposed_start_min, c.id AS court_id, v.id AS venue_id, v.time_zone, v.lat, v.lng,
      (extract(epoch FROM p.expires_at) * 1000)::float8 AS expires_ms
    FROM group_plans p
    JOIN users u ON u.id = p.owner_id
    JOIN venues v ON v.id = p.proposed_venue_id
    JOIN courts c ON c.id = p.proposed_court_id AND c.venue_id = v.id
    WHERE p.id = ? AND p.owner_id = ? AND u.email_confirmed_at IS NOT NULL
      AND p.selected_option IS NOT NULL AND p.closed_at IS NOT NULL
      AND p.booking_linked_at IS NULL AND p.linked_booking_id IS NULL
      AND p.expires_at > clock_timestamp() AND ${LISTED_PUBLICLY} AND v.access = 'public' AND c.capacity = 1
    ${lock ? "FOR UPDATE OF p" : ""}
  `).get(planId, ownerId) as {
    choices: string; dates: string; selected_option: number; recovery_revision: number; recruitment_proposal_generation: number;
    proposed_start_min: number; court_id: number; venue_id: number; time_zone: string | null; lat: number | null; lng: number | null; expires_ms: number;
  } | undefined;
  if (!row) return null;
  const choices = JSON.parse(row.choices) as GroupPlanView["choices"];
  const date = (JSON.parse(row.dates) as string[])[row.selected_option];
  const startMin = row.proposed_start_min;
  const endMin = startMin + choices.minutes;
  if (!date || !int(startMin, 0, 1439) || !int(endMin, startMin + 1, 1680)) return null;
  const zone = venueZoneOf(row);
  const startsAtMs = instantOf(date, startMin, zone).getTime();
  if (!Number.isFinite(startsAtMs)) return null;
  return { planId, ownerId, generation: row.recruitment_proposal_generation, revision: row.recovery_revision,
    venueId: row.venue_id, courtId: row.court_id, choices, date, startMin, endMin, zone, startsAtMs, planExpiresAtMs: row.expires_ms };
}

export const proposalLocked = (planId: string, ownerId: number) => recruitmentProposal(planId, ownerId, true);

function matches(p: Proposal, r: RecruitmentRequestInput): boolean {
  return p.planId === r.planId && p.generation === r.generation && p.revision === r.revision &&
    p.venueId === r.venueId && p.courtId === r.courtId && p.date === r.date &&
    p.startMin === r.startMin && p.endMin === r.endMin;
}

function requestInput(r: RequestRow): RecruitmentRequestInput {
  return { planId: r.plan_id, generation: r.proposal_generation, revision: r.recovery_revision,
    venueId: r.venue_id, courtId: r.court_id, date: r.slot_date, startMin: r.start_min, endMin: r.end_min, minutes: r.requested_minutes };
}

async function usedPlan(planId: string): Promise<boolean> {
  return !!await getDb().prepare("SELECT id FROM group_plan_recruitment_requests WHERE plan_id = ? AND approved_at IS NOT NULL").get(planId);
}

/** Authenticated owner explicitly asks; the subsequent manager decision is on
 * this exact immutable snapshot. No slot, grant, cooldown or money changes. */
export async function requestRecruitmentApproval(ownerId: number, input: RecruitmentRequestInput): Promise<Refusal | { ok: true; requestId: number }> {
  if (!validPlanToken(input.planId) || !int(ownerId, 1, 2147483647) || !int(input.minutes, 15, 120)) return refuse("invalid");
  return withTransaction(async () => {
    const db = getDb();
    if (await recruitmentAdmissionsPaused(true)) return refuse("disabled");
    // Reject guessed or stale snapshots before taking quota fences. Then take
    // the same account, venue and plan order as approval and recheck.
    const initial = await recruitmentProposal(input.planId, ownerId);
    if (!initial) return refuse("notFound");
    if (!matches(initial, input)) return refuse("stale");
    await db.prepare(`INSERT INTO recruitment_grant_account_fences (owner_id) VALUES (?)
      ON CONFLICT (owner_id) DO UPDATE SET owner_id = EXCLUDED.owner_id`).run(ownerId);
    await db.prepare(`INSERT INTO recruitment_grant_venue_fences (venue_id) VALUES (?)
      ON CONFLICT (venue_id) DO UPDATE SET venue_id = EXCLUDED.venue_id`).run(initial.venueId);
    await db.prepare("SELECT id FROM venues WHERE id = ? FOR UPDATE").get(initial.venueId);
    const p = await proposalLocked(input.planId, ownerId);
    if (!p) return refuse("notFound");
    if (!matches(p, input)) return refuse("stale");
    if (await usedPlan(p.planId)) return refuse("planUsed");
    const policy = await recruitmentApprovalPolicy(p.venueId);
    if (!policy) return refuse("disabled");
    if (input.minutes > policy.minutes) return refuse("invalid");
    const now = await clock();
    if (Math.min(p.planExpiresAtMs, p.startsAtMs - policy.resaleMinutes * MINUTE) - now < 15 * MINUTE) return refuse("tooLate");
    // Write the plan row so competing serializable requests retry rather
    // than both create an active request for the same generation.
    await db.prepare("UPDATE group_plans SET recruitment_proposal_generation = recruitment_proposal_generation WHERE id = ?").run(p.planId);
    // A manager's refusal is final for this exact proposal, not a prompt to
    // repeatedly request the same slot. A changed proposal has a new generation.
    if (await db.prepare(`SELECT id FROM group_plan_recruitment_requests
      WHERE plan_id = ? AND proposal_generation = ? AND request_close_reason = 'manager_declined' LIMIT 1`).get(p.planId, p.generation)) return refuse("stale");
    const existing = await db.prepare(`
      SELECT id, requested_minutes FROM group_plan_recruitment_requests
      WHERE plan_id = ? AND proposal_generation = ? AND approved_at IS NULL AND request_closed_at IS NULL AND request_expires_at > ?::timestamptz
      ORDER BY id DESC LIMIT 1
    `).get(p.planId, p.generation, timestamp(now)) as { id: number; requested_minutes: number } | undefined;
    if (existing) return existing.requested_minutes === input.minutes ? { ok: true, requestId: existing.id } : refuse("pending");
    const quotas = await db.prepare(`
      SELECT
        (SELECT COUNT(*)::int FROM group_plan_recruitment_requests WHERE owner_id = ? AND approved_at IS NULL
          AND request_closed_at IS NULL AND request_expires_at > ?::timestamptz) AS account,
        (SELECT COUNT(*)::int FROM group_plan_recruitment_requests WHERE venue_id = ? AND approved_at IS NULL
          AND request_closed_at IS NULL AND request_expires_at > ?::timestamptz) AS venue,
        (SELECT COUNT(*)::int FROM group_plan_recruitment_requests WHERE owner_id = ? AND approved_at IS NOT NULL
          AND released_at IS NULL AND grant_expires_at > ?::timestamptz) AS active,
        (SELECT (extract(epoch FROM last_granted_at) * 1000)::float8 FROM recruitment_grant_account_fences WHERE owner_id = ?) AS last_ms
    `).get(ownerId, timestamp(now), p.venueId, timestamp(now), ownerId, timestamp(now), ownerId) as { account: number; venue: number; active: number; last_ms: number | null };
    if (quotas.active > 0) return refuse("accountLimit");
    if (quotas.last_ms !== null && now - quotas.last_ms < COOLDOWN) return refuse("cooldown");
    if (quotas.account >= RECRUITMENT_PENDING_LIMITS.account) return refuse("accountPending");
    if (quotas.venue >= RECRUITMENT_PENDING_LIMITS.venue) return refuse("queueFull");
    if (!(await recruitmentSlotEligible(p))) return refuse("ineligible");
    const expires = Math.min(now + REQUEST_MINUTES * MINUTE, p.planExpiresAtMs);
    const result = await db.prepare(`
      INSERT INTO group_plan_recruitment_requests
        (plan_id, owner_id, venue_id, court_id, proposal_generation, recovery_revision, slot_date, start_min, end_min,
         requested_minutes, requested_at, request_expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::timestamptz, ?::timestamptz) RETURNING id
    `).get(p.planId, p.ownerId, p.venueId, p.courtId, p.generation, p.revision, p.date, p.startMin, p.endMin,
      input.minutes, timestamp(now), timestamp(expires)) as { id: number };
    return { ok: true, requestId: result.id };
  });
}

export interface RecruitmentGrant extends Proposal {
  requestId: number;
  approvedAtMs: number;
  expiresAtMs: number;
}
/** Server-only callback for the staged capacity adapter. It must write
 * the actual matching whole-court claim in the current DB transaction; false
 * or any thrown error rolls back approval and cooldown. No emails, gateway
 * calls or other external side effects here: serializable transactions retry. */
export type WriteRecruitmentCapacity = (grant: RecruitmentGrant) => Promise<boolean>;
export class RecruitmentCapacityUnavailable extends Error {
  constructor() { super("Recruitment capacity was not written"); }
}

async function loadRequest(id: number, venueId: number, lock = false): Promise<RequestRow | undefined> {
  return await getDb().prepare(`
    SELECT id, plan_id, owner_id, venue_id, court_id, proposal_generation, recovery_revision, slot_date, start_min, end_min,
      requested_minutes, approved_at, request_closed_at, (extract(epoch FROM request_expires_at) * 1000)::float8 AS request_expires_ms
    FROM group_plan_recruitment_requests WHERE id = ? AND venue_id = ?${lock ? " FOR UPDATE" : ""}
  `).get(id, venueId) as RequestRow | undefined;
}

/** Internal transaction for a future manager-only route. The caller must be
 * a freshly authenticated, branch-scoped manager and must supply the real
 * capacity adapter; the staged route must keep both readiness gates closed. Only the owner request is approved, never a bare link. */
export async function approveRecruitmentRequest(
  admin: Admin, venueId: number, requestId: number, writeCapacity: WriteRecruitmentCapacity,
): Promise<Refusal | { ok: true; requestId: number; expiresAtMs: number }> {
  if (!int(venueId, 1, 2147483647) || !int(requestId, 1, 2147483647) || roleAt(admin, venueId) !== "manager") return refuse("notFound");
  return withTransaction(async () => {
    const db = getDb();
    if (await recruitmentAdmissionsPaused(true)) return refuse("disabled");
    const freshAdmin = await getAdminById(admin.id);
    if (!freshAdmin || roleAt(freshAdmin, venueId) !== "manager") return refuse("notFound");
    const initial = await loadRequest(requestId, venueId);
    if (!initial) return refuse("notFound");
    // Both fences are actual writes, in account then venue order, so two
    // serializable approvals for different plans cannot both see old counts.
    await db.prepare(`INSERT INTO recruitment_grant_account_fences (owner_id) VALUES (?)
      ON CONFLICT (owner_id) DO UPDATE SET owner_id = EXCLUDED.owner_id`).run(initial.owner_id);
    await db.prepare(`INSERT INTO recruitment_grant_venue_fences (venue_id) VALUES (?)
      ON CONFLICT (venue_id) DO UPDATE SET venue_id = EXCLUDED.venue_id`).run(venueId);
    await db.prepare("SELECT id FROM venues WHERE id = ? FOR UPDATE").get(venueId);
    const p = await proposalLocked(initial.plan_id, initial.owner_id);
    const r = await loadRequest(requestId, venueId, true);
    if (!p || !r || r.request_closed_at !== null || !matches(p, requestInput(r))) return refuse("stale");
    if (r.approved_at !== null || await usedPlan(p.planId)) return refuse("planUsed");
    const policy = await recruitmentApprovalPolicy(venueId);
    if (!policy) return refuse("disabled");
    if (r.requested_minutes > policy.minutes) return refuse("invalid");
    if (!(await recruitmentSlotEligible(p))) return refuse("ineligible");
    const now = await clock();
    if (r.request_expires_ms <= now) return refuse("stale");
    const counts = await db.prepare(`
      SELECT
        (SELECT COUNT(*)::int FROM group_plan_recruitment_requests WHERE owner_id = ? AND approved_at IS NOT NULL
          AND released_at IS NULL AND grant_expires_at > ?::timestamptz) AS account,
        (SELECT COUNT(*)::int FROM group_plan_recruitment_requests WHERE venue_id = ? AND approved_at IS NOT NULL
          AND released_at IS NULL AND grant_expires_at > ?::timestamptz) AS venue,
        (SELECT (extract(epoch FROM last_granted_at) * 1000)::float8 FROM recruitment_grant_account_fences WHERE owner_id = ?) AS last_ms
    `).get(p.ownerId, timestamp(now), venueId, timestamp(now), p.ownerId) as { account: number; venue: number; last_ms: number | null };
    if (counts.account >= 1) return refuse("accountLimit");
    if (counts.venue >= policy.maxActive) return refuse("venueLimit");
    if (counts.last_ms !== null && now - counts.last_ms < COOLDOWN) return refuse("cooldown");
    const minutes = Math.min(r.requested_minutes, Math.floor((Math.min(p.planExpiresAtMs, p.startsAtMs - policy.resaleMinutes * MINUTE) - now) / MINUTE));
    if (minutes < 15) return refuse("tooLate");
    const expiresAtMs = now + minutes * MINUTE;
    const grant: RecruitmentGrant = { ...p, requestId, approvedAtMs: now, expiresAtMs };
    await db.prepare(`UPDATE group_plan_recruitment_requests SET approved_at = ?::timestamptz, approved_by = ?,
      grant_expires_at = ?::timestamptz, resale_minutes = ?, approved_during = ?::tstzrange WHERE id = ?`).run(timestamp(now), admin.id, timestamp(expiresAtMs), policy.resaleMinutes, rangeLiteral(p.date, p.startMin, p.endMin, p.zone), requestId);
    await db.prepare("UPDATE recruitment_grant_account_fences SET last_granted_at = ?::timestamptz WHERE owner_id = ?").run(timestamp(now), p.ownerId);
    if (!(await writeCapacity(grant))) throw new RecruitmentCapacityUnavailable();
    // Do not accept a callback that reports success without writing the
    // exact approval-bound source and every live space claim. The composite
    // source FKs verify the identity/interval/expiry, even on another writer.
    const held = await db.prepare(`
      SELECT h.id FROM group_plan_recruitment_holds h WHERE h.approval_request_id = ?
        AND h.expires_at > clock_timestamp()
        AND EXISTS (SELECT 1 FROM court_spaces s WHERE s.court_id = h.court_id)
        AND NOT EXISTS (SELECT 1 FROM court_spaces s WHERE s.court_id = h.court_id AND NOT EXISTS (
          SELECT 1 FROM claims c WHERE c.recruitment_hold_id = h.id AND c.space_id = s.space_id AND c.active
        ))
    `).get(requestId);
    if (!held) throw new RecruitmentCapacityUnavailable();
    return { ok: true, requestId, expiresAtMs };
  });
}
