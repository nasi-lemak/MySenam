ALTER TABLE group_plans ADD COLUMN IF NOT EXISTS recovery_revision INTEGER NOT NULL DEFAULT 0 CHECK (recovery_revision >= 0);
