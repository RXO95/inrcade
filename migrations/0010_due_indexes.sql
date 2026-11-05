-- The GOG and Microsoft runs pick the games checked longest ago. These match their ORDER BY, so a run reads the dozen
-- games it needs instead of the whole table. Steam has none on purpose: it marks 500 games checked a run, and an index
-- would add those to the 100,000 rows the free plan allows writing a day.
CREATE INDEX games_gog_due ON games(gog_checked_at IS NOT NULL, gog_checked_at);
CREATE INDEX games_ms_due ON games(ms_checked_at IS NOT NULL, ms_checked_at);
