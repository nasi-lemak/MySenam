-- Legacy pins retain NULL: do not invent the original source of their coordinates.
ALTER TABLE venues ADD COLUMN IF NOT EXISTS pin_source TEXT
  CHECK (pin_source IS NULL OR pin_source IN ('venue-submitted', 'application-submitted'));
