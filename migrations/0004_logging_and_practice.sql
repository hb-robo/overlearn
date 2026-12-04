-- Logging (quick log) and practice (review). Rules such as "one lesson per
-- reviewed match" and "every surfaced cue graded" live in the review flow,
-- not in constraints, so legacy imports can sit unreviewed.
--
-- Every practice row carries game_id, so a goal or cue scoped to "any" still
-- belongs to one game and lists filter without joining through maps. SQLite
-- can't check with a foreign key that a cue's hero is from the cue's game;
-- the triggers in 0008 do.

CREATE TABLE goals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  assigned_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  game_id TEXT NOT NULL REFERENCES games (id),
  scope_kind TEXT NOT NULL CHECK (scope_kind IN ('all', 'group', 'hero')),
  scope_ref TEXT, -- hero_groups.id or heroes.id; NULL when scope_kind = 'all'
  title TEXT NOT NULL,
  success_text TEXT,
  failure_text TEXT,
  target_pct INTEGER NOT NULL CHECK (target_pct BETWEEN 1 AND 100),
  queue_pos INTEGER,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'queued', 'done')),
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  CHECK ((scope_kind = 'all') = (scope_ref IS NULL))
);
CREATE INDEX goals_user_idx ON goals (user_id, game_id, status);

CREATE TABLE matches (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  game_id TEXT NOT NULL REFERENCES games (id),
  played_at TEXT NOT NULL,
  map_id TEXT NOT NULL REFERENCES maps (id),
  -- Usually the map's mode; separate because arcade modes reuse maps.
  mode_id TEXT NOT NULL REFERENCES game_modes (id),
  result TEXT CHECK (result IN ('win', 'loss', 'draw')), -- only if users.track_results
  replay_code TEXT,
  patch_id TEXT REFERENCES game_patches (id),
  reviewed_at TEXT,
  -- Game-specific, display-only details as a JSON object (e.g. Deadlock
  -- souls), checked against the game module in src/games/. Anything that is
  -- filtered, scoped or aggregated on gets a real column or lookup instead.
  ext TEXT CHECK (ext IS NULL OR (json_valid(ext) AND json_type(ext) = 'object')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX matches_user_played_idx ON matches (user_id, game_id, played_at DESC);

-- One row per hero played. The goal lives here, not on matches.
CREATE TABLE match_heroes (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  hero_id TEXT NOT NULL REFERENCES heroes (id),
  part_id TEXT REFERENCES map_parts (id),
  position_id TEXT REFERENCES game_positions (id), -- e.g. Deadlock lane
  goal_id TEXT REFERENCES goals (id),
  ordinal INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX match_heroes_match_idx ON match_heroes (match_id);

CREATE TABLE match_others (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  side TEXT NOT NULL CHECK (side IN ('ally', 'enemy')),
  hero_id TEXT NOT NULL REFERENCES heroes (id),
  part_id TEXT REFERENCES map_parts (id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX match_others_match_idx ON match_others (match_id);

CREATE TABLE goal_results (
  id TEXT PRIMARY KEY,
  match_hero_id TEXT NOT NULL UNIQUE REFERENCES match_heroes (id) ON DELETE CASCADE,
  goal_id TEXT NOT NULL REFERENCES goals (id),
  correct INTEGER NOT NULL CHECK (correct >= 0),
  total INTEGER NOT NULL CHECK (total >= 0),
  note TEXT, -- the only free text in a review
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  CHECK (correct <= total)
);
CREATE INDEX goal_results_goal_idx ON goal_results (goal_id);

CREATE TABLE note_mentions (
  goal_result_id TEXT NOT NULL REFERENCES goal_results (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('hero', 'map', 'part')),
  entity_id TEXT NOT NULL,
  PRIMARY KEY (goal_result_id, kind, entity_id)
);
CREATE INDEX note_mentions_entity_idx ON note_mentions (entity_id, kind);

-- Cue scope slots: each *_ref is a heroes.id or hero_groups.id; NULL = any.
CREATE TABLE cues (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  author_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  source_cue_id TEXT REFERENCES cues (id) ON DELETE SET NULL,
  game_id TEXT NOT NULL REFERENCES games (id),
  if_text TEXT NOT NULL,
  then_text TEXT NOT NULL,
  me_ref TEXT,
  map_id TEXT REFERENCES maps (id),
  part_id TEXT REFERENCES map_parts (id),
  ally_ref TEXT,
  enemy_ref TEXT,
  due_at TEXT,
  interval_days REAL NOT NULL DEFAULT 1,
  ease REAL NOT NULL DEFAULT 2.5,
  automatic_streak INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'learning'
    CHECK (state IN ('suggested', 'learning', 'learned')),
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX cues_due_idx ON cues (user_id, game_id, state, due_at);

CREATE TABLE cue_grades (
  id TEXT PRIMARY KEY,
  cue_id TEXT NOT NULL REFERENCES cues (id) ON DELETE CASCADE,
  match_id TEXT NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  grade TEXT NOT NULL
    CHECK (grade IN ('missed', 'late', 'applied', 'automatic', 'not_seen')),
  graded_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (cue_id, match_id)
);
CREATE INDEX cue_grades_cue_idx ON cue_grades (cue_id, graded_at);

CREATE TABLE lessons (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL UNIQUE REFERENCES matches (id) ON DELETE CASCADE,
  cue_id TEXT NOT NULL REFERENCES cues (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('new', 'sharpen')),
  before_if TEXT,
  before_then TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
