-- Steam player ratings and PC Game Pass.
ALTER TABLE games ADD COLUMN steam_up INTEGER;                      -- Steam reviews recommending the game, all languages
ALTER TABLE games ADD COLUMN steam_down INTEGER;                    -- Steam reviews not recommending it
ALTER TABLE games ADD COLUMN rating_at TEXT;                        -- when the rating was last fetched
ALTER TABLE games ADD COLUMN ms_family TEXT;                         -- JSON: Microsoft Store product ids for the game and its editions
ALTER TABLE games ADD COLUMN game_pass INTEGER NOT NULL DEFAULT 0;  -- included with PC Game Pass in India
