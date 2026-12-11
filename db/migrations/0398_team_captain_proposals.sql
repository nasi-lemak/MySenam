-- Captaincy is accepted, never handed over (the owner's decision of 11 December 2026: "Require the proposed new captain to
-- accept the responsibility rather than automatically appointing them"; ADR 0102; docs/features/tournaments.md#teams).
--
-- A team has at most one open proposal: the member asked to become its captain (`proposed_captain_member_id`, a member with
-- an account of their own who has said they are an adult, never a child), who asked (`proposed_captain_by`: the captain, or
-- NULL when the app asked because the team was left without a captain), and when. The captain stays captain until the
-- member accepts; the proposer may withdraw it and the member may decline. It lapses when the member leaves, is taken off,
-- is erased or is no longer a declared adult (checked when it is read and answered). Nothing else changes: a team with no
-- captain is one whose `captain_user_id` is NULL.
ALTER TABLE teams ADD COLUMN IF NOT EXISTS proposed_captain_member_id INTEGER REFERENCES team_members(id) ON DELETE SET NULL;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS proposed_captain_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE teams ADD COLUMN IF NOT EXISTS proposed_captain_at TEXT;
