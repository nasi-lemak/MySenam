-- Checked at commit, as every row pointing at a booking is (migration 0206; docs/architecture/booking-concurrency.md).
ALTER TABLE group_plans ADD COLUMN IF NOT EXISTS linked_booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE group_plans ADD COLUMN IF NOT EXISTS booking_linked_at TIMESTAMPTZ;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'group_plans'::regclass AND conname = 'group_plans_linked_booking_check') THEN
    ALTER TABLE group_plans ADD CONSTRAINT group_plans_linked_booking_check CHECK (
      (linked_booking_id IS NULL OR booking_linked_at IS NOT NULL)
      AND (booking_linked_at IS NULL OR (selected_option IS NOT NULL AND proposed_court_id IS NOT NULL))
    );
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS group_plans_linked_booking ON group_plans(linked_booking_id);
