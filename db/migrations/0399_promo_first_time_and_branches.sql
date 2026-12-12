-- Promo codes for a first booking, and codes for several branches of one business (docs/features/pricing.md#promo-codes;
-- lib/store.ts `quotePromo`, `applyPromo`).
--
-- promo_codes.first_time: only for a customer's first booking in the code's scope (its venue, or every branch of the
-- business for a code that covers other branches), judged by the signed-in account and its number, never a typed number
-- alone. false for every code before.
-- promo_uses.first_key: set on a first-time code's use ('v<venue id>:u<account id>' or 'b<business id>:u<account id>'),
-- so that one account takes one first-time discount in a scope however many requests arrive at once: the unique index
-- refuses the second. A cancellation deletes the use (lib/store.ts `releasePromoUse`), freeing it.
-- promo_code_branches: other branches of the same business where a code is also good, besides its own venue.
ALTER TABLE promo_codes ADD COLUMN IF NOT EXISTS first_time BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE promo_uses ADD COLUMN IF NOT EXISTS first_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS promo_uses_first_once ON promo_uses (first_key) WHERE first_key IS NOT NULL;
CREATE TABLE IF NOT EXISTS promo_code_branches (
  promo_id INTEGER NOT NULL REFERENCES promo_codes(id) ON DELETE CASCADE,
  venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  PRIMARY KEY (promo_id, venue_id)
);
CREATE INDEX IF NOT EXISTS idx_promo_code_branches_venue ON promo_code_branches (venue_id);
