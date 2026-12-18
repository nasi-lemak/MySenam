-- The provisional grant is consumed by exactly one ordinary payment-held
-- booking. The booking's own deadline survives plan erasure; the plan's
-- private retry pointer is erased with its request or nulled on booking erasure.
ALTER TABLE group_plan_recruitment_requests DROP CONSTRAINT IF EXISTS recruitment_release_state;
ALTER TABLE group_plan_recruitment_requests DROP CONSTRAINT IF EXISTS recruitment_release_state;
ALTER TABLE group_plan_recruitment_requests ADD CONSTRAINT recruitment_release_state CHECK (
  (released_at IS NULL) = (release_reason IS NULL)
  AND (release_reason IS NULL OR release_reason IN
    ('released','expired','host_withdrew','venue_withdrew','proposal_changed','venue_unavailable','outage','court_changed','converted')));
ALTER TABLE group_plan_recruitment_requests ADD COLUMN IF NOT EXISTS converted_booking_id INTEGER UNIQUE REFERENCES bookings(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE group_plan_recruitment_requests DROP CONSTRAINT IF EXISTS recruitment_conversion_terminal;
ALTER TABLE group_plan_recruitment_requests ADD CONSTRAINT recruitment_conversion_terminal CHECK (
  converted_booking_id IS NULL OR (released_at IS NOT NULL AND release_reason IS NOT DISTINCT FROM 'converted'));
ALTER TABLE group_plan_recruitment_requests DROP CONSTRAINT IF EXISTS recruitment_conversion_before_expiry;
ALTER TABLE group_plan_recruitment_requests ADD CONSTRAINT recruitment_conversion_before_expiry CHECK (
  release_reason IS DISTINCT FROM 'converted' OR released_at < grant_expires_at);

-- UTC seconds in the same form as hold_until. A normal payment-page
-- extension cannot eat the venue's approved minimum resale window.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS recruitment_resale_deadline TEXT;
ALTER TABLE bookings DROP CONSTRAINT IF EXISTS recruitment_booking_resale_deadline;
ALTER TABLE bookings ADD CONSTRAINT recruitment_booking_resale_deadline CHECK (
  recruitment_resale_deadline IS NULL OR hold_until IS NULL OR hold_until <= recruitment_resale_deadline);

-- The conversion is not a free court/day: within the same transaction the
-- ordinary booking takes all of its spaces. Other releases still queue work.
CREATE OR REPLACE FUNCTION recruitment_end_grant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.released_at IS NULL AND NEW.released_at IS NOT NULL THEN
    UPDATE claims SET active = false WHERE active AND recruitment_hold_id IN (
      SELECT id FROM group_plan_recruitment_holds WHERE approval_request_id = NEW.id);
    UPDATE claims_archive SET active = false WHERE active AND recruitment_hold_id IN (
      SELECT id FROM group_plan_recruitment_holds WHERE approval_request_id = NEW.id);
    IF NEW.release_reason <> 'converted' THEN
      PERFORM queue_recruitment_freed_day(NEW.court_id, NEW.slot_date);
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- Check the link at the point of conversion. Later ordinary cancellation,
-- rescheduling and deletion of that booking continue to work normally.
CREATE OR REPLACE FUNCTION guard_recruitment_conversion_link() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.converted_booking_id IS NOT NULL AND NEW.converted_booking_id IS NOT NULL
     AND OLD.converted_booking_id <> NEW.converted_booking_id THEN
    RAISE EXCEPTION 'Recruitment conversion cannot be replaced' USING ERRCODE = '23514';
  END IF;
  IF NEW.converted_booking_id IS NOT NULL AND NEW.converted_booking_id IS DISTINCT FROM OLD.converted_booking_id
    AND NOT EXISTS (
      SELECT 1 FROM bookings b JOIN courts c ON c.id = b.court_id
      JOIN group_plans p ON p.id = NEW.plan_id
       WHERE b.id = NEW.converted_booking_id AND b.user_id = NEW.owner_id
         AND b.court_id = NEW.court_id AND c.venue_id = NEW.venue_id
         AND b.date::text = NEW.slot_date AND b.start_min = NEW.start_min AND b.end_min = NEW.end_min
         AND b.sport = (p.choices::jsonb ->> 'sport') AND b.status = 'confirmed'
         AND b.starts_at::timestamptz = lower(NEW.approved_during) AND b.ends_at::timestamptz = upper(NEW.approved_during)
         AND b.payment_status = 'unpaid' AND b.total_price > 0 AND b.deposit_paid = 0 AND b.shares_paid = 0
         AND b.class_id IS NULL AND b.account_id IS NULL AND b.series_code IS NULL AND b.group_code IS NULL
         AND b.hold_until IS NOT NULL AND b.recruitment_resale_deadline IS NOT NULL
         AND b.hold_until > datetime('now') AND b.hold_until <= b.recruitment_resale_deadline
         AND b.recruitment_resale_deadline <= to_char(
           (lower(NEW.approved_during) - NEW.resale_minutes * INTERVAL '1 minute') AT TIME ZONE 'UTC',
           'YYYY-MM-DD HH24:MI:SS')
    ) THEN
    RAISE EXCEPTION 'Recruitment conversion must be its exact ordinary payment-held booking' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS recruitment_conversion_link ON group_plan_recruitment_requests;
CREATE TRIGGER recruitment_conversion_link BEFORE UPDATE OF converted_booking_id ON group_plan_recruitment_requests
  FOR EACH ROW EXECUTE FUNCTION guard_recruitment_conversion_link();

-- A direct writer cannot commit the terminal transition alone and pretend
-- that capacity was converted. Check the final row at commit, not before
-- the booking/hold/pointer have been written in the same transaction.
CREATE OR REPLACE FUNCTION recruitment_conversion_completed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM group_plan_recruitment_requests WHERE id = NEW.id AND converted_booking_id IS NULL) THEN
    RAISE EXCEPTION 'Recruitment conversion completed without its booking' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS recruitment_conversion_complete ON group_plan_recruitment_requests;
CREATE CONSTRAINT TRIGGER recruitment_conversion_complete AFTER UPDATE ON group_plan_recruitment_requests
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.released_at IS NULL AND NEW.release_reason = 'converted')
  EXECUTE FUNCTION recruitment_conversion_completed();
