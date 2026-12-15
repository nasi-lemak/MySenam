ALTER TABLE play_intents ADD COLUMN IF NOT EXISTS venue_demand_opted_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS play_intents_venue_demand ON play_intents(area, sport, play_date) WHERE venue_demand_opted_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS court_fill_offers (
  venue_id BIGINT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  sport TEXT NOT NULL,
  play_date TEXT NOT NULL,
  start_min INTEGER NOT NULL CHECK (start_min BETWEEN 0 AND 1380),
  promo_id BIGINT NOT NULL REFERENCES promo_codes(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (venue_id, sport, play_date, start_min),
  UNIQUE (promo_id)
);
