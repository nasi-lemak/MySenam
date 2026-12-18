-- The staged request admission and manager queue only count live unanswered
-- requests. Partial indexes avoid scanning old plans during each attempt.
CREATE INDEX IF NOT EXISTS idx_recruitment_pending_owner ON group_plan_recruitment_requests(owner_id, request_expires_at)
  WHERE approved_at IS NULL AND request_closed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_recruitment_pending_venue ON group_plan_recruitment_requests(venue_id, request_expires_at)
  WHERE approved_at IS NULL AND request_closed_at IS NULL;
