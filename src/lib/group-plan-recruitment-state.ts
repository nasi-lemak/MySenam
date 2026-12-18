/** Shared server-side read state: approval is not payment or confirmation.
 * All SQL fragments below use the request alias r. */
export type RecruitmentRequestState = "pending" | "held" | "expired" | "withdrawn" | "declined" | "released" | "invalidated" | "converted";
export const RECRUITMENT_STATE = `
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
  END`;
export const RECRUITMENT_LATEST = `NOT EXISTS (
  SELECT 1 FROM group_plan_recruitment_requests newer
  WHERE newer.plan_id = r.plan_id AND newer.owner_id = r.owner_id
    AND ((newer.approved_at IS NOT NULL AND r.approved_at IS NULL)
      OR ((newer.approved_at IS NULL) = (r.approved_at IS NULL) AND newer.id > r.id))
)`;
