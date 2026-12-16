-- Provider attribution accompanies independent quick-fill results, even after later corrections.
ALTER TABLE venue_applications ADD COLUMN IF NOT EXISTS independent_location TEXT;
ALTER TABLE venues ADD COLUMN IF NOT EXISTS independent_location TEXT;
