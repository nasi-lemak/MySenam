-- Classes included in a membership (the team's decisions of 22 November 2026, the owner having left them to it;
-- docs/features/pricing.md#classes-included-in-a-membership; lib/class-allowances.ts).
--
-- membership_plans.classes_included: what a plan includes of the venue's classes. `none` (the default: every plan before,
-- a class place charged at the class's price), `unlimited`, or `monthly`: `classes_per_month` places (1 to 60) in each
-- calendar month of the session's date, per membership per person. `classes_activities`: the activities whose classes it
-- includes (a JSON list of activity keys, such as ["spin", "yoga"]); NULL for every class.
--
-- A membership sold on the plan carries the setting in its benefits snapshot (`memberships.benefits->'classesIncluded'`,
-- ADR 0071), so a later edit of the plan does not change a term already sold; a snapshot written before this has none,
-- which reads as `none`, as those terms were sold.
--
-- A place a membership includes is written as a `membership` row of `place_benefits` for the class's price, as a court
-- booking's member price is: the index below counts a membership's live ones.
ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS classes_included TEXT NOT NULL DEFAULT 'none';
ALTER TABLE membership_plans DROP CONSTRAINT IF EXISTS membership_plans_classes_included;
ALTER TABLE membership_plans ADD CONSTRAINT membership_plans_classes_included CHECK (classes_included IN ('none', 'unlimited', 'monthly'));
ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS classes_per_month INTEGER;
ALTER TABLE membership_plans DROP CONSTRAINT IF EXISTS membership_plans_classes_per_month;
ALTER TABLE membership_plans ADD CONSTRAINT membership_plans_classes_per_month
  CHECK ((classes_included = 'monthly') = (classes_per_month IS NOT NULL) AND (classes_per_month IS NULL OR classes_per_month BETWEEN 1 AND 60));
ALTER TABLE membership_plans ADD COLUMN IF NOT EXISTS classes_activities JSONB;

CREATE INDEX IF NOT EXISTS idx_place_benefits_membership_live ON place_benefits (membership_id) WHERE kind = 'membership' AND reversed_at IS NULL;
