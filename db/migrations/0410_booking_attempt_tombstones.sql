-- B154: minimal retirement markers, not replay records. A marker cannot retrieve a booking,
-- caller, answer, or payment. The retention job writes it atomically with deleting the attempt.
-- Versioned keys expire by their own time; older opaque keys need a longer transition window.
CREATE TABLE IF NOT EXISTS booking_attempt_tombstones (
  key_digest TEXT PRIMARY KEY CHECK (length(key_digest) = 64),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_booking_attempt_tombstones_expiry ON booking_attempt_tombstones (expires_at);
