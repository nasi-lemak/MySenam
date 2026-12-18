import { getDb, withTransaction } from "./db";

/** Kept below claims/store to avoid cyclic dependencies. The migration's
 * terminal-state trigger deactivates every space and queues waitlist work. */
export async function releaseRecruitmentClaimSource(holdId: number): Promise<number> {
  return withTransaction(async () => {
    const db = getDb();
    const row = await db.prepare(`
      SELECT r.id, r.released_at FROM group_plan_recruitment_requests r
      JOIN group_plan_recruitment_holds h ON h.approval_request_id = r.id
      WHERE h.id = ? FOR UPDATE OF r
    `).get(holdId) as { id: number; released_at: unknown | null } | undefined;
    if (!row || row.released_at !== null) return 0;
    const count = await db.prepare("SELECT COUNT(*)::int AS n FROM claims WHERE recruitment_hold_id = ? AND active").get(holdId) as { n: number };
    await db.prepare(`
      UPDATE group_plan_recruitment_requests SET released_at = clock_timestamp(),
        release_reason = CASE WHEN grant_expires_at <= clock_timestamp() THEN 'expired' ELSE 'released' END
      WHERE id = ?
    `).run(row.id);
    return count.n;
  });
}

/** Also used by a conflicting ordinary claim, which may be the first
 * visitor after expiry. Never call the waiting-list worker from that claim. */
export async function expireRecruitmentGrants(courtId?: number): Promise<number> {
  return (await getDb().prepare(`
    UPDATE group_plan_recruitment_requests r SET released_at = clock_timestamp(), release_reason = 'expired'
    WHERE r.approved_at IS NOT NULL AND r.released_at IS NULL AND r.grant_expires_at <= clock_timestamp()
      ${courtId === undefined ? "" : `AND (r.court_id = ? OR r.court_id IN (
        SELECT linked.court_id FROM court_spaces origin JOIN court_spaces linked ON linked.space_id = origin.space_id
        WHERE origin.court_id = ?))`}
  `).run(...(courtId === undefined ? [] : [courtId, courtId]))).changes;
}

/** Outages cancel only outstanding holds of shared spaces whose occupied
 * range (including conservative separation) conflicts with the outage.
 * Called in the same transaction as the actual outage claim. */
export async function releaseRecruitmentForOutage(courtId: number, during: string): Promise<number> {
  return (await getDb().prepare(`
    UPDATE group_plan_recruitment_requests r SET released_at = clock_timestamp(), release_reason = 'outage'
    WHERE r.approved_at IS NOT NULL AND r.released_at IS NULL AND EXISTS (
      SELECT 1 FROM group_plan_recruitment_holds h JOIN claims c ON c.recruitment_hold_id = h.id
      WHERE h.approval_request_id = r.id AND c.active
        AND c.space_id IN (SELECT space_id FROM court_spaces WHERE court_id = ?)
        AND tstzrange(lower(c.occupied) - c.separation_before * INTERVAL '1 minute',
          upper(c.occupied) + c.separation_after * INTERVAL '1 minute', '[)') && ?::tstzrange
    )
  `).run(courtId, during)).changes;
}

/** Topology is part of exact capacity: changing the set of spaces on a
 * whole invalidates a grant on that whole, not unrelated part bookings. */
export async function releaseRecruitmentForCourtChange(courtId: number): Promise<void> {
  const db = getDb();
  await db.prepare(`
    UPDATE group_plan_recruitment_requests SET request_closed_at = clock_timestamp(), request_close_reason = 'court_changed'
    WHERE court_id = ? AND approved_at IS NULL AND request_closed_at IS NULL
  `).run(courtId);
  await db.prepare(`
    UPDATE group_plan_recruitment_requests SET released_at = clock_timestamp(), release_reason = 'court_changed'
    WHERE court_id = ? AND approved_at IS NOT NULL AND released_at IS NULL
  `).run(courtId);
}
