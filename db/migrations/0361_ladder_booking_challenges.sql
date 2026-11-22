-- A ladder challenge's booking that attaches itself (docs/features/tournaments.md#court-time-and-booking-for-a-challenge).
--
-- *Book a court* on an accepted challenge carries the challenge's id to the venue's booking form. A booking made from it
-- by one of the two players keeps the challenge here until the booking is confirmed (at once when it is free or paid
-- later, once paid where the venue holds a booking for payment), and then it is attached exactly as a code is
-- (lib/ladders.ts `attachBooking`, with all its checks). Nothing here holds court time or changes the booking: a
-- refusal leaves an ordinary booking, and `outcome` says what happened ('attached', 'cancelled', or the refusal's code).
CREATE TABLE IF NOT EXISTS ladder_booking_challenges (
  booking_id INTEGER PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  challenge_id INTEGER NOT NULL REFERENCES ladder_challenges(id) ON DELETE CASCADE,
  -- The account that booked it, a player in the challenge (or the guardian or captain who acts for one) when it was made.
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT datetime('now'),
  settled_at TEXT,
  outcome TEXT
);
CREATE INDEX IF NOT EXISTS idx_ladder_booking_challenges_open ON ladder_booking_challenges (booking_id) WHERE settled_at IS NULL;
