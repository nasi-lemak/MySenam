-- Who asked for a customer's e-invoice while signed in (ADR 0085's friction round): "Use my last details"
-- offers an account only the details it gave itself, never what somebody else typed from its receipt's link.
-- Nothing when the account goes: the e-invoice is the venue's tax record and stays.
ALTER TABLE e_invoices ADD COLUMN IF NOT EXISTS requested_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_e_invoices_requested_by ON e_invoices (requested_by) WHERE requested_by IS NOT NULL;
