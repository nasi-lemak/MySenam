-- Null preserves ordinary payment terms. Only future game creation may snapshot this preference.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS game_share_payment_minutes INTEGER CHECK (game_share_payment_minutes BETWEEN 5 AND 1440);
