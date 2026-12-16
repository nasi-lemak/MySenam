-- Operational observations only. No customer identifiers are copied from bookings.
CREATE TABLE IF NOT EXISTS customer_reschedule_events (
  id BIGSERIAL PRIMARY KEY,
  booking_id BIGINT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  moved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  notice_minutes INTEGER NOT NULL CHECK (notice_minutes >= 0),
  date_changed BOOLEAN NOT NULL
);
CREATE INDEX IF NOT EXISTS customer_reschedule_events_moved_at_idx ON customer_reschedule_events (moved_at);
CREATE INDEX IF NOT EXISTS customer_reschedule_events_booking_idx ON customer_reschedule_events (booking_id, moved_at);
