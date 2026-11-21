-- A customer's own "can't come" for a class place (docs/features/programmes.md#cant-come-to-a-class), and a guardian's
-- copy of the day-before reminder for a child's sessions somebody else booked (docs/features/booking.md#a-familys-sessions).
--
-- attendance_marks.marked_by_kind 'customer': an absence notice given online by the booking's customer or a live guardian
-- of the child on the place, before the session starts. It is the register's mark `excused`, recorded as the customer's
-- word (never verified); staff and the instructor may change it as any other mark, the change kept. marked_by_user_id: the
-- account that gave it (NULL for a guest by code and number, or once that account is erased).
ALTER TABLE attendance_marks DROP CONSTRAINT IF EXISTS attendance_marks_marked_by_kind_check;
ALTER TABLE attendance_marks ADD CONSTRAINT attendance_marks_marked_by_kind_check
  CHECK (marked_by_kind IN ('staff', 'coach', 'customer'));
ALTER TABLE attendance_marks ADD COLUMN IF NOT EXISTS marked_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_attendance_marks_marked_by_user ON attendance_marks (marked_by_user_id) WHERE marked_by_user_id IS NOT NULL;

-- participant_guardians.reminder_copy: this guardian asked for a copy of the day-before reminder of the child's bookings
-- that somebody else made (off by default; only a live relationship's counts, and only to the account's proved address).
ALTER TABLE participant_guardians ADD COLUMN IF NOT EXISTS reminder_copy BOOLEAN NOT NULL DEFAULT FALSE;
