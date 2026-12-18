-- Staged lifecycle: a grant's terminal state and all its claims change in
-- one transaction. A private request can also be withdrawn/declined before
-- approval without ever having held capacity.
ALTER TABLE group_plan_recruitment_requests ADD COLUMN IF NOT EXISTS request_closed_at TIMESTAMPTZ;
ALTER TABLE group_plan_recruitment_requests ADD COLUMN IF NOT EXISTS request_close_reason TEXT;
ALTER TABLE group_plan_recruitment_requests ADD COLUMN IF NOT EXISTS release_reason TEXT;
UPDATE group_plan_recruitment_requests SET release_reason = 'released' WHERE released_at IS NOT NULL;
ALTER TABLE group_plan_recruitment_requests DROP CONSTRAINT IF EXISTS recruitment_request_close_state;
ALTER TABLE group_plan_recruitment_requests ADD CONSTRAINT recruitment_request_close_state CHECK (
  (request_closed_at IS NULL) = (request_close_reason IS NULL)
  AND (request_closed_at IS NULL OR (approved_at IS NULL AND request_closed_at >= requested_at
    AND request_close_reason IN ('host_withdrew','manager_declined','proposal_changed','venue_unavailable','court_changed'))));
ALTER TABLE group_plan_recruitment_requests DROP CONSTRAINT IF EXISTS recruitment_release_state;
ALTER TABLE group_plan_recruitment_requests ADD CONSTRAINT recruitment_release_state CHECK (
  (released_at IS NULL) = (release_reason IS NULL)
  AND (release_reason IS NULL OR release_reason IN
    ('released','expired','host_withdrew','venue_withdrew','proposal_changed','venue_unavailable','outage','court_changed')));
CREATE INDEX IF NOT EXISTS idx_recruitment_grant_expiry ON group_plan_recruitment_requests(grant_expires_at)
  WHERE approved_at IS NOT NULL AND released_at IS NULL;

-- Non-personal, deduplicated, durable work. No host, request, booking or plan
-- identity survives here. Include other courts sharing the released floor.
CREATE TABLE IF NOT EXISTS recruitment_freed_court_days (
  court_id INTEGER NOT NULL REFERENCES courts(id) ON DELETE CASCADE,
  slot_date TEXT NOT NULL,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (court_id, slot_date)
);
CREATE INDEX IF NOT EXISTS idx_recruitment_freed_due ON recruitment_freed_court_days(next_attempt_at);

CREATE OR REPLACE FUNCTION queue_recruitment_freed_day(p_court INTEGER, p_date TEXT) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO recruitment_freed_court_days(court_id, slot_date)
    SELECT DISTINCT c.id, p_date FROM courts c
    WHERE c.id = p_court OR c.id IN (
      SELECT linked.court_id FROM court_spaces origin JOIN court_spaces linked ON linked.space_id = origin.space_id
       WHERE origin.court_id = p_court
    )
    ON CONFLICT (court_id, slot_date) DO UPDATE SET
      queued_at = clock_timestamp(), next_attempt_at = clock_timestamp();
END $$;

CREATE OR REPLACE FUNCTION guard_recruitment_terminal_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.released_at IS NOT NULL AND ROW(NEW.released_at, NEW.release_reason) IS DISTINCT FROM ROW(OLD.released_at, OLD.release_reason) THEN
    RAISE EXCEPTION 'A released recruitment grant cannot be reopened' USING ERRCODE = '23514';
  END IF;
  IF OLD.request_closed_at IS NOT NULL AND ROW(NEW.request_closed_at, NEW.request_close_reason) IS DISTINCT FROM ROW(OLD.request_closed_at, OLD.request_close_reason) THEN
    RAISE EXCEPTION 'A closed recruitment request cannot be reopened' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS recruitment_terminal_state ON group_plan_recruitment_requests;
CREATE TRIGGER recruitment_terminal_state BEFORE UPDATE ON group_plan_recruitment_requests
  FOR EACH ROW EXECUTE FUNCTION guard_recruitment_terminal_state();

CREATE OR REPLACE FUNCTION recruitment_end_grant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.released_at IS NULL AND NEW.released_at IS NOT NULL THEN
    UPDATE claims SET active = false WHERE active AND recruitment_hold_id IN (
      SELECT id FROM group_plan_recruitment_holds WHERE approval_request_id = NEW.id);
    UPDATE claims_archive SET active = false WHERE active AND recruitment_hold_id IN (
      SELECT id FROM group_plan_recruitment_holds WHERE approval_request_id = NEW.id);
    PERFORM queue_recruitment_freed_day(NEW.court_id, NEW.slot_date);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS recruitment_end_grant ON group_plan_recruitment_requests;
CREATE TRIGGER recruitment_end_grant AFTER UPDATE OF released_at ON group_plan_recruitment_requests
  FOR EACH ROW EXECUTE FUNCTION recruitment_end_grant();

