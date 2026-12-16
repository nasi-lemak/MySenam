-- Optional restrictions sold with new bookings; existing redeemed discounts retain their terms.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS reschedule_keep_promo_window BOOLEAN NOT NULL DEFAULT FALSE;
