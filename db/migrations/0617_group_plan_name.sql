-- A group plan's own name, optional, given by its organiser when they make it (lib/group-plans.ts, B297): so two plans
-- for the same sport can be told apart on the plan's page and on My group plans. Plain text on one line, at most 60
-- characters, with no phone number or email address (it is seen by anybody with the plan's link); NULL for none, and
-- every plan made before this has none.
ALTER TABLE group_plans ADD COLUMN IF NOT EXISTS name TEXT CHECK (name IS NULL OR (length(name) BETWEEN 1 AND 60));
