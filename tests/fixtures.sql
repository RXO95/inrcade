-- Fixed prices for the end-to-end tests, dated relative to today so they never go stale.
DELETE FROM offers; DELETE FROM price_history; DELETE FROM giveaways;
-- Only the games below are priced; the rest of the seeded catalogue stays hidden.

-- Hades: on sale at its lowest price, with 100 days of history.
INSERT INTO offers (game_slug, store, price, base, currency, price_minor, base_minor, url, updated_at) VALUES
('hades', 'steam', 549, 1100, 'INR', 54900, 110000, 'https://store.steampowered.com/app/1145360/', datetime('now')),
('hollow-knight', 'steam', 230, 460, 'INR', 23000, 46000, 'https://store.steampowered.com/app/367520/', datetime('now')),
('cyberpunk-2077', 'steam', 2999, 2999, 'INR', 299900, 299900, 'https://store.steampowered.com/app/1091500/', datetime('now')),
('cyberpunk-2077', 'gog', 1005, 3354, 'USD', 1055, 3519, 'https://www.gog.com/en/game/cyberpunk_2077', datetime('now')),
('elden-ring', 'steam', 3599, 3599, 'INR', 359900, 359900, 'https://store.steampowered.com/app/1245620/', datetime('now')),
('dead-cells', 'steam', 699, 699, 'INR', 69900, 69900, 'https://store.steampowered.com/app/588650/', datetime('now'));

INSERT INTO price_history (game_slug, store, date, price) VALUES
('hades', 'steam', date('now', '-100 days'), 1100),
('hades', 'steam', date('now', '-60 days'), 660),
('hades', 'steam', date('now', '-50 days'), 1100),
('hades', 'steam', date('now'), 549),
('hollow-knight', 'steam', date('now', '-90 days'), 460),
('hollow-knight', 'steam', date('now', '-3 days'), 230),
('cyberpunk-2077', 'steam', date('now', '-40 days'), 2999),
('elden-ring', 'steam', date('now', '-40 days'), 3599),
('dead-cells', 'steam', date('now', '-40 days'), 699);

