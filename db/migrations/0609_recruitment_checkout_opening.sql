-- A short durable opening lease per converted booking. Provider requests are
-- deliberately outside the DB transaction. Expired/replaced tokens cannot
-- publish checkout URLs; their known bill references are still reconciled.
CREATE TABLE IF NOT EXISTS recruitment_checkout_openings (
  booking_id INTEGER PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  token TEXT NOT NULL,
  lease_until TIMESTAMPTZ NOT NULL
);
