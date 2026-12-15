ALTER TABLE group_plans ADD COLUMN IF NOT EXISTS selected_option INTEGER;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'group_plans'::regclass AND conname = 'group_plans_selected_option_check') THEN
    ALTER TABLE group_plans ADD CONSTRAINT group_plans_selected_option_check CHECK (selected_option IS NULL OR (selected_option BETWEEN 0 AND 2 AND closed_at IS NOT NULL));
  END IF;
END $$;
