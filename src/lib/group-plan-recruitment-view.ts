import { getDb, withTransaction } from "./db";
import { validPlanToken } from "./group-plans";
import { recruitmentProposal, RECRUITMENT_PENDING_LIMITS } from "./group-plan-recruitment-approval";
import { recruitmentApprovalPolicy, recruitmentSlotEligible } from "./recruitment-approval-eligibility";
import { bookingTerms } from "./booking-terms";
import { quoteFor } from "./store";
import type { User } from "./auth";

type Scope = readonly number[] | undefined;
export const recruitmentVenueInScope = (venueId: number, scope: Scope) => scope === undefined || scope.includes(venueId);
export const recruitmentId = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
const revision = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;
const minute = (value: unknown, max: number): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= max;

export function readRecruitmentRequest(planId: string, body: Record<string, unknown>) {
  const { generation, revision: rev, venueId, courtId, date, startMin, endMin, minutes } = body;
  if (!validPlanToken(planId) || !revision(generation) || !revision(rev) || !recruitmentId(venueId) ||
      !recruitmentId(courtId) || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !minute(startMin, 1439) || !minute(endMin, 1680) || endMin <= startMin ||
      !minute(minutes, 120) || minutes < 15) return null;
  return { planId, generation, revision: rev, venueId, courtId, date, startMin, endMin, minutes };
}

/** A plan path is not authority, nor is a request id. Resolve its immutable
 * venue only after matching the session owner and the route's plan. */
export async function ownedRecruitmentRequestVenue(planId: string, ownerId: number, requestId: number, scope: Scope): Promise<number | null> {
  if (!validPlanToken(planId) || !recruitmentId(ownerId) || !recruitmentId(requestId)) return null;
  const row = await getDb().prepare("SELECT venue_id FROM group_plan_recruitment_requests WHERE id = ? AND plan_id = ? AND owner_id = ?")
    .get(requestId, planId, ownerId) as { venue_id: number } | undefined;
  return row && recruitmentVenueInScope(row.venue_id, scope) ? row.venue_id : null;
}

type RequestState = "pending" | "held" | "expired" | "withdrawn" | "declined" | "released" | "invalidated" | "converted";
type RequestRow = {
  id: number; venue_id: number; venue_name: string; court_id: number; court_name: string; slot_date: string;
  start_min: number; end_min: number; requested_minutes: number; proposal_generation: number; recovery_revision: number;
  request_expires_ms: number; grant_expires_ms: number | null; state: RequestState;
};
const requestFields = `
  r.id, r.venue_id, v.name AS venue_name, r.court_id, c.name AS court_name, r.slot_date, r.start_min, r.end_min,
  r.requested_minutes, r.proposal_generation, r.recovery_revision,
  (extract(epoch FROM r.request_expires_at) * 1000)::float8 AS request_expires_ms,
  (extract(epoch FROM r.grant_expires_at) * 1000)::float8 AS grant_expires_ms,
  CASE
    WHEN r.release_reason = 'converted' THEN 'converted'
    WHEN r.release_reason = 'expired' THEN 'expired'
    WHEN r.release_reason = 'host_withdrew' OR r.request_close_reason = 'host_withdrew' THEN 'withdrawn'
    WHEN r.request_close_reason = 'manager_declined' THEN 'declined'
    WHEN r.release_reason = 'venue_withdrew' OR r.release_reason = 'released' THEN 'released'
    WHEN r.request_closed_at IS NOT NULL OR r.released_at IS NOT NULL THEN 'invalidated'
    WHEN r.approved_at IS NOT NULL AND r.grant_expires_at > clock_timestamp() THEN 'held'
    WHEN r.approved_at IS NULL AND r.request_expires_at > clock_timestamp() THEN 'pending'
    ELSE 'expired'
  END AS state`;
const fromRequest = `FROM group_plan_recruitment_requests r
  JOIN venues v ON v.id = r.venue_id JOIN courts c ON c.id = r.court_id AND c.venue_id = r.venue_id`;

/** No plan token, owner id, organiser contact, participant info, booking
 * credential, staff id, or internal release detail leaves the manager view. */
function requestView(r: RequestRow) {
  return {
    requestId: r.id, venueId: r.venue_id, venueName: r.venue_name, courtId: r.court_id, courtName: r.court_name,
    date: r.slot_date, startMin: r.start_min, endMin: r.end_min, minutes: r.requested_minutes,
    state: r.state, requestExpiresAtMs: r.request_expires_ms, grantExpiresAtMs: r.grant_expires_ms,
  };
}

/** The manager sees only current unanswered requests and active grants in
 * their own venue; expired records never crowd out actionable requests. */
