-- Optional public arrival information; existing venues need no backfill.
ALTER TABLE venues ADD COLUMN arrival_details TEXT;
