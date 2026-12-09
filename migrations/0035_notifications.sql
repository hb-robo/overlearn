-- On-site notifications (Hayden, 2026-12-09). First kind: 'assigned', one per
-- coach assign action (not per item), counts kept so the text is built at
-- render time. read_at NULL = unread. Email goes out too unless the player
-- turned it off (users.notify_email).
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('assigned')),
  actor_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  game_id TEXT REFERENCES games(id),
  goals_n INTEGER NOT NULL DEFAULT 0,
  cues_n INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  read_at TEXT
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at);
ALTER TABLE users ADD COLUMN notify_email INTEGER NOT NULL DEFAULT 1;
