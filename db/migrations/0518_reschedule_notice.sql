-- Minimum notice for a customer move, independent of the cancellation cutoff.
-- A NULL value inherits cancellation notice; this never shortens that notice.
-- The effective value is snapshotted with the booking's terms, not read live.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS reschedule_notice_hours INTEGER CHECK (reschedule_notice_hours BETWEEN 0 AND 168);
