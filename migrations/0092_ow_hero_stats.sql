-- Pick, win and ban rates per hero, from OverFast's /heroes/stats
-- (src/data/ow/hero-stats-sync.ts). OverFast only answers with today's
-- numbers, so each read is kept as a snapshot under its day: history can't be
-- fetched later. Role queue only; per-map rates are not collected.

CREATE TABLE ow_hero_stats (
  hero_id TEXT NOT NULL REFERENCES ow_heroes (id),
  platform TEXT NOT NULL CHECK (platform IN ('pc', 'console')),
  gamemode TEXT NOT NULL CHECK (gamemode IN ('quickplay', 'competitive')),
  region TEXT NOT NULL CHECK (region IN ('americas', 'europe', 'asia')),
  -- 'all', or an ow_ranks slug (competitive only). grandmaster includes champion.
  rank_slug TEXT NOT NULL DEFAULT 'all',
  day TEXT NOT NULL CHECK (day LIKE '____-__-__'),
  -- Percentages, 0 to 100.
  pickrate REAL NOT NULL CHECK (pickrate BETWEEN 0 AND 100),
  winrate REAL NOT NULL CHECK (winrate BETWEEN 0 AND 100),
  -- NULL in Quick Play, which has no bans.
  banrate REAL CHECK (banrate BETWEEN 0 AND 100),
  PRIMARY KEY (hero_id, platform, gamemode, region, rank_slug, day),
  CHECK (gamemode = 'competitive' OR rank_slug = 'all')
) WITHOUT ROWID;

-- When each slice was last read. The sync reads the longest untried first.
CREATE TABLE ow_hero_stats_sync (
  platform TEXT NOT NULL,
  gamemode TEXT NOT NULL,
  region TEXT NOT NULL,
  rank_slug TEXT NOT NULL,
  tried_at TEXT NOT NULL,
  synced_at TEXT,
  error TEXT,
  PRIMARY KEY (platform, gamemode, region, rank_slug)
) WITHOUT ROWID;
