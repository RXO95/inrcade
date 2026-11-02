-- Catalogue: games and what each store charges today.
CREATE TABLE games (
  slug TEXT PRIMARY KEY,
  steam_app_id INTEGER UNIQUE,
  title TEXT NOT NULL,
  developer TEXT,
  year INTEGER,
  genres TEXT NOT NULL DEFAULT '[]',      -- JSON array
  image TEXT,                             -- Steam header image URL
  gog_id INTEGER,                         -- NULL until looked up; 0 = not sold on GOG
  gog_checked_at TEXT,
  steam_checked_at TEXT,                  -- last time we asked Steam for its price
  details_at TEXT,                        -- when developer/year/genres were filled from Steam
  added_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE offers (
  game_slug TEXT NOT NULL REFERENCES games(slug) ON DELETE CASCADE,
  store TEXT NOT NULL,                    -- steam | epic | gog
  price INTEGER NOT NULL,                 -- whole rupees the buyer pays (GOG: converted estimate)
  base INTEGER NOT NULL,                  -- whole rupees, the store's regular price
  currency TEXT NOT NULL DEFAULT 'INR',   -- what the store actually charges in
  price_minor INTEGER,                    -- in `currency` minor units (paise / cents)
  base_minor INTEGER,
  url TEXT NOT NULL,
  ends_at TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (game_slug, store)
);

-- One row per day the price changed. Steam drives the chart.
CREATE TABLE price_history (
  game_slug TEXT NOT NULL REFERENCES games(slug) ON DELETE CASCADE,
  store TEXT NOT NULL,
  date TEXT NOT NULL,                     -- YYYY-MM-DD
  price INTEGER NOT NULL,
  PRIMARY KEY (game_slug, store, date)
);

CREATE TABLE giveaways (
  id TEXT PRIMARY KEY,                    -- store:offer-id:start
  store TEXT NOT NULL,
  title TEXT NOT NULL,
  game_slug TEXT REFERENCES games(slug) ON DELETE SET NULL,
  image TEXT,
  url TEXT NOT NULL,
  worth INTEGER,                          -- regular price in rupees
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL
);
CREATE INDEX giveaways_ends ON giveaways(ends_at);

CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

-- People and what they save.
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  google_sub TEXT UNIQUE,
  email TEXT,
  name TEXT NOT NULL,
  avatar TEXT,
  free_alerts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

CREATE TABLE wishlist (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_slug TEXT NOT NULL REFERENCES games(slug) ON DELETE CASCADE,
  target INTEGER,
  alerts INTEGER NOT NULL DEFAULT 1,
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, game_slug)
);

CREATE TABLE alert_reads (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  alert_id TEXT NOT NULL,
  PRIMARY KEY (user_id, alert_id)
);

CREATE TABLE reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_slug TEXT NOT NULL REFERENCES games(slug) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recommended INTEGER NOT NULL,
  hours REAL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (game_slug, user_id)
);

CREATE TABLE comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_slug TEXT NOT NULL REFERENCES games(slug) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES comments(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX comments_game ON comments(game_slug, created_at);
