-- Admission-only emergency switch. Hard rollout gates remain false in code.
-- A shared row lock fences admissions across processes; the operator's
-- exclusive update waits for earlier admissions and blocks subsequent ones.
CREATE TABLE IF NOT EXISTS recruitment_operations (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  paused BOOLEAN NOT NULL DEFAULT FALSE
);
INSERT INTO recruitment_operations(singleton, paused) VALUES (TRUE, FALSE) ON CONFLICT DO NOTHING;

ALTER TABLE group_plan_recruitment_requests DROP CONSTRAINT IF EXISTS recruitment_request_close_state;
ALTER TABLE group_plan_recruitment_requests DROP CONSTRAINT IF EXISTS recruitment_request_close_state;
ALTER TABLE group_plan_recruitment_requests ADD CONSTRAINT recruitment_request_close_state CHECK (
  (request_closed_at IS NULL) = (request_close_reason IS NULL)
  AND (request_closed_at IS NULL OR (approved_at IS NULL AND request_closed_at >= requested_at
    AND request_close_reason IN ('host_withdrew','manager_declined','proposal_changed','venue_unavailable','court_changed','workflow_paused'))));

CREATE OR REPLACE FUNCTION guard_recruitment_admission() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE blocked BOOLEAN;
BEGIN
  -- Only new requests or a new grant. Terminal changes, expiry,
  -- conversion, notice markers and existing payment writes must drain.
  IF TG_OP = 'UPDATE' THEN
    IF OLD.approved_at IS NOT NULL OR NEW.approved_at IS NULL THEN RETURN NEW; END IF;
  END IF;
  SELECT paused INTO blocked FROM recruitment_operations WHERE singleton FOR SHARE;
  IF blocked IS DISTINCT FROM FALSE THEN
    RAISE EXCEPTION 'Recruitment admission is paused' USING ERRCODE = '23514', CONSTRAINT = 'recruitment_admission_paused';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS recruitment_admission_guard ON group_plan_recruitment_requests;
CREATE TRIGGER recruitment_admission_guard BEFORE INSERT OR UPDATE OF approved_at ON group_plan_recruitment_requests
  FOR EACH ROW EXECUTE FUNCTION guard_recruitment_admission();

-- Operator executes this as one short database transaction. Pending requests
-- have never consumed capacity. Do not cancel live grants or modify bookings.
CREATE OR REPLACE FUNCTION pause_recruitment_admissions() RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE closed_count INTEGER;
BEGIN
  UPDATE recruitment_operations SET paused = TRUE WHERE singleton;
  UPDATE group_plan_recruitment_requests
    SET request_closed_at = clock_timestamp(), request_close_reason = 'workflow_paused'
    WHERE approved_at IS NULL AND request_closed_at IS NULL AND request_expires_at > clock_timestamp();
  GET DIAGNOSTICS closed_count = ROW_COUNT;
  RETURN closed_count;
END $$;

CREATE OR REPLACE FUNCTION resume_recruitment_admissions() RETURNS VOID LANGUAGE sql AS $$
  UPDATE recruitment_operations SET paused = FALSE WHERE singleton;
$$;
CREATE INDEX IF NOT EXISTS idx_recruitment_venue_history ON group_plan_recruitment_requests(venue_id, id);
