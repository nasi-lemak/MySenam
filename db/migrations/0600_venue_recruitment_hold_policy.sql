-- These are non-binding preferences only. No claim, booking or hold is made by saving them.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS recruitment_hold_minutes INTEGER
  CHECK (recruitment_hold_minutes BETWEEN 15 AND 120);
ALTER TABLE venues ADD COLUMN IF NOT EXISTS recruitment_hold_max_active INTEGER NOT NULL DEFAULT 1
  CHECK (recruitment_hold_max_active BETWEEN 1 AND 3);
ALTER TABLE venues ADD COLUMN IF NOT EXISTS recruitment_hold_resale_minutes INTEGER NOT NULL DEFAULT 120
  CHECK (recruitment_hold_resale_minutes BETWEEN 120 AND 1440);
