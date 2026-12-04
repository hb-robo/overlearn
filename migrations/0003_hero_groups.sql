-- Hero groups: roles (system), curated (hitscan, shield tanks) and custom
-- (made by a coach or player). owner_id NULL = system or curated.
-- valid_from on members keeps old games grouped as they were when played.

CREATE TABLE hero_groups (
  id TEXT PRIMARY KEY,
  owner_id TEXT REFERENCES users (id) ON DELETE CASCADE,
  game_id TEXT NOT NULL REFERENCES games (id),
  kind TEXT NOT NULL CHECK (kind IN ('role', 'curated', 'custom')),
  name TEXT NOT NULL,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  CHECK ((kind = 'custom') = (owner_id IS NOT NULL))
);

CREATE TABLE hero_group_members (
  group_id TEXT NOT NULL REFERENCES hero_groups (id) ON DELETE CASCADE,
  hero_id TEXT NOT NULL REFERENCES heroes (id),
  valid_from TEXT NOT NULL DEFAULT '1970-01-01T00:00:00Z',
  PRIMARY KEY (group_id, hero_id, valid_from)
);
