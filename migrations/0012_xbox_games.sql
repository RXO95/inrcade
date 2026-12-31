-- Every Xbox game Microsoft sells in India for rupees, from the daily list (scripts/xbox-list.mjs). Apart from `games`,
-- where everything has a PC version that the PC stores are searched for.
CREATE TABLE xbox_games (
  id TEXT PRIMARY KEY,       -- Microsoft Store product id
  path TEXT NOT NULL,        -- the page's address after /xbox/: the title, then the id
  title TEXT NOT NULL,
  developer TEXT,
  image TEXT,                -- after https://store-images.s-microsoft.com/image/
  genre TEXT,
  price INTEGER NOT NULL,    -- whole rupees
  base INTEGER NOT NULL,     -- whole rupees, the regular price
  ends_at TEXT,              -- when the current discount ends, if the store says
  pc INTEGER NOT NULL DEFAULT 0,  -- Xbox Play Anywhere: the same purchase also plays on PC
  released TEXT,             -- YYYY-MM-DD; in the future for pre-orders
  ratings INTEGER NOT NULL DEFAULT 0,
  stars REAL,                -- out of 5
  game_slug TEXT             -- our page for the PC version, if we have one
) WITHOUT ROWID;
CREATE INDEX xbox_games_pc ON xbox_games (game_slug) WHERE game_slug IS NOT NULL;
