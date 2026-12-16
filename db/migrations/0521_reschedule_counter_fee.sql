-- Optional fees are collected only by authorised staff at the counter.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS reschedule_fee_cents INTEGER NOT NULL DEFAULT 0 CHECK (reschedule_fee_cents BETWEEN 0 AND 100000);
ALTER TABLE venues ADD COLUMN IF NOT EXISTS reschedule_free_changes INTEGER NOT NULL DEFAULT 0 CHECK (reschedule_free_changes BETWEEN 0 AND 20);
-- An immutable record of a fee sold with a completed customer-requested move.
CREATE TABLE IF NOT EXISTS reschedule_fee_sales (
  id BIGSERIAL PRIMARY KEY,
  booking_id BIGINT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  change_number INTEGER NOT NULL CHECK (change_number > 0),
  sale_id BIGINT NOT NULL UNIQUE REFERENCES counter_sales(id),
  fee_cents INTEGER NOT NULL CHECK (fee_cents > 0),
  UNIQUE (booking_id, change_number)
);
