-- Game reference data: shared, admin-maintained, no owner.
-- Conventions (docs/plans/04-data-plan.md): text ULID primary keys, UTC times
-- as ISO 8601 text, enums as TEXT + CHECK.
--
-- One schema serves every game. What differs between games (modes, formats,
-- positions, replay rules) is rows in the game_* lookup tables, seeded from
-- the per-game modules in src/games/. Never add a CHECK that lists one game's
-- values; add lookup rows instead.

CREATE TABLE games (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  -- How replay deadlines are computed: patch_wipe = until the next
  -- game_patches row with wipes_replays = 1 (Overwatch); ttl_days = a fixed
  -- number of days after played_at; none = no deadline shown.
  replay_policy TEXT NOT NULL DEFAULT 'none'
    CHECK (replay_policy IN ('patch_wipe', 'ttl_days', 'none')),
  replay_ttl_days INTEGER CHECK (replay_ttl_days > 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  CHECK ((replay_policy = 'ttl_days') = (replay_ttl_days IS NOT NULL))
);

-- Game modes a map or match can be (OW: escort, control, ...).
CREATE TABLE game_modes (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games (id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  UNIQUE (game_id, slug)
);

-- Queue / team formats (OW: 5v5 role queue, 6v6 open queue, ...).
CREATE TABLE game_formats (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games (id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  UNIQUE (game_id, slug)
);

-- Where a player played in one match, separate from the hero (Deadlock
-- lanes). Games without one, like OW, seed no rows.
CREATE TABLE game_positions (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games (id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  UNIQUE (game_id, slug)
);

-- No role column: roles are hero_groups of kind 'role', because some games
-- (Deadlock) have no fixed roles and groups already cover them where they do.
CREATE TABLE heroes (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games (id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (game_id, slug)
);

CREATE TABLE maps (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games (id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  mode_id TEXT NOT NULL REFERENCES game_modes (id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (game_id, slug)
);

-- Parts of a map that cues can scope to. OW: ATT / DEF / OT on payload maps,
-- sub-maps on Control, R1..R7 in Stadium. A one-map game like Deadlock puts
-- its phases (laning, mid, late) here as parts of that map.
CREATE TABLE map_parts (
  id TEXT PRIMARY KEY,
  map_id TEXT NOT NULL REFERENCES maps (id),
  slug TEXT NOT NULL,
  label TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (map_id, slug)
);

-- Replay codes die on wiping patches; this table drives review deadlines
-- for games whose replay_policy is patch_wipe.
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
