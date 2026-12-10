-- Player-to-player suggestions (Hayden, 2026-12-10). Any player can suggest a
-- goal or cue to another without being a coach; the recipient accepts (it
-- becomes a goal at the back of their queue, or a cue in their Backlog,
-- tagged "From @name") or dismisses it. Nothing touches their plan until then.
-- Coach assignment is unchanged.
CREATE TABLE suggestions (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games(id),
  from_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('goal', 'cue')),
  -- goal
  scope_kind TEXT CHECK (scope_kind IN ('all', 'group', 'hero')),
  scope_ref TEXT,
  title TEXT,
  success_text TEXT,
  failure_text TEXT,
  target_pct INTEGER,
  -- cue
  if_text TEXT,
  then_text TEXT,
  me_ref TEXT,
  map_id TEXT,
  part_id TEXT,
  ally_ref TEXT,
  enemy_ref TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'dismissed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  resolved_at TEXT
);
CREATE INDEX suggestions_to_idx ON suggestions (to_id, game_id, status);
CREATE INDEX suggestions_from_idx ON suggestions (from_id, created_at);

-- "Dismiss and mute": that sender can't suggest to this player again.
CREATE TABLE suggestion_mutes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  muted_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, muted_id)
);

-- Who may suggest to you. 'following' = players you follow (default).
ALTER TABLE users ADD COLUMN suggest_from TEXT NOT NULL DEFAULT 'following' CHECK (suggest_from IN ('following', 'mutual', 'any', 'nobody'));

-- Where an accepted suggestion came from, for the "From @name" tag. NULL for
-- everything else; coach assignments keep using assigned_by / author_id.
ALTER TABLE goals ADD COLUMN suggested_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE cues ADD COLUMN suggested_by TEXT REFERENCES users(id) ON DELETE SET NULL;

-- notifications.kind gains 'suggested' (the CHECK can't be altered in place).
CREATE TABLE notifications_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('assigned', 'suggested')),
  actor_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  game_id TEXT REFERENCES games(id),
  goals_n INTEGER NOT NULL DEFAULT 0,
  cues_n INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  read_at TEXT
);
INSERT INTO notifications_new SELECT id, user_id, kind, actor_id, game_id, goals_n, cues_n, created_at, read_at FROM notifications;
DROP TABLE notifications;
ALTER TABLE notifications_new RENAME TO notifications;
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at);
