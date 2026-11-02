-- Consent records, reports, and keeping less data.

-- Which terms version each player agreed to, and when (DPDP Act: consent must be recorded).
ALTER TABLE users ADD COLUMN terms_version INTEGER;
ALTER TABLE users ADD COLUMN consented_at TEXT;

-- We never email anyone, so we no longer ask Google for an email address or keep one.
UPDATE users SET email = NULL;

-- Players can report a review or comment as fake, spam or abusive.
CREATE TABLE reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('review', 'comment')),
  target_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('fake', 'spam', 'abuse', 'other')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (kind, target_id, user_id)
);
CREATE INDEX reports_target ON reports(kind, target_id);
