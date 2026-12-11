-- A booking attempt's claim, so a request that died after claiming its key holds it no longer than it must (B124;
-- docs/features/booking.md#a-booking-sent-twice; lib/booking-attempts.ts, lib/attempt-fence.ts).
--
-- `claim` is a random token of the request that holds the key now. Each booking that request makes is written in a
-- transaction that also counts it here (`made`), and only while the token is still its own, so the count and the
-- bookings commit together or not at all. A retry that finds the key still unanswered after the wait, with nothing
-- made (`made` 0), takes the key over with a token of its own; the first request, if it is still at work, can then
-- book nothing (its transaction finds the token changed and is undone). Where something was made, the key is never
-- taken over: a retry is answered busy, never books again.
--
-- Rows from before this migration have no claim (NULL) and count nothing made; they are deleted with the others two
-- days after they were made.
ALTER TABLE booking_attempts ADD COLUMN IF NOT EXISTS claim TEXT;
ALTER TABLE booking_attempts ADD COLUMN IF NOT EXISTS made INTEGER NOT NULL DEFAULT 0;