-- Plan/account erasure already cascades to the hold and claims. Persist the
-- anonymous court/day work before the request disappears.
CREATE OR REPLACE FUNCTION recruitment_deleted_grant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.approved_at IS NOT NULL AND OLD.released_at IS NULL THEN
    PERFORM queue_recruitment_freed_day(OLD.court_id, OLD.slot_date);
  END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS recruitment_deleted_grant ON group_plan_recruitment_requests;
CREATE TRIGGER recruitment_deleted_grant BEFORE DELETE ON group_plan_recruitment_requests
  FOR EACH ROW EXECUTE FUNCTION recruitment_deleted_grant();

-- Even a lower-level writer cannot put released recruitment capacity back.
CREATE OR REPLACE FUNCTION recruitment_active_grant_required() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.kind = 'recruitment' AND NEW.active AND NOT EXISTS (
    SELECT 1 FROM group_plan_recruitment_holds h
    JOIN group_plan_recruitment_requests r ON r.id = h.approval_request_id
    WHERE h.id = NEW.recruitment_hold_id AND r.approved_at IS NOT NULL AND r.released_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Recruitment grant no longer active' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS recruitment_active_grant ON claims;
CREATE TRIGGER recruitment_active_grant BEFORE INSERT OR UPDATE ON claims
  FOR EACH ROW EXECUTE FUNCTION recruitment_active_grant_required();

-- The already-existing proposal generation trigger runs before this one.
-- Invalidate pending requests and release grants on the same plan change,
-- including A -> B -> A, booking linkage, or shortened plan expiry.
CREATE OR REPLACE FUNCTION recruitment_plan_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.recruitment_proposal_generation <> OLD.recruitment_proposal_generation OR NEW.expires_at < OLD.expires_at THEN
    UPDATE group_plan_recruitment_requests SET request_closed_at = clock_timestamp(), request_close_reason = 'proposal_changed'
      WHERE plan_id = NEW.id AND approved_at IS NULL AND request_closed_at IS NULL;
    UPDATE group_plan_recruitment_requests SET released_at = clock_timestamp(), release_reason = 'proposal_changed'
      WHERE plan_id = NEW.id AND approved_at IS NOT NULL AND released_at IS NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS recruitment_plan_changed ON group_plans;
CREATE TRIGGER recruitment_plan_changed AFTER UPDATE ON group_plans
  FOR EACH ROW EXECUTE FUNCTION recruitment_plan_changed();

CREATE OR REPLACE FUNCTION recruitment_venue_unavailable(p_venue INTEGER, p_date TEXT) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  UPDATE group_plan_recruitment_requests SET request_closed_at = clock_timestamp(), request_close_reason = 'venue_unavailable'
    WHERE venue_id = p_venue AND (p_date IS NULL OR slot_date = p_date) AND approved_at IS NULL AND request_closed_at IS NULL;
  UPDATE group_plan_recruitment_requests SET released_at = clock_timestamp(), release_reason = 'venue_unavailable'
    WHERE venue_id = p_venue AND (p_date IS NULL OR slot_date = p_date) AND approved_at IS NOT NULL AND released_at IS NULL;
END $$;

CREATE OR REPLACE FUNCTION recruitment_venue_day_closed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM recruitment_venue_unavailable(NEW.venue_id, NEW.date::text);
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS recruitment_venue_day_closed ON venue_closures;
CREATE TRIGGER recruitment_venue_day_closed AFTER INSERT OR UPDATE ON venue_closures
  FOR EACH ROW EXECUTE FUNCTION recruitment_venue_day_closed();

CREATE OR REPLACE FUNCTION recruitment_venue_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.published_at IS NULL OR NEW.suspended_at IS NOT NULL OR NEW.closed_at IS NOT NULL OR NEW.closed_marked_at IS NOT NULL
    OR NEW.access <> 'public' OR NEW.pay_to_hold <> 1 OR NEW.recruitment_hold_minutes IS NULL THEN
    PERFORM recruitment_venue_unavailable(NEW.id, NULL);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS recruitment_venue_changed ON venues;
CREATE TRIGGER recruitment_venue_changed AFTER UPDATE OF published_at, suspended_at, closed_at, closed_marked_at,
  access, pay_to_hold, recruitment_hold_minutes ON venues FOR EACH ROW EXECUTE FUNCTION recruitment_venue_changed();

CREATE OR REPLACE FUNCTION recruitment_payment_account_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM recruitment_venue_unavailable(OLD.venue_id, NULL);
    RETURN OLD;
  END IF;
  IF NEW.enabled <> 1 THEN
    PERFORM recruitment_venue_unavailable(NEW.venue_id, NULL);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS recruitment_payment_account_disabled ON venue_payment_accounts;
CREATE TRIGGER recruitment_payment_account_disabled AFTER UPDATE OF enabled ON venue_payment_accounts
  FOR EACH ROW EXECUTE FUNCTION recruitment_payment_account_changed();
DROP TRIGGER IF EXISTS recruitment_payment_account_deleted ON venue_payment_accounts;
CREATE TRIGGER recruitment_payment_account_deleted AFTER DELETE ON venue_payment_accounts
  FOR EACH ROW EXECUTE FUNCTION recruitment_payment_account_changed();

