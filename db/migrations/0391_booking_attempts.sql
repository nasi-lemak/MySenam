-- A booking attempt, so one sent again books nothing twice (docs/features/booking.md#a-booking-sent-twice,
-- docs/architecture/http-api.md; lib/booking-attempts.ts).
--
-- The booking form makes one random key for each selection it opens and sends it with POST /api/bookings as
-- `attemptKey`, the same key on every retry. The first request with a key claims it (a row with no bookings yet);
-- once it has booked, the row holds the ids of the bookings it made (a weekly series' or a group's every one) and what
-- the confirmation said besides the bookings themselves. A request that comes again with the key, from the same
-- caller, is answered with those bookings instead of making more; one that comes while the first is still at work
-- waits for it. A refused attempt gives its key back (the row is deleted), so trying again tries again.
--
-- `caller` is a digest (SHA-256) of who asked (an account, a member of staff, or a guest's phone number), never the
-- number itself; `answer` holds no name, phone number or email. Rows are deleted two days after they were made by the
-- daily retention run (lib/privacy.ts), long past any retry.
CREATE TABLE IF NOT EXISTS booking_attempts (
  key TEXT PRIMARY KEY CHECK (length(key) BETWEEN 16 AND 100),
  caller TEXT NOT NULL,
  -- JSON: the ids of the bookings made, in the order the first answer gave them; NULL while the first request is at work.
  booking_ids TEXT,
  -- JSON: the rest of the first answer (POST /api/bookings), without `booking` and `bookings`.
  answer TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  answered_at TIMESTAMPTZ,
  CHECK ((booking_ids IS NULL) = (answered_at IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_booking_attempts_created ON booking_attempts (created_at);
