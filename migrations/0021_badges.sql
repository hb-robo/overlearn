-- Profile badges for site designations. Some badges follow from other rows
-- and are never stored: admin (users.is_admin) and coach (a coach_profiles
-- row). The rest are handed out by an admin and kept here. Which badge
-- names exist is up to src/data/badges.js, so a new one needs no migration.
CREATE TABLE user_badges (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  badge TEXT NOT NULL,
  note TEXT,
  granted_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  granted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (user_id, badge)
);

-- Everyone who signed up before this is a pilot user. New sign-ups get the
-- badge while the PILOT_SIGNUPS var is "1" (wrangler.toml).
INSERT INTO user_badges (user_id, badge, note) SELECT id, 'pilot', 'Signed up during the pilot' FROM users;
