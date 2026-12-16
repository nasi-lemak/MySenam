-- Private account preferences; removed with the account.
CREATE TABLE IF NOT EXISTS player_preferences (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  preferences TEXT NOT NULL
);
