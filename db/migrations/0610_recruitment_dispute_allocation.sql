-- A page's booking link is not proof that its funds were applied. Preserve
-- the actual allocation on the payment, independently of later refunds or
-- deletion of a booking. Existing synthetic paid records remain unknown.
ALTER TABLE online_payments ADD COLUMN IF NOT EXISTS recruitment_applied_amount NUMERIC(12,2)
  CHECK (recruitment_applied_amount IS NULL OR (recruitment_checkout = 1 AND recruitment_applied_amount >= 0 AND recruitment_applied_amount <= amount));
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS recruitment_full_payment_id INTEGER REFERENCES online_payments(id) ON DELETE SET NULL;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS recruitment_deposit_payment_id INTEGER REFERENCES online_payments(id) ON DELETE SET NULL;
-- An amount-verified dispute may absorb a refund liability or reverse an
-- exact clean allocation. Complex/conflicting evidence is retained for
-- review; do not reopen an outcome or infer a local-currency amount.
ALTER TABLE payment_disputes ADD COLUMN IF NOT EXISTS recruitment_amount_verified BOOLEAN;
ALTER TABLE payment_disputes ADD COLUMN IF NOT EXISTS recruitment_reported_currency TEXT;
ALTER TABLE payment_disputes ADD COLUMN IF NOT EXISTS recruitment_reported_minor BIGINT;
ALTER TABLE payment_disputes ADD COLUMN IF NOT EXISTS recruitment_reconciled_amount NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (recruitment_reconciled_amount >= 0);
ALTER TABLE payment_disputes ADD COLUMN IF NOT EXISTS recruitment_review_reason TEXT;
-- Legacy converted dispute records cannot prove what earlier code did.
UPDATE payment_disputes d SET recruitment_amount_verified = FALSE,
  recruitment_review_reason = 'legacy_dispute_unknown'
WHERE d.outcome = 'lost' AND EXISTS (
  SELECT 1 FROM online_payments p WHERE p.id = d.payment_id AND p.recruitment_checkout = 1
);
