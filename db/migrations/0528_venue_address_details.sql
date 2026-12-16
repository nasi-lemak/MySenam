-- Supplemental components, bound to the first-party street address and area.
ALTER TABLE venue_applications ADD COLUMN IF NOT EXISTS address_details TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS address_details TEXT;
