-- Both earlier sources are staged and have no live writer. An actual hold
-- must bind to precisely the manager-approved grant, not merely a plan ID.
ALTER TABLE group_plan_recruitment_requests ADD COLUMN IF NOT EXISTS approved_during TSTZRANGE;
ALTER TABLE group_plan_recruitment_requests DROP CONSTRAINT IF EXISTS recruitment_approved_interval;
ALTER TABLE group_plan_recruitment_requests ADD CONSTRAINT recruitment_approved_interval
  CHECK ((approved_at IS NULL) = (approved_during IS NULL)
    AND (approved_during IS NULL OR (NOT isempty(approved_during) AND NOT lower_inf(approved_during)
      AND NOT upper_inf(approved_during) AND lower_inc(approved_during) AND NOT upper_inc(approved_during)
      AND grant_expires_at <= lower(approved_during) - resale_minutes * INTERVAL '1 minute')));
-- Referenced by recruitment_hold_approved_identity below, so added only when missing (never dropped on a rerun).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'uq_recruitment_approved_identity') THEN
    ALTER TABLE group_plan_recruitment_requests ADD CONSTRAINT uq_recruitment_approved_identity
      UNIQUE (id, plan_id, owner_id, venue_id, court_id, recovery_revision, approved_during, grant_expires_at, approved_at);
  END IF;
END $$;

-- A populated table would mean someone enabled the staged writer before
-- binding it. Fail the migration rather than infer approvals for those rows.
ALTER TABLE group_plan_recruitment_holds ADD COLUMN IF NOT EXISTS approval_request_id INTEGER NOT NULL UNIQUE;
ALTER TABLE group_plan_recruitment_holds DROP CONSTRAINT IF EXISTS recruitment_hold_approved_identity;
ALTER TABLE group_plan_recruitment_holds ADD CONSTRAINT recruitment_hold_approved_identity
  FOREIGN KEY (approval_request_id, plan_id, owner_id, venue_id, court_id, recovery_revision, during, expires_at, created_at)
  REFERENCES group_plan_recruitment_requests(id, plan_id, owner_id, venue_id, court_id, recovery_revision, approved_during, grant_expires_at, approved_at)
  ON DELETE CASCADE;
