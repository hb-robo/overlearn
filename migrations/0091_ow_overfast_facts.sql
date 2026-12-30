-- OverFast is the source for every Overwatch fact it publishes. The syncs
-- (src/data/ow/catalog-sync.ts, kit-sync.js) now write its current answer over
-- ours, except a field an admin set by hand (ow_fact_edits), and keep what
-- they used to throw away. What OverFast doesn't have (nicknames, map parts,
-- situations, ability slots) stays ours.
--
-- Additive, so the Worker running during the deploy keeps working.
-- ow_overfast_seen is no longer read; a later migration drops it.

-- Heroes. gamemodes is a JSON array of OverFast's keys (quickplay, stadium);
-- backgrounds and story are kept as OverFast sends them.
ALTER TABLE ow_heroes ADD COLUMN portrait_url TEXT;
ALTER TABLE ow_heroes ADD COLUMN gamemodes TEXT CHECK (gamemodes IS NULL OR json_valid(gamemodes));
ALTER TABLE ow_heroes ADD COLUMN description TEXT;
ALTER TABLE ow_heroes ADD COLUMN location TEXT;
ALTER TABLE ow_heroes ADD COLUMN birthday TEXT;
ALTER TABLE ow_heroes ADD COLUMN age INTEGER;
ALTER TABLE ow_heroes ADD COLUMN health INTEGER;
ALTER TABLE ow_heroes ADD COLUMN armor INTEGER;
ALTER TABLE ow_heroes ADD COLUMN shields INTEGER;
ALTER TABLE ow_heroes ADD COLUMN backgrounds TEXT CHECK (backgrounds IS NULL OR json_valid(backgrounds));
ALTER TABLE ow_heroes ADD COLUMN story TEXT CHECK (story IS NULL OR json_valid(story));

ALTER TABLE ow_abilities ADD COLUMN video_thumbnail_url TEXT;
ALTER TABLE ow_abilities ADD COLUMN video_mp4_url TEXT;
ALTER TABLE ow_abilities ADD COLUMN video_webm_url TEXT;

-- Same shape as ow_perks. No entities rows: nothing scopes to a power yet.
CREATE TABLE ow_stadium_powers (
  id TEXT PRIMARY KEY,
  hero_id TEXT NOT NULL REFERENCES ow_heroes (id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  icon_url TEXT,
  valid_from TEXT NOT NULL,
  valid_until TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  UNIQUE (hero_id, slug)
);

-- Maps. uses: standard, stadium, arcade... NULL = OverFast hasn't listed the map.
ALTER TABLE ow_maps ADD COLUMN uses TEXT CHECK (uses IS NULL OR json_valid(uses));
ALTER TABLE ow_maps ADD COLUMN location TEXT;
ALTER TABLE ow_maps ADD COLUMN country_code TEXT;
ALTER TABLE ow_maps ADD COLUMN screenshot_url TEXT;

-- Every mode a map is played in; ow_maps.mode_id stays its main one.
CREATE TABLE ow_map_modes (
  map_id TEXT NOT NULL REFERENCES ow_maps (id) ON DELETE CASCADE,
  mode_id TEXT NOT NULL REFERENCES ow_game_modes (id),
  PRIMARY KEY (map_id, mode_id)
) WITHOUT ROWID;
INSERT INTO ow_map_modes (map_id, mode_id) SELECT id, mode_id FROM ow_maps;

ALTER TABLE ow_game_modes ADD COLUMN description TEXT;
ALTER TABLE ow_game_modes ADD COLUMN icon_url TEXT;
ALTER TABLE ow_game_modes ADD COLUMN screenshot_url TEXT;

-- What OverFast says about a role. Apart from entity_groups, which any game uses.
CREATE TABLE ow_role_facts (
  group_id TEXT PRIMARY KEY REFERENCES entity_groups (id) ON DELETE CASCADE,
  description TEXT,
  icon_url TEXT
);

-- When each OverFast list was last read, and why the latest try failed.
CREATE TABLE ow_catalog_sync (
  kind TEXT PRIMARY KEY CHECK (kind IN ('roles', 'heroes', 'maps')),
  entries INTEGER NOT NULL DEFAULT 0,
  synced_at TEXT,
  error TEXT
);

-- Emerald (August 2026) goes between Platinum and Diamond. Two steps, because
-- ordinal is unique.
UPDATE ow_ranks SET ordinal = ordinal + 100 WHERE ordinal >= 5;
UPDATE ow_ranks SET ordinal = ordinal - 99 WHERE ordinal > 100;
INSERT INTO ow_ranks (id, slug, name, ordinal) VALUES ('0000000000EMERA1DRANK00091', 'emerald', 'Emerald', 5);

-- Blizzard's pages, and so OverFast, call Champion "ultimate". Players never
-- see that name, so what was saved under it becomes champion.
UPDATE rank_snapshots SET rank_tier = 'champion' WHERE rank_tier = 'ultimate';
UPDATE game_accounts
SET profile_json = replace(profile_json, '"division":"ultimate"', '"division":"champion"')
WHERE profile_json LIKE '%"division":"ultimate"%';

-- Hand edits to heroes, maps, modes and powers are remembered too. For a
-- hero, role_id and subrole_id stand for its group memberships.
CREATE TABLE ow_fact_edits_new (
  table_name TEXT NOT NULL CHECK (table_name IN (
    'ow_abilities', 'ow_perks', 'ow_stadium_powers', 'ow_ranks', 'ow_rank_divisions', 'ow_seasons',
    'ow_heroes', 'ow_maps', 'ow_game_modes'
  )),
  row_id TEXT NOT NULL,
  field TEXT NOT NULL,
  edited_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  edited_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (table_name, row_id, field)
) WITHOUT ROWID;
INSERT INTO ow_fact_edits_new (table_name, row_id, field, edited_by, edited_at)
SELECT table_name, row_id, field, edited_by, edited_at FROM ow_fact_edits;
DROP TABLE ow_fact_edits;
ALTER TABLE ow_fact_edits_new RENAME TO ow_fact_edits;

-- Only the "last read" marks: every hero page is read again to fill the new columns.
DELETE FROM ow_kit_sync WHERE hero_id IS NOT NULL;
