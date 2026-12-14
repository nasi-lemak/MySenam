ALTER TABLE group_plans ADD COLUMN selected_option INTEGER;
ALTER TABLE group_plans ADD CONSTRAINT group_plans_selected_option_check
  CHECK (selected_option IS NULL OR (selected_option BETWEEN 0 AND 2 AND closed_at IS NOT NULL));
