-- Favourite venues (the owner's brief of 12 December 2026, item 11; docs/features/discovery.md#favourite-venues;
-- lib/favourites.ts): a venue a signed-in customer saved by hand, nothing worked out from what they book. One row per
-- account and venue, so saving twice keeps one. Who may see each venue is decided when the list is read (a private
-- venue only while the account is on its list, nothing closed or off the marketplace), so a row is never a way in.
-- The rows go with the account, or with the venue.
CREATE TABLE IF NOT EXISTS favourite_venues (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  venue_id INTEGER NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, venue_id)
);
CREATE INDEX IF NOT EXISTS idx_favourite_venues_venue ON favourite_venues (venue_id);
