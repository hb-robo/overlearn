-- Mental check-ins, extras (aim runs, rank) and billing.

CREATE TABLE checkins (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  match_id TEXT REFERENCES matches (id) ON DELETE CASCADE,
  phase TEXT NOT NULL CHECK (phase IN ('coming_in', 'now')),
  valence INTEGER NOT NULL CHECK (valence BETWEEN -2 AND 2),
  arousal INTEGER NOT NULL CHECK (arousal BETWEEN -2 AND 2),
  in_control TEXT CHECK (in_control IN ('yes', 'partly', 'no')),
  tilt_flag INTEGER NOT NULL DEFAULT 0 CHECK (tilt_flag IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX checkins_user_idx ON checkins (user_id, created_at DESC);

CREATE TABLE aim_runs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  scenario TEXT NOT NULL,
  score REAL NOT NULL,
  accuracy REAL,
  played_at TEXT NOT NULL,
  source_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (user_id, source_hash)
);

CREATE TABLE rank_snapshots (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role TEXT,
  rank_tier TEXT NOT NULL,
  rank_division INTEGER,
  source TEXT NOT NULL CHECK (source IN ('self', 'overfast')),
  taken_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX rank_snapshots_user_idx ON rank_snapshots (user_id, taken_at);

CREATE TABLE entitlements (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE REFERENCES users (id) ON DELETE CASCADE,
  plan TEXT NOT NULL,
  status TEXT NOT NULL,
  current_period_end TEXT,
  provider TEXT,
  provider_customer_id TEXT,
  provider_subscription_id TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE webhook_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  processed_at TEXT,
  UNIQUE (provider, event_id)
);
