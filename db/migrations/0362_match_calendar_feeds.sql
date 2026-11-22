-- A customer account's own calendar feed of "Your matches" (lib/match-feed.ts,
-- docs/features/tournaments.md#your-matches): one address per account, kept as
-- the staff calendar's is (0240). The address is found by the hash of its token;
-- the copy shown to the account again is sealed with the install's secret
-- (lib/secrets.ts), which a database copy or backup does not carry; it answers
-- nothing after expires_at. Stopping it deletes the row; erasing the account
-- deletes it too.
CREATE TABLE IF NOT EXISTS match_calendar_feeds (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  sealed TEXT,
  made_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS match_calendar_feeds_token_hash ON match_calendar_feeds (token_hash);
