import { type Admin } from "./admin-auth";
import { claim, lockCourts } from "./claims";
import { getDb } from "./db";
import { rangeLiteral, instantOf } from "./interval";
import { eligibleRecruitmentSlot } from "./recruitment-approval-eligibility";
import { approveRecruitmentRequest, type RecruitmentGrant } from "./group-plan-recruitment-approval";

/** Internal adapter; call only in the existing approval transaction. No
 * network operations, payment, booking, or external side effects. */
export async function writeRecruitmentCapacity(grant: RecruitmentGrant): Promise<boolean> {
  const first = await eligibleRecruitmentSlot(grant);
  if (!first) return false;
  await lockCourts([first.court]);
  const live = await eligibleRecruitmentSlot(grant);
  if (!live || live.zone !== grant.zone ||
      instantOf(grant.date, grant.startMin, live.zone).getTime() !== grant.startsAtMs) return false;
  const now = await getDb().prepare("SELECT (extract(epoch FROM clock_timestamp()) * 1000)::float8 AS ms").get() as { ms: number };
  if (now.ms >= grant.expiresAtMs) return false;
  const during = rangeLiteral(grant.date, grant.startMin, grant.endMin, live.zone);
  const row = await getDb().prepare(`
    INSERT INTO group_plan_recruitment_holds
      (approval_request_id, plan_id, owner_id, venue_id, court_id, recovery_revision, during, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?::tstzrange, ?::timestamptz, ?::timestamptz) RETURNING id
  `).get(grant.requestId, grant.planId, grant.ownerId, grant.venueId, grant.courtId, grant.revision, during,
    new Date(grant.expiresAtMs).toISOString(), new Date(grant.approvedAtMs).toISOString()) as { id: number };
  await claim({ court: live.court, source: { kind: "recruitment", recruitmentHoldId: row.id },
    date: grant.date, span: { start: grant.startMin, end: grant.endMin }, zone: live.zone,
    expiresAt: new Date(grant.expiresAtMs), ...live.buffers });
  return true;
}

/** Concrete internal composition, deliberately without any HTTP route.
 * Checkout and release are staged separately; routes and verification remain blockers. */
export function approveRecruitmentHold(admin: Admin, venueId: number, requestId: number) {
  return approveRecruitmentRequest(admin, venueId, requestId, writeRecruitmentCapacity);
}
