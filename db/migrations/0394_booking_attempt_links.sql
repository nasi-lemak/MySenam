-- A booking attempt's bookings, each linked to it in the transaction that makes the booking, so a retry reads what a
-- request really made rather than a count followed by a later write of the ids (B124; ADR 0103;
-- docs/features/booking.md#a-booking-sent-twice; lib/booking-attempts.ts, lib/attempt-fence.ts).
--
-- `booking_attempt_bookings`: one row per booking made under a key, written with the booking, under the key's fence
-- (the request's claim still its own), so the booking and its link commit together or not at all. A booking undone or
-- deleted takes its link with it; an attempt deleted takes its links.
--
-- On `booking_attempts`:
-- * `fingerprint`: a digest (SHA-256) of the request's material choices (where, when, how many weeks, who, how it is
--   paid, extras, discounts), so the same key sent with other choices is refused rather than answered with the first's;
-- * `plan`: JSON, the date of each booking the request means to make (each week, or the date once per court), written
--   before anything is booked, so a retry can tell all of it from part of it;
-- * `keep_until`: the day after the last of them: an attempt stopped part-way is kept until then (lib/privacy.ts);
-- * `touched_at`: when the request last showed it was at work (its claim, its plan, each booking);
-- * `settled_at`: every step after booking was done (coach, extras, discounts, the account, payment, the hold);
-- * `flagged_at`: found stopped part-way (bookings made, never finished) and told to the platform owners.
--
-- Rows from before this have no plan and no links: one of them that booked and was never answered cannot say what it
-- made, is treated as unresolved, and is kept 400 days (past any weekly booking it can have made).
ALTER TABLE booking_attempts ADD COLUMN IF NOT EXISTS fingerprint TEXT;
ALTER TABLE booking_attempts ADD COLUMN IF NOT EXISTS plan TEXT;
ALTER TABLE booking_attempts ADD COLUMN IF NOT EXISTS keep_until DATE;
ALTER TABLE booking_attempts ADD COLUMN IF NOT EXISTS touched_at TIMESTAMPTZ;
ALTER TABLE booking_attempts ADD COLUMN IF NOT EXISTS settled_at TIMESTAMPTZ;
ALTER TABLE booking_attempts ADD COLUMN IF NOT EXISTS flagged_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS booking_attempt_bookings (
  attempt_key TEXT NOT NULL REFERENCES booking_attempts(key) ON DELETE CASCADE,
  -- Checked at commit, as every row pointing at a booking is (migrations 0206, 0285).
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  -- The date it was made for, as planned: what a retry compares with the plan, whatever the booking was moved to since.
  made_for DATE NOT NULL,
  -- The token of the request that made it (always the attempt's claim then).
  claim TEXT NOT NULL,
  made_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (attempt_key, booking_id)
);
-- A booking is made under one attempt at most.
CREATE UNIQUE INDEX IF NOT EXISTS idx_booking_attempt_bookings_booking ON booking_attempt_bookings (booking_id);
-- The scheduler's look for attempts stopped part-way.
CREATE INDEX IF NOT EXISTS idx_booking_attempts_open ON booking_attempts (created_at)
  WHERE booking_ids IS NULL AND settled_at IS NULL AND flagged_at IS NULL;

UPDATE booking_attempts SET keep_until = (created_at + interval '400 days')::date
 WHERE booking_ids IS NULL AND made > 0 AND keep_until IS NULL;
