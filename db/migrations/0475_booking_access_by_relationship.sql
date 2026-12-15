-- Who may open a booking made without an account, beyond its signed link (ADR 0109;
-- docs/features/booking.md#who-may-do-what-with-a-booking; lib/store.ts `ACCOUNT_BOOKING`).
--
-- 1. The relationship a place for a child was booked through. When the venue
--    books a child (its counter, its own system), the child must have a live
--    guardian on the booking's number (lib/participant-bookings.ts
--    `selectionAtVenue`): this keeps which relationship that was, where exactly
--    one is (lib/participants.ts `placeParticipants`). While it stays live, the
--    booking is on that guardian's account, as if the guardian had booked it
--    online. The child's other guardians are not given it: they see the session
--    under *Your family's sessions*, as before.
ALTER TABLE booking_participants ADD COLUMN IF NOT EXISTS via_guardian_id INTEGER REFERENCES participant_guardians(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_booking_participants_via_guardian ON booking_participants (via_guardian_id) WHERE via_guardian_id IS NOT NULL;

-- 2. A guest booking a signed-in account asked for by its code, with the
--    phone number the account has checked being the booking's
--    (lib/booking-recovery.ts `claimByCheckedPhone`): who and when. Never
--    set by matching numbers alone, and never for a booking naming a child.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS claimed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_bookings_claimed_by ON bookings (claimed_by_user_id) WHERE claimed_by_user_id IS NOT NULL;

-- Nothing is filled in for what was booked before: no booking is put on an
-- account because a number on it matches one, and a place booked before this
-- keeps no relationship (its guardians see it as a family's session, and the
-- venue gives its link again at the counter).
