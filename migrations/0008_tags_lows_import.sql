-- Steam tags for genre pages, stored lows (so the catalogue no longer scans price history), Steam wishlist imports.
ALTER TABLE games ADD COLUMN tags TEXT;            -- JSON: the Steam tags in shared/genres.ts this game has, most-voted first
ALTER TABLE games ADD COLUMN low_price INTEGER;    -- lowest home-store price recorded in the last 12 months
ALTER TABLE games ADD COLUMN low_date TEXT;        -- first day at that price
ALTER TABLE games ADD COLUMN tracked_since TEXT;   -- first day a home-store price was recorded
ALTER TABLE users ADD COLUMN steam_import_at TEXT; -- last Steam wishlist import, to space them out

UPDATE games SET tracked_since = (SELECT MIN(date) FROM price_history h WHERE h.game_slug = games.slug AND h.store = games.home_store);
UPDATE games SET low_price = (
  SELECT MIN(price) FROM price_history h WHERE h.game_slug = games.slug AND h.store = games.home_store AND h.date >= date('now', '-365 days'));
UPDATE games SET low_date = (
  SELECT MIN(date) FROM price_history h WHERE h.game_slug = games.slug AND h.store = games.home_store AND h.date >= date('now', '-365 days') AND h.price = games.low_price);
