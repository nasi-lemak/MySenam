-- Only newly opened paid games (or an existing free game becoming paid) use these terms.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS game_paid_allowed BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS game_paid_online_only BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS game_host_deposit_percent INTEGER NOT NULL DEFAULT 0 CHECK (game_host_deposit_percent BETWEEN 0 AND 99);
