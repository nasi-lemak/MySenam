-- A manager's reconciliation of a converted dispute held for review: the
-- outcome and amount they checked in the venue's own gateway dashboard, with
-- who, when and why. One clearance per dispute; `recruitment_cleared_token`
-- is the review state it cleared, so a repeat of the same request is
-- recognised and a stale or second one refused. Additive: every provider
-- report written to a converted dispute bumps `recruitment_review_version`,
-- part of the token a manager's screen sends back.
ALTER TABLE payment_disputes ADD COLUMN IF NOT EXISTS recruitment_review_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE payment_disputes ADD COLUMN IF NOT EXISTS recruitment_cleared_at TEXT;
ALTER TABLE payment_disputes ADD COLUMN IF NOT EXISTS recruitment_cleared_by INTEGER REFERENCES admins(id) ON DELETE SET NULL;
ALTER TABLE payment_disputes ADD COLUMN IF NOT EXISTS recruitment_cleared_by_name TEXT;
ALTER TABLE payment_disputes ADD COLUMN IF NOT EXISTS recruitment_cleared_outcome TEXT
  CHECK (recruitment_cleared_outcome IS NULL OR recruitment_cleared_outcome IN ('won', 'lost'));
ALTER TABLE payment_disputes ADD COLUMN IF NOT EXISTS recruitment_cleared_amount NUMERIC(12,2)
  CHECK (recruitment_cleared_amount IS NULL OR recruitment_cleared_amount >= 0);
ALTER TABLE payment_disputes ADD COLUMN IF NOT EXISTS recruitment_cleared_note TEXT;
ALTER TABLE payment_disputes ADD COLUMN IF NOT EXISTS recruitment_cleared_reason TEXT;
ALTER TABLE payment_disputes ADD COLUMN IF NOT EXISTS recruitment_cleared_token TEXT;