export async function venueRecruitmentQueue(venueId: number) {
  const rows = await getDb().prepare(`SELECT ${requestFields} ${fromRequest}
    WHERE r.venue_id = ? AND ((r.approved_at IS NULL AND r.request_closed_at IS NULL AND r.request_expires_at > clock_timestamp())
      OR (r.approved_at IS NOT NULL AND r.released_at IS NULL AND r.grant_expires_at > clock_timestamp()))
    ORDER BY (r.approved_at IS NULL) DESC, COALESCE(r.grant_expires_at, r.request_expires_at), r.id LIMIT 50`)
    .all(venueId) as RequestRow[];
  return { requests: rows.map(requestView), pendingLimit: RECRUITMENT_PENDING_LIMITS.venue };
}

/** Owner-session-only read; never added to the public plan response. Price
 * and terms are advisory; conversion rechecks both transactionally. */
export async function ownerRecruitmentView(planId: string, user: User, scope: Scope) {
  if (!validPlanToken(planId)) return null;
  return withTransaction(async () => {
    const db = getDb();
    const owns = await db.prepare("SELECT id FROM group_plans WHERE id = ? AND owner_id = ?").get(planId, user.id);
    if (!owns) return null;
    const row = await db.prepare(`SELECT ${requestFields}, r.converted_booking_id, b.code AS booking_code,
      CASE WHEN b.status = 'confirmed' AND (b.payment_status = 'paid' OR b.deposit_paid > 0) THEN 'standing'
        WHEN b.status = 'confirmed' AND b.hold_until > datetime('now') THEN 'awaitingPayment'
        ELSE 'ended' END AS booking_state
      ${fromRequest} LEFT JOIN bookings b ON b.id = r.converted_booking_id AND b.user_id = r.owner_id
      WHERE r.plan_id = ? AND r.owner_id = ? ORDER BY (r.approved_at IS NOT NULL) DESC, r.id DESC LIMIT 1`)
      .get(planId, user.id) as (RequestRow & { converted_booking_id: number | null; booking_code: string | null; booking_state: "awaitingPayment" | "standing" | "ended" }) | undefined;
    const ownRequest = row && recruitmentVenueInScope(row.venue_id, scope) ? row : null;
    const request = ownRequest ? requestView(ownRequest) : null;
    const p = await recruitmentProposal(planId, user.id);
    // A previously granted plan never receives a second solicitation, even
    // if its chosen venue has changed. Retrying a converted booking is private.
    const used = !!await db.prepare("SELECT id FROM group_plan_recruitment_requests WHERE plan_id = ? AND approved_at IS NOT NULL").get(planId);
    const bookingCode = ownRequest?.state === "converted" ? ownRequest.booking_code : null;
    const bookingState = ownRequest?.state === "converted" ? ownRequest.booking_state : null;
    if (!p || !recruitmentVenueInScope(p.venueId, scope))
      return { request, candidate: null, checkout: null, bookingCode, bookingState, used };
    const policy = await recruitmentApprovalPolicy(p.venueId);
    const current = ownRequest !== null && ownRequest.proposal_generation === p.generation && ownRequest.recovery_revision === p.revision;
    let candidate = null;
    if (policy && !used && !(current && (request?.state === "pending" || request?.state === "declined")) &&
        await recruitmentSlotEligible(p)) {
      const now = await db.prepare("SELECT (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS ms").get() as { ms: number };
      const availableMinutes = Math.min(policy.minutes, Math.floor((Math.min(p.planExpiresAtMs, p.startsAtMs - policy.resaleMinutes * 60_000) - now.ms) / 60_000));
      if (availableMinutes >= 15) candidate = { generation: p.generation, revision: p.revision, venueId: p.venueId, courtId: p.courtId,
        date: p.date, startMin: p.startMin, endMin: p.endMin, maximumMinutes: availableMinutes };
    }
    let checkout = null;
    if (current && ownRequest?.state === "held" && policy) {
      const q = await quoteFor({ courtId: p.courtId, sport: p.choices.sport, date: p.date, start: p.startMin, end: p.endMin,
        userId: user.id, phone: user.phone, by: "customer" });
      const terms = await bookingTerms(p.venueId, p.choices.sport);
      if (q.ok && q.allowed && q.span.start === p.startMin && q.span.end === p.endMin && terms && q.quote.total > 0)
        checkout = { totalCents: Math.round(q.quote.total * 100), terms };
    }
    return { request, candidate, checkout, bookingCode, bookingState, used };
  });
}

/** Type-only contracts for the staged screens; the data readers stay server-side. */
export type OwnerRecruitmentView = NonNullable<Awaited<ReturnType<typeof ownerRecruitmentView>>>;
export type VenueRecruitmentQueue = Awaited<ReturnType<typeof venueRecruitmentQueue>>;
export type RecruitmentRequestView = VenueRecruitmentQueue["requests"][number];
