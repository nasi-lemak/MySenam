-- Nonbinding proposal only. Never use either field to deny a refund.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS game_withdrawal_cutoff_minutes INTEGER CHECK (game_withdrawal_cutoff_minutes BETWEEN 15 AND 10080);
ALTER TABLE open_games ADD COLUMN IF NOT EXISTS proposed_withdrawal_cutoff_minutes INTEGER CHECK (proposed_withdrawal_cutoff_minutes BETWEEN 15 AND 10080);
