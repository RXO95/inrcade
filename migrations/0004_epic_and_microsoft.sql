-- Epic and Microsoft Store prices.
-- home_store: the store whose price history the game's chart shows (Steam, or Epic for Epic-only games).
ALTER TABLE games ADD COLUMN home_store TEXT NOT NULL DEFAULT 'steam';
ALTER TABLE games ADD COLUMN epic_slug TEXT;          -- Epic product page slug, when Epic's feed has listed it
ALTER TABLE games ADD COLUMN ms_id TEXT;              -- Microsoft Store product id; '' = looked up, not sold for PC
ALTER TABLE games ADD COLUMN ms_checked_at TEXT;
