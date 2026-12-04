-- Game reference data: shared, admin-maintained, no owner.
-- Conventions (docs/plans/04-data-plan.md): text ULID primary keys, UTC times
-- as ISO 8601 text, enums as TEXT + CHECK.

CREATE TABLE games (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE heroes (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games (id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('tank', 'damage', 'support')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (game_id, slug)
);

CREATE TABLE maps (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games (id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN
    ('escort', 'hybrid', 'control', 'push', 'flashpoint', 'clash', 'stadium')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (game_id, slug)
);

-- ATT / DEF / OT on payload maps, sub-maps on Control, R1..R7 in Stadium.
CREATE TABLE map_parts (
  id TEXT PRIMARY KEY,
  map_id TEXT NOT NULL REFERENCES maps (id),
  slug TEXT NOT NULL,
  label TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (map_id, slug)
);

-- Replay codes die on wiping patches; this table drives review deadlines.
CREATE TABLE game_patches (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games (id),
  released_at TEXT NOT NULL,
  version TEXT,
  wipes_replays INTEGER NOT NULL DEFAULT 0 CHECK (wipes_replays IN (0, 1)),
  source_url TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX game_patches_released_idx ON game_patches (game_id, released_at);
