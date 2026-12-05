-- A partnership's lifecycle and what was played under it, kept apart (ADR 0098,
-- docs/features/tournaments.md#a-former-partners-history).
--
-- An accepted partner on a tournament entry, a box-league place or a ladder place (entry_partners, migrations 0355 and
-- 0363) acts for the pair only while the partnership is live. What the pair played while it was live is the former
-- partner's history too, so each row now notes the place's matches already decided when it was accepted
-- (`played_before`) and those decided by the time it ended (`played_through`): JSON arrays of the ids of
-- tournament_matches, league_matches or ladder_challenges, by which of the three places the row is for. The partner's
-- share of the play is the place's decided matches not in the first and, once ended, in the second; a result corrected
-- later is read as it stands, its match being the same. Nothing about the match or the entry is written here.
--
-- Rows from before have neither: a live one counts from the start, as before; an ended one shows no history, as before,
-- since what it covered was not noted.
--
-- A block between the two sides now ends a live partnership quietly (`blocked`).
ALTER TABLE entry_partners ADD COLUMN IF NOT EXISTS played_before TEXT;
ALTER TABLE entry_partners ADD COLUMN IF NOT EXISTS played_through TEXT;
ALTER TABLE entry_partners DROP CONSTRAINT IF EXISTS entry_partners_ended_reason_check;
ALTER TABLE entry_partners ADD CONSTRAINT entry_partners_ended_reason_check
  CHECK (ended_reason IN ('partner_left', 'removed', 'withdrawn', 'blocked'));
CREATE INDEX IF NOT EXISTS idx_entry_partners_user ON entry_partners(user_id) WHERE user_id IS NOT NULL;
