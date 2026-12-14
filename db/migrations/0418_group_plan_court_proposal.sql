ALTER TABLE group_plans ADD COLUMN proposed_venue_id INTEGER;
ALTER TABLE group_plans ADD COLUMN proposed_court_id INTEGER;
ALTER TABLE group_plans ADD COLUMN proposed_start_min INTEGER;
ALTER TABLE group_plans ADD CONSTRAINT group_plans_court_proposal_check CHECK (
  (proposed_venue_id IS NULL AND proposed_court_id IS NULL AND proposed_start_min IS NULL)
  OR (proposed_venue_id IS NOT NULL AND proposed_court_id IS NOT NULL AND proposed_start_min IS NOT NULL
    AND proposed_venue_id > 0 AND proposed_court_id > 0 AND proposed_start_min BETWEEN 0 AND 1439
    AND selected_option IS NOT NULL AND closed_at IS NOT NULL)
);
