-- One registered gateway per existing venue-owned occupancy key.
-- Latest reported health only; no customer or device network data, no command queue.
CREATE TABLE IF NOT EXISTS edge_gateways (
  key_id INTEGER PRIMARY KEY REFERENCES venue_api_keys(id) ON DELETE CASCADE,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_ms BIGINT,
  report JSONB,
  CHECK ((last_seen_ms IS NULL) = (report IS NULL))
);
