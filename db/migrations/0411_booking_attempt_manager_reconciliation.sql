-- B150: an interrupted booking request can be reconciled by its own venue manager.
ALTER TABLE booking_attempts DROP CONSTRAINT IF EXISTS booking_attempts_resolved_how;
ALTER TABLE booking_attempts ADD CONSTRAINT booking_attempts_resolved_how
  CHECK ((resolved_how IN ('recovered', 'owner', 'manager') AND resolved_at IS NOT NULL)
    OR (resolved_how IS NULL AND resolved_at IS NULL));