INSERT INTO giveaways (id, store, title, game_slug, image, url, worth, starts_at, ends_at) VALUES
('epic:test-live', 'epic', 'Dead Cells', 'dead-cells', 'https://cdn.akamai.steamstatic.com/steam/apps/588650/header.jpg', 'https://store.epicgames.com/en-US/p/dead-cells', 699,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 day'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+6 days')),
('epic:test-next', 'epic', 'A Game We Do Not Track', NULL, NULL, 'https://store.epicgames.com/en-US/free-games', 589,
  strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+6 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+13 days'));

INSERT OR REPLACE INTO meta (key, value) VALUES ('refreshed_at', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')), ('usd_inr', '95.29');

-- Epic and Microsoft Store.
INSERT INTO offers (game_slug, store, price, base, currency, price_minor, base_minor, url, ends_at, updated_at) VALUES
('cyberpunk-2077', 'epic', 962, 3205, 'INR', 96200, 320500, 'https://store.epicgames.com/en-US/p/cyberpunk-2077', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+3 days'), datetime('now')),
('elden-ring', 'microsoft', 3299, 3599, 'INR', 329900, 359900, 'https://apps.microsoft.com/detail/9TEST?gl=IN', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+5 days'), datetime('now'));
UPDATE games SET ms_checked_at = datetime('now'), ms_id = '9TEST' WHERE slug = 'elden-ring';

-- An Epic exclusive: Epic is its home store, and we have already looked for it on Steam.
INSERT INTO games (slug, title, developer, genres, image, home_store, epic_slug, details_at, steam_checked_at) VALUES
('alan-wake-2', 'Alan Wake 2', 'Remedy Entertainment', '[]', NULL, 'epic', 'alan-wake-2', datetime('now'), datetime('now'));
INSERT INTO offers (game_slug, store, price, base, currency, price_minor, base_minor, url, ends_at, updated_at) VALUES
('alan-wake-2', 'epic', 824, 2748, 'INR', 82440, 274800, 'https://store.epicgames.com/en-US/p/alan-wake-2', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+3 days'), datetime('now'));
INSERT INTO price_history (game_slug, store, date, price) VALUES
('alan-wake-2', 'epic', date('now', '-45 days'), 2748),
('alan-wake-2', 'epic', date('now'), 824);

-- Epic sale prices that lapsed: Epic's feed stopped listing these games. Times in both stored formats.
INSERT INTO games (slug, title, genres, home_store, epic_slug, details_at, steam_checked_at) VALUES
('lapsed-sale', 'Lapsed Sale Test', '[]', 'epic', 'lapsed-sale', datetime('now'), datetime('now')),
('undated-sale', 'Undated Sale Test', '[]', 'epic', 'undated-sale', datetime('now'), datetime('now')),
('running-sale', 'Running Sale Test', '[]', 'epic', 'running-sale', datetime('now'), datetime('now'));
INSERT INTO offers (game_slug, store, price, base, currency, price_minor, base_minor, url, ends_at, updated_at) VALUES
-- The sale ended yesterday; last seen three days ago: show the regular price.
('lapsed-sale', 'epic', 380, 1899, 'INR', 38000, 189900, 'https://store.epicgames.com/en-US/p/lapsed-sale', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 day'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 days')),
-- No end date, not seen for two days: show the regular price.
('undated-sale', 'epic', 500, 999, 'INR', 50000, 99900, 'https://store.epicgames.com/en-US/p/undated-sale', NULL, datetime('now', '-2 days')),
-- Last seen three days ago, but the sale runs for six more days: keep the sale price.
('running-sale', 'epic', 900, 1000, 'INR', 90000, 100000, 'https://store.epicgames.com/en-US/p/running-sale', strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+6 days'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 days'));

-- Steam ratings and PC Game Pass.
UPDATE games SET steam_up = 296116, steam_down = 6710, rating_at = datetime('now'), game_pass = 1 WHERE slug = 'hades';
UPDATE games SET steam_up = 9400, steam_down = 380, rating_at = datetime('now') WHERE slug = 'hollow-knight';
UPDATE games SET steam_up = 120, steam_down = 80, rating_at = datetime('now') WHERE slug = 'dead-cells';

-- Steam tags, for genre pages: six games share Action, enough for it to be listed.
UPDATE games SET tags = '["Action","Roguelike","Roguelite","Indie","Hack and Slash"]' WHERE slug = 'hades';
UPDATE games SET tags = '["Metroidvania","Platformer","Souls-like","Action","Indie"]' WHERE slug = 'hollow-knight';
UPDATE games SET tags = '["Roguelite","Metroidvania","Action","Indie"]' WHERE slug = 'dead-cells';
UPDATE games SET tags = '["Open World","RPG","Sci-fi","Action"]' WHERE slug = 'cyberpunk-2077';
UPDATE games SET tags = '["Souls-like","RPG","Open World","Action","Fantasy"]' WHERE slug = 'elden-ring';
UPDATE games SET tags = '["Horror","Story Rich","Action"]' WHERE slug = 'alan-wake-2';

-- The stored lows the fetcher keeps (as migration 0008 fills them for existing games).
UPDATE games SET tracked_since = (SELECT MIN(date) FROM price_history h WHERE h.game_slug = games.slug AND h.store = games.home_store);
UPDATE games SET low_price = (
  SELECT MIN(price) FROM price_history h WHERE h.game_slug = games.slug AND h.store = games.home_store AND h.date >= date('now', '-365 days'));
UPDATE games SET low_date = (
  SELECT MIN(date) FROM price_history h WHERE h.game_slug = games.slug AND h.store = games.home_store AND h.date >= date('now', '-365 days') AND h.price = games.low_price);

-- Hot deals: three fixture players' upvotes. Hollow Knight has two that count; one from two days ago doesn't.
-- Dead Cells was upvoted at ₹100, below today's price: that sale ended, so its vote doesn't count.
INSERT INTO users (id, google_sub, name, terms_version) VALUES (9001, 'fixture:a', 'Voter A', 1), (9002, 'fixture:b', 'Voter B', 1), (9003, 'fixture:c', 'Voter C', 1);
INSERT INTO votes (user_id, game_slug, price, voted_at) VALUES
(9001, 'hollow-knight', 230, datetime('now', '-3 hours')),
(9002, 'hollow-knight', 230, datetime('now', '-20 hours')),
(9003, 'hollow-knight', 230, datetime('now', '-2 days')),
(9001, 'dead-cells', 100, datetime('now', '-1 hour'));

-- Histories at more than one store, and an Epic sale that lapsed after it was recorded.
INSERT INTO price_history (game_slug, store, date, price) VALUES
('elden-ring', 'microsoft', date('now', '-10 days'), 3599),
('elden-ring', 'microsoft', date('now'), 3299),
('lapsed-sale', 'epic', date('now', '-20 days'), 1899),
('lapsed-sale', 'epic', date('now', '-5 days'), 380);

-- Xbox: a Play Anywhere game, a console-only one cheaper than any PC price, one whose sale ended after we last looked,
-- and one Xbox doesn't sell. Cyberpunk 2077 hasn't been looked up.
UPDATE games SET xbox_id = '9XHADES', xbox_price = 1592, xbox_base = 1592, xbox_pc = 1, xbox_checked_at = datetime('now') WHERE slug = 'hades';
UPDATE games SET xbox_id = '9XELDEN', xbox_price = 2274, xbox_base = 3499, xbox_ends_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days'), xbox_checked_at = datetime('now') WHERE slug = 'elden-ring';
UPDATE games SET xbox_id = '9XDEAD', xbox_price = 540, xbox_base = 1349, xbox_ends_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 day'), xbox_checked_at = datetime('now', '-3 days') WHERE slug = 'dead-cells';
UPDATE games SET xbox_id = '', xbox_checked_at = datetime('now') WHERE slug = 'hollow-knight';
