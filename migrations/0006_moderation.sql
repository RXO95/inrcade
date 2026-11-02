-- A moderator who looked at a reported review or comment and kept it marks it approved:
-- reports no longer hide it, until its author edits it.
ALTER TABLE reviews ADD COLUMN approved INTEGER NOT NULL DEFAULT 0;
ALTER TABLE comments ADD COLUMN approved INTEGER NOT NULL DEFAULT 0;
