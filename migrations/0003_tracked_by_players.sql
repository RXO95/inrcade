-- Players can add any Steam game; remember who, to rate-limit additions.
ALTER TABLE games ADD COLUMN added_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX games_added_by ON games(added_by, added_at);
