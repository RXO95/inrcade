-- Upvotes for Paisa Vasool: a player says a game's price today is worth it.
-- A vote counts for 24 hours, and only while the price stays near what it was when they voted.
CREATE TABLE votes (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_slug TEXT NOT NULL REFERENCES games(slug) ON DELETE CASCADE,
  price INTEGER NOT NULL,                  -- the best price, in whole rupees, when they voted
  voted_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, game_slug)
);
CREATE INDEX votes_recent ON votes(voted_at);
