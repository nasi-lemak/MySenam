-- Supplemental components, bound to the first-party street address and area.
ALTER TABLE venue_applications ADD COLUMN address_details TEXT;
ALTER TABLE venues ADD COLUMN address_details TEXT;
