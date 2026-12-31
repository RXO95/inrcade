-- Xbox console prices. Kept on the game, not in `offers`: every row in `offers` is a price for playing on a PC, and
-- best prices, deals, votes and alerts all rely on that.
ALTER TABLE games ADD COLUMN xbox_id TEXT;          -- Microsoft Store product id; '' when Xbox doesn't sell it, NULL until we have looked
ALTER TABLE games ADD COLUMN xbox_price INTEGER;    -- whole rupees
ALTER TABLE games ADD COLUMN xbox_base INTEGER;     -- whole rupees, the regular price
ALTER TABLE games ADD COLUMN xbox_ends_at TEXT;     -- when the current discount ends, if the store says
ALTER TABLE games ADD COLUMN xbox_pc INTEGER NOT NULL DEFAULT 0;  -- Xbox Play Anywhere: the same purchase also plays on PC
ALTER TABLE games ADD COLUMN xbox_checked_at TEXT;  -- when we last saw this price
