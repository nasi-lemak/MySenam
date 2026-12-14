ALTER TABLE group_plans ADD COLUMN linked_booking_id INTEGER REFERENCES bookings(id) ON DELETE SET NULL;
ALTER TABLE group_plans ADD COLUMN booking_linked_at TIMESTAMPTZ;
ALTER TABLE group_plans ADD CONSTRAINT group_plans_linked_booking_check CHECK (
  (linked_booking_id IS NULL OR booking_linked_at IS NOT NULL)
  AND (booking_linked_at IS NULL OR (selected_option IS NOT NULL AND proposed_court_id IS NOT NULL))
);
CREATE INDEX group_plans_linked_booking ON group_plans(linked_booking_id);
