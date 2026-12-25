-- The ow_* fact tables are Overwatch's, so their game_id column said nothing
-- (Hayden, 2026-12-24: the core of the site is goals, cues, users and coaching,
-- not game shapes; design in docs/data-model/drop-game-id.md). This migration:
--   1. Adds the one-row view ow_game (the Overwatch games.id), for the few
--      places that still need the id: the entities copy triggers, the
--      "is this an Overwatch match" checks and the compatibility views.
--   2. Rebuilds the 11 fact tables that had game_id (heroes, maps, modes,
--      formats, patches, seasons, ranks, rank divisions, roles, sub-roles,
--      situations) with keys on the game-free columns: (slug), (ordinal), ...
--   3. Drops the same-game guard triggers (they cannot fail any more) and
--      recreates the entities copy triggers with ow_game as the game.
--   4. Gives the compatibility views heroes, maps, game_modes, game_formats and
--      game_patches a constant game_id column, so readers keep working.
--   5. Drops ow_game_positions (0 rows, never written) and its view.
-- How it stays safe, with or without a surrounding transaction (0071 pattern):
--   * Every fact table and every table that points at one is copied to a _s_
--     stash, emptied children first, and the rebuilt tables are dropped and
--     recreated empty (no foreign key is ever violated, so nothing depends on
--     defer_foreign_keys). Rows go back parents first with their ids unchanged.
--   * The triggers that copy ow_* rows into entities (and delete them again)
--     are dropped BEFORE any row is emptied, so emptying a table cannot delete
--     an entities row, and entity_parent / entity_group_members / item_scope /
--     match_picks cannot lose a row to a cascade. They are recreated only after
--     the rows are back.
--   * entities, entity_parent, entity_group_members, item_scope, match_picks and
--     every fact table are counted before and after, and every fact id is
--     checked, before the migration ends.
--
-- Rolling back needs D1 Time Travel.

-- 0. Before-counts and the id of every fact row.
CREATE TABLE _pre (k TEXT PRIMARY KEY, n INTEGER NOT NULL);
INSERT INTO _pre (k, n) VALUES
  ('entities', (SELECT COUNT(*) FROM entities)),
  ('entity_parent', (SELECT COUNT(*) FROM entity_parent)),
  ('entity_group_members', (SELECT COUNT(*) FROM entity_group_members)),
  ('item_scope', (SELECT COUNT(*) FROM item_scope)),
  ('match_picks', (SELECT COUNT(*) FROM match_picks)),
  ('ow_matches', (SELECT COUNT(*) FROM ow_matches)),
  ('ow_hero_roles', (SELECT COUNT(*) FROM ow_hero_roles)),
  ('ow_abilities', (SELECT COUNT(*) FROM ow_abilities)),
  ('ow_perks', (SELECT COUNT(*) FROM ow_perks)),
  ('ow_map_parts', (SELECT COUNT(*) FROM ow_map_parts)),
  ('ow_heroes', (SELECT COUNT(*) FROM ow_heroes)),
  ('ow_maps', (SELECT COUNT(*) FROM ow_maps)),
  ('ow_game_modes', (SELECT COUNT(*) FROM ow_game_modes)),
  ('ow_game_formats', (SELECT COUNT(*) FROM ow_game_formats)),
  ('ow_game_patches', (SELECT COUNT(*) FROM ow_game_patches)),
  ('ow_seasons', (SELECT COUNT(*) FROM ow_seasons)),
  ('ow_ranks', (SELECT COUNT(*) FROM ow_ranks)),
  ('ow_rank_divisions', (SELECT COUNT(*) FROM ow_rank_divisions)),
  ('ow_roles', (SELECT COUNT(*) FROM ow_roles)),
  ('ow_subroles', (SELECT COUNT(*) FROM ow_subroles)),
  ('ow_situations', (SELECT COUNT(*) FROM ow_situations));
CREATE TABLE _ids (t TEXT NOT NULL, id TEXT NOT NULL);
INSERT INTO _ids (t, id) SELECT 'ow_heroes', id FROM ow_heroes;
INSERT INTO _ids (t, id) SELECT 'ow_maps', id FROM ow_maps;
INSERT INTO _ids (t, id) SELECT 'ow_game_modes', id FROM ow_game_modes;
INSERT INTO _ids (t, id) SELECT 'ow_game_formats', id FROM ow_game_formats;
INSERT INTO _ids (t, id) SELECT 'ow_game_patches', id FROM ow_game_patches;
INSERT INTO _ids (t, id) SELECT 'ow_seasons', id FROM ow_seasons;
INSERT INTO _ids (t, id) SELECT 'ow_ranks', id FROM ow_ranks;
INSERT INTO _ids (t, id) SELECT 'ow_roles', id FROM ow_roles;
INSERT INTO _ids (t, id) SELECT 'ow_subroles', id FROM ow_subroles;
INSERT INTO _ids (t, id) SELECT 'ow_situations', id FROM ow_situations;
INSERT INTO _ids (t, id) SELECT 'ow_rank_divisions', CAST(division AS TEXT) FROM ow_rank_divisions;

-- 1. The Overwatch game id, for what still needs it.
CREATE VIEW ow_game AS SELECT id FROM games WHERE slug = 'ow2';

-- 2. Triggers first (see above), then the views that read the tables.
DROP TRIGGER ow_subroles_game_ins;
DROP TRIGGER ow_hero_roles_game_ins;
DROP TRIGGER ow_hero_roles_game_upd;
DROP TRIGGER ow_heroes_entity_ins;
DROP TRIGGER ow_heroes_entity_upd;
DROP TRIGGER ow_heroes_entity_del;
DROP TRIGGER ow_heroes_kit_entity_upd;
DROP TRIGGER ow_maps_entity_ins;
DROP TRIGGER ow_maps_entity_upd;
DROP TRIGGER ow_maps_entity_del;
DROP TRIGGER ow_map_parts_entity_ins;
DROP TRIGGER ow_map_parts_entity_upd;
DROP TRIGGER ow_map_parts_entity_del;
DROP TRIGGER ow_roles_entity_ins;
DROP TRIGGER ow_roles_entity_upd;
DROP TRIGGER ow_roles_entity_del;
DROP TRIGGER ow_subroles_entity_ins;
DROP TRIGGER ow_subroles_entity_upd;
DROP TRIGGER ow_subroles_entity_del;
DROP TRIGGER ow_matches_game_ins;
DROP TRIGGER ow_matches_game_upd;
DROP TRIGGER ow_abilities_entity_ins;
DROP TRIGGER ow_abilities_entity_upd;
DROP TRIGGER ow_abilities_entity_del;
DROP TRIGGER ow_perks_entity_ins;
DROP TRIGGER ow_perks_entity_upd;
DROP TRIGGER ow_perks_entity_del;
DROP TRIGGER ow_game_patches_season_ins;
DROP TRIGGER ow_game_patches_season_upd;
DROP TRIGGER ow_situations_entity_ins;
DROP TRIGGER ow_situations_entity_upd;
DROP TRIGGER ow_situations_entity_del;
DROP TRIGGER ow_pick_situations_game_ins;
DROP VIEW heroes;
DROP VIEW maps;
DROP VIEW game_modes;
DROP VIEW game_formats;
DROP VIEW game_patches;
DROP VIEW game_positions;
DROP VIEW hero_groups;
DROP VIEW scope_refs;
DROP VIEW ow_rank_ladder;
DROP VIEW ow_part_order;

-- 3. Stash every fact table and every table pointing at one, then empty them
-- children first. The triggers are gone, so nothing else changes.
CREATE TABLE _s_ow_game_modes AS SELECT * FROM ow_game_modes; -- noqa: AM04
CREATE TABLE _s_ow_game_formats AS SELECT * FROM ow_game_formats; -- noqa: AM04
CREATE TABLE _s_ow_seasons AS SELECT * FROM ow_seasons; -- noqa: AM04
CREATE TABLE _s_ow_game_patches AS SELECT * FROM ow_game_patches; -- noqa: AM04
CREATE TABLE _s_ow_ranks AS SELECT * FROM ow_ranks; -- noqa: AM04
CREATE TABLE _s_ow_rank_divisions AS SELECT * FROM ow_rank_divisions; -- noqa: AM04
CREATE TABLE _s_ow_roles AS SELECT * FROM ow_roles; -- noqa: AM04
CREATE TABLE _s_ow_subroles AS SELECT * FROM ow_subroles; -- noqa: AM04
CREATE TABLE _s_ow_situations AS SELECT * FROM ow_situations; -- noqa: AM04
CREATE TABLE _s_ow_maps AS SELECT * FROM ow_maps; -- noqa: AM04
CREATE TABLE _s_ow_heroes AS SELECT * FROM ow_heroes; -- noqa: AM04
CREATE TABLE _s_ow_map_parts AS SELECT * FROM ow_map_parts; -- noqa: AM04
CREATE TABLE _s_ow_hero_roles AS SELECT * FROM ow_hero_roles; -- noqa: AM04
CREATE TABLE _s_ow_abilities AS SELECT * FROM ow_abilities; -- noqa: AM04
CREATE TABLE _s_ow_perks AS SELECT * FROM ow_perks; -- noqa: AM04
CREATE TABLE _s_ow_kit_sync AS SELECT * FROM ow_kit_sync; -- noqa: AM04
CREATE TABLE _s_ow_matches AS SELECT * FROM ow_matches; -- noqa: AM04
CREATE TABLE _s_ow_map_group_modes AS SELECT * FROM ow_map_group_modes; -- noqa: AM04
CREATE TABLE _s_ow_pick_situations AS SELECT * FROM ow_pick_situations; -- noqa: AM04
CREATE TABLE _s_ow_match_parts AS SELECT * FROM ow_match_parts; -- noqa: AM04
CREATE TABLE _s_ow_pick_parts AS SELECT * FROM ow_pick_parts; -- noqa: AM04

DELETE FROM ow_pick_parts;
DELETE FROM ow_match_parts;
DELETE FROM ow_pick_situations;
DELETE FROM ow_map_group_modes;
DELETE FROM ow_matches;
DELETE FROM ow_kit_sync;
DELETE FROM ow_perks;
DELETE FROM ow_abilities;
DELETE FROM ow_hero_roles;
DELETE FROM ow_map_parts;
DELETE FROM ow_heroes;
DELETE FROM ow_maps;
DELETE FROM ow_situations;
DELETE FROM ow_subroles;
DELETE FROM ow_roles;
DELETE FROM ow_rank_divisions;
DELETE FROM ow_ranks;
DELETE FROM ow_game_patches;
DELETE FROM ow_seasons;
DELETE FROM ow_game_formats;
DELETE FROM ow_game_modes;

-- Rebuild the 11 fact tables without game_id (all empty, so no key is violated).
DROP TABLE ow_game_modes;
CREATE TABLE ow_game_modes (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  art_key TEXT
);
DROP TABLE ow_game_formats;
CREATE TABLE ow_game_formats (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  team_size INTEGER CHECK (team_size >= 1),
  queue TEXT CHECK (queue IN ('role', 'open'))
);
DROP TABLE ow_seasons;
CREATE TABLE ow_seasons (
  id TEXT PRIMARY KEY,
  era TEXT NOT NULL CHECK (length(era) BETWEEN 1 AND 12),
  number INTEGER NOT NULL CHECK (number >= 1),
  seq INTEGER NOT NULL CHECK (seq >= 1),
  name TEXT,
  starts_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (era, number),
  UNIQUE (seq)
);
CREATE INDEX ow_seasons_starts ON ow_seasons (starts_at);
DROP TABLE ow_game_patches;
CREATE TABLE ow_game_patches (
  id TEXT PRIMARY KEY,
  released_at TEXT NOT NULL,
  version TEXT,
  wipes_replays INTEGER NOT NULL DEFAULT 0 CHECK (wipes_replays IN (0, 1)),
  source_url TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  title TEXT,
  confirmed INTEGER NOT NULL DEFAULT 1 CHECK (confirmed IN (0, 1)),
  replay_note TEXT,
  season_id TEXT REFERENCES ow_seasons (id)
);
CREATE INDEX game_patches_released_idx ON ow_game_patches (released_at);
CREATE UNIQUE INDEX game_patches_version_idx ON ow_game_patches (version);
CREATE INDEX ow_game_patches_season ON ow_game_patches (season_id);
DROP TABLE ow_ranks;
CREATE TABLE ow_ranks (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  ordinal INTEGER NOT NULL UNIQUE CHECK (ordinal >= 1),
  icon_url TEXT,
  icon_seen_at TEXT
);
DROP TABLE ow_rank_divisions;
CREATE TABLE ow_rank_divisions (
  division INTEGER PRIMARY KEY CHECK (division BETWEEN 1 AND 9),
  icon_url TEXT,
  icon_seen_at TEXT
);
DROP TABLE ow_roles;
CREATE TABLE ow_roles (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);
DROP TABLE ow_subroles;
CREATE TABLE ow_subroles (
  id TEXT PRIMARY KEY,
  role_id TEXT NOT NULL REFERENCES ow_roles (id),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);
DROP TABLE ow_situations;
CREATE TABLE ow_situations (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('side', 'swap')),
  ordinal INTEGER NOT NULL DEFAULT 0
);
DROP TABLE ow_maps;
CREATE TABLE ow_maps (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  mode_id TEXT NOT NULL REFERENCES ow_game_modes (id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  aliases TEXT,
  art_key TEXT
);
DROP TABLE ow_heroes;
CREATE TABLE ow_heroes (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  aliases TEXT,
  art_key TEXT
);

-- Put the rows back, parents first, ids unchanged.
INSERT INTO ow_game_modes (id, slug, name, art_key) SELECT id, slug, name, art_key FROM _s_ow_game_modes;
INSERT INTO ow_game_formats (id, slug, name, team_size, queue) SELECT id, slug, name, team_size, queue FROM _s_ow_game_formats;
INSERT INTO ow_seasons (id, era, number, seq, name, starts_at, created_at) SELECT id, era, number, seq, name, starts_at, created_at FROM _s_ow_seasons;
INSERT INTO ow_game_patches (id, released_at, version, wipes_replays, source_url, created_at, title, confirmed, replay_note, season_id) SELECT id, released_at, version, wipes_replays, source_url, created_at, title, confirmed, replay_note, season_id FROM _s_ow_game_patches;
INSERT INTO ow_ranks (id, slug, name, ordinal, icon_url, icon_seen_at) SELECT id, slug, name, ordinal, icon_url, icon_seen_at FROM _s_ow_ranks;
INSERT INTO ow_rank_divisions (division, icon_url, icon_seen_at) SELECT division, icon_url, icon_seen_at FROM _s_ow_rank_divisions;
INSERT INTO ow_roles (id, slug, name) SELECT id, slug, name FROM _s_ow_roles;
INSERT INTO ow_subroles (id, role_id, slug, name) SELECT id, role_id, slug, name FROM _s_ow_subroles;
INSERT INTO ow_situations (id, slug, name, kind, ordinal) SELECT id, slug, name, kind, ordinal FROM _s_ow_situations;
INSERT INTO ow_maps (id, slug, name, mode_id, created_at, aliases, art_key) SELECT id, slug, name, mode_id, created_at, aliases, art_key FROM _s_ow_maps;
INSERT INTO ow_heroes (id, slug, name, created_at, aliases, art_key) SELECT id, slug, name, created_at, aliases, art_key FROM _s_ow_heroes;
INSERT INTO ow_map_parts SELECT * FROM _s_ow_map_parts; -- noqa: AM04
INSERT INTO ow_hero_roles SELECT * FROM _s_ow_hero_roles; -- noqa: AM04
INSERT INTO ow_abilities SELECT * FROM _s_ow_abilities; -- noqa: AM04
INSERT INTO ow_perks SELECT * FROM _s_ow_perks; -- noqa: AM04
INSERT INTO ow_kit_sync SELECT * FROM _s_ow_kit_sync; -- noqa: AM04
INSERT INTO ow_matches SELECT * FROM _s_ow_matches; -- noqa: AM04
INSERT INTO ow_map_group_modes SELECT * FROM _s_ow_map_group_modes; -- noqa: AM04
INSERT INTO ow_pick_situations SELECT * FROM _s_ow_pick_situations; -- noqa: AM04
INSERT INTO ow_match_parts SELECT * FROM _s_ow_match_parts; -- noqa: AM04
INSERT INTO ow_pick_parts SELECT * FROM _s_ow_pick_parts; -- noqa: AM04

DROP TABLE _s_ow_game_modes;
DROP TABLE _s_ow_game_formats;
DROP TABLE _s_ow_seasons;
DROP TABLE _s_ow_game_patches;
DROP TABLE _s_ow_ranks;
DROP TABLE _s_ow_rank_divisions;
DROP TABLE _s_ow_roles;
DROP TABLE _s_ow_subroles;
DROP TABLE _s_ow_situations;
DROP TABLE _s_ow_maps;
DROP TABLE _s_ow_heroes;
DROP TABLE _s_ow_map_parts;
DROP TABLE _s_ow_hero_roles;
DROP TABLE _s_ow_abilities;
DROP TABLE _s_ow_perks;
DROP TABLE _s_ow_kit_sync;
DROP TABLE _s_ow_matches;
DROP TABLE _s_ow_map_group_modes;
DROP TABLE _s_ow_pick_situations;
DROP TABLE _s_ow_match_parts;
DROP TABLE _s_ow_pick_parts;

DROP TABLE ow_game_positions;

-- 4. Triggers. The entities rows already exist (same ids); these keep them in
-- step from now on, with the Overwatch game id from ow_game.
CREATE TRIGGER ow_heroes_entity_ins AFTER INSERT ON ow_heroes
BEGIN
  INSERT INTO entities (id, game_id, kind, slug, name) VALUES (NEW.id, (SELECT g.id FROM ow_game AS g), 'hero', NEW.slug, NEW.name);
END;
CREATE TRIGGER ow_heroes_entity_upd AFTER UPDATE OF slug, name ON ow_heroes
BEGIN
  UPDATE entities SET slug = NEW.slug, name = NEW.name WHERE id = NEW.id;
END;
CREATE TRIGGER ow_heroes_entity_del AFTER DELETE ON ow_heroes
BEGIN
  DELETE FROM entities WHERE id = OLD.id;
END;
CREATE TRIGGER ow_heroes_kit_entity_upd AFTER UPDATE OF slug ON ow_heroes
BEGIN
  UPDATE entities SET slug = NEW.slug || '/' || substr(slug, instr(slug, '/') + 1)
  WHERE id IN (SELECT id FROM ow_abilities WHERE hero_id = NEW.id UNION ALL SELECT id FROM ow_perks WHERE hero_id = NEW.id);
END;

CREATE TRIGGER ow_maps_entity_ins AFTER INSERT ON ow_maps
BEGIN
  INSERT INTO entities (id, game_id, kind, slug, name) VALUES (NEW.id, (SELECT g.id FROM ow_game AS g), 'map', NEW.slug, NEW.name);
END;
CREATE TRIGGER ow_maps_entity_upd AFTER UPDATE OF slug, name ON ow_maps
BEGIN
  UPDATE entities SET slug = NEW.slug, name = NEW.name WHERE id = NEW.id;
  UPDATE entities SET slug = NEW.slug || '/' || substr(slug, instr(slug, '/') + 1)
  WHERE id IN (SELECT id FROM ow_map_parts WHERE map_id = NEW.id);
END;
CREATE TRIGGER ow_maps_entity_del AFTER DELETE ON ow_maps
BEGIN
  DELETE FROM entities WHERE id = OLD.id;
END;

CREATE TRIGGER ow_map_parts_entity_ins AFTER INSERT ON ow_map_parts
BEGIN
  INSERT INTO entities (id, game_id, kind, slug, name)
  SELECT NEW.id, (SELECT g.id FROM ow_game AS g), 'part', m.slug || '/' || NEW.slug, NEW.label FROM ow_maps AS m WHERE m.id = NEW.map_id;
  INSERT INTO entity_parent (entity_id, parent_id) VALUES (NEW.id, NEW.map_id);
END;
CREATE TRIGGER ow_map_parts_entity_upd AFTER UPDATE OF slug, label ON ow_map_parts
BEGIN
  UPDATE entities
  SET slug = (SELECT m.slug FROM ow_maps AS m WHERE m.id = NEW.map_id) || '/' || NEW.slug, name = NEW.label
  WHERE id = NEW.id;
END;
CREATE TRIGGER ow_map_parts_entity_del AFTER DELETE ON ow_map_parts
BEGIN
  DELETE FROM entities WHERE id = OLD.id;
END;

CREATE TRIGGER ow_roles_entity_ins AFTER INSERT ON ow_roles
BEGIN
  INSERT INTO entities (id, game_id, kind, slug, name) VALUES (NEW.id, (SELECT g.id FROM ow_game AS g), 'role', NEW.slug, NEW.name);
END;
CREATE TRIGGER ow_roles_entity_upd AFTER UPDATE OF slug, name ON ow_roles
BEGIN
  UPDATE entities SET slug = NEW.slug, name = NEW.name WHERE id = NEW.id;
END;
CREATE TRIGGER ow_roles_entity_del AFTER DELETE ON ow_roles
BEGIN
  DELETE FROM entities WHERE id = OLD.id;
END;

CREATE TRIGGER ow_subroles_entity_ins AFTER INSERT ON ow_subroles
BEGIN
  INSERT INTO entities (id, game_id, kind, slug, name) VALUES (NEW.id, (SELECT g.id FROM ow_game AS g), 'subrole', NEW.slug, NEW.name);
END;
CREATE TRIGGER ow_subroles_entity_upd AFTER UPDATE OF slug, name ON ow_subroles
BEGIN
  UPDATE entities SET slug = NEW.slug, name = NEW.name WHERE id = NEW.id;
END;
CREATE TRIGGER ow_subroles_entity_del AFTER DELETE ON ow_subroles
BEGIN
  DELETE FROM entities WHERE id = OLD.id;
END;

CREATE TRIGGER ow_situations_entity_ins AFTER INSERT ON ow_situations
BEGIN
  INSERT INTO entities (id, game_id, kind, slug, name) VALUES (NEW.id, (SELECT g.id FROM ow_game AS g), 'situation', NEW.slug, NEW.name);
END;
CREATE TRIGGER ow_situations_entity_upd AFTER UPDATE OF slug, name ON ow_situations
BEGIN
  UPDATE entities SET slug = NEW.slug, name = NEW.name WHERE id = NEW.id;
END;
CREATE TRIGGER ow_situations_entity_del AFTER DELETE ON ow_situations
BEGIN
  DELETE FROM entities WHERE id = OLD.id;
END;

CREATE TRIGGER ow_abilities_entity_ins AFTER INSERT ON ow_abilities
BEGIN
  INSERT INTO entities (id, game_id, kind, slug, name)
  SELECT NEW.id, (SELECT g.id FROM ow_game AS g), 'ability', h.slug || '/' || NEW.slug, NEW.name FROM ow_heroes AS h WHERE h.id = NEW.hero_id;
  INSERT INTO entity_parent (entity_id, parent_id) VALUES (NEW.id, NEW.hero_id);
END;
CREATE TRIGGER ow_abilities_entity_upd AFTER UPDATE OF slug, name ON ow_abilities
BEGIN
  UPDATE entities
  SET slug = (SELECT h.slug FROM ow_heroes AS h WHERE h.id = NEW.hero_id) || '/' || NEW.slug, name = NEW.name
  WHERE id = NEW.id;
END;
CREATE TRIGGER ow_abilities_entity_del AFTER DELETE ON ow_abilities
BEGIN
  DELETE FROM entities WHERE id = OLD.id;
END;
CREATE TRIGGER ow_perks_entity_ins AFTER INSERT ON ow_perks
BEGIN
  INSERT INTO entities (id, game_id, kind, slug, name)
  SELECT NEW.id, (SELECT g.id FROM ow_game AS g), 'perk', h.slug || '/' || NEW.slug, NEW.name FROM ow_heroes AS h WHERE h.id = NEW.hero_id;
  INSERT INTO entity_parent (entity_id, parent_id) VALUES (NEW.id, NEW.hero_id);
END;
CREATE TRIGGER ow_perks_entity_upd AFTER UPDATE OF slug, name ON ow_perks
BEGIN
  UPDATE entities
  SET slug = (SELECT h.slug FROM ow_heroes AS h WHERE h.id = NEW.hero_id) || '/' || NEW.slug, name = NEW.name
  WHERE id = NEW.id;
END;
CREATE TRIGGER ow_perks_entity_del AFTER DELETE ON ow_perks
BEGIN
  DELETE FROM entities WHERE id = OLD.id;
END;

-- What is left of the same-game guards: the sub-role belongs to the role, and
-- an Overwatch row belongs to an Overwatch match.
CREATE TRIGGER ow_hero_roles_subrole_ins BEFORE INSERT ON ow_hero_roles
WHEN NEW.subrole_id IS NOT NULL AND (SELECT role_id FROM ow_subroles WHERE id = NEW.subrole_id) IS NOT NEW.role_id
BEGIN
  SELECT RAISE(ABORT, 'ow_hero_roles: the sub-role must belong to the role');
END;
CREATE TRIGGER ow_hero_roles_subrole_upd BEFORE UPDATE ON ow_hero_roles
WHEN NEW.subrole_id IS NOT NULL AND (SELECT role_id FROM ow_subroles WHERE id = NEW.subrole_id) IS NOT NEW.role_id
BEGIN
  SELECT RAISE(ABORT, 'ow_hero_roles: the sub-role must belong to the role');
END;
CREATE TRIGGER ow_matches_game_ins BEFORE INSERT ON ow_matches
FOR EACH ROW WHEN (SELECT game_id FROM matches WHERE id = NEW.match_id) IS NOT (SELECT g.id FROM ow_game AS g)
BEGIN
  SELECT RAISE(ABORT, 'ow_matches: the match is not an Overwatch match');
END;
CREATE TRIGGER ow_matches_game_upd BEFORE UPDATE OF match_id ON ow_matches
FOR EACH ROW WHEN (SELECT game_id FROM matches WHERE id = NEW.match_id) IS NOT (SELECT g.id FROM ow_game AS g)
BEGIN
  SELECT RAISE(ABORT, 'ow_matches: the match is not an Overwatch match');
END;
CREATE TRIGGER ow_pick_situations_game_ins BEFORE INSERT ON ow_pick_situations
FOR EACH ROW WHEN (SELECT m.game_id FROM match_picks AS p INNER JOIN matches AS m ON m.id = p.match_id WHERE p.id = NEW.pick_id) IS NOT (SELECT g.id FROM ow_game AS g)
BEGIN
  SELECT RAISE(ABORT, 'ow_pick_situations: the pick is not of an Overwatch match');
END;

-- 5. Views. The old names keep a game_id column (the constant) for readers.
CREATE VIEW heroes AS SELECT t.*, (SELECT g.id FROM ow_game AS g) AS game_id FROM ow_heroes AS t; -- noqa: AM04
CREATE VIEW maps AS SELECT t.*, (SELECT g.id FROM ow_game AS g) AS game_id FROM ow_maps AS t; -- noqa: AM04
CREATE VIEW game_modes AS SELECT t.*, (SELECT g.id FROM ow_game AS g) AS game_id FROM ow_game_modes AS t; -- noqa: AM04
CREATE VIEW game_formats AS SELECT t.*, (SELECT g.id FROM ow_game AS g) AS game_id FROM ow_game_formats AS t; -- noqa: AM04
CREATE VIEW game_patches AS SELECT t.*, (SELECT g.id FROM ow_game AS g) AS game_id FROM ow_game_patches AS t; -- noqa: AM04

CREATE VIEW hero_groups AS
SELECT id, owner_id, game_id, kind, name, archived_at, created_at, updated_at
FROM entity_groups WHERE member_kind = 'hero'
UNION ALL
SELECT id, NULL, (SELECT g.id FROM ow_game AS g), 'role', name, NULL, '1970-01-01T00:00:00Z', '1970-01-01T00:00:00Z'
FROM ow_roles
UNION ALL
SELECT id, NULL, (SELECT g.id FROM ow_game AS g), 'subrole', name, NULL, '1970-01-01T00:00:00Z', '1970-01-01T00:00:00Z'
FROM ow_subroles;

CREATE VIEW scope_refs AS
SELECT id, (SELECT g.id FROM ow_game AS g) AS game_id, 'hero' AS kind FROM ow_heroes
UNION ALL
SELECT id, game_id, 'group' AS kind FROM hero_groups;

CREATE VIEW ow_rank_ladder AS
SELECT
  r.slug AS rank_slug,
  r.name AS rank_name,
  d.division,
  r.icon_url AS rank_icon_url,
  d.icon_url AS division_icon_url,
  (r.ordinal - 1) * (SELECT max(x.division) FROM ow_rank_divisions AS x)
    + (SELECT max(x.division) FROM ow_rank_divisions AS x) - d.division + 1 AS ordinal
FROM ow_ranks AS r CROSS JOIN ow_rank_divisions AS d;

CREATE VIEW ow_part_order AS
SELECT id, ordinal, 'stage' AS dim FROM ow_map_parts
UNION ALL
SELECT id, ordinal + 100 AS ordinal, kind AS dim FROM ow_situations;

-- 6. Stop here if anything did not come across: same counts as before, and
-- every fact id still there. A failed insert into _check aborts the migration.
CREATE TABLE _post (k TEXT PRIMARY KEY, n INTEGER NOT NULL);
INSERT INTO _post (k, n) SELECT 'entities', COUNT(*) FROM entities;
INSERT INTO _post (k, n) SELECT 'entity_parent', COUNT(*) FROM entity_parent;
INSERT INTO _post (k, n) SELECT 'entity_group_members', COUNT(*) FROM entity_group_members;
INSERT INTO _post (k, n) SELECT 'item_scope', COUNT(*) FROM item_scope;
INSERT INTO _post (k, n) SELECT 'match_picks', COUNT(*) FROM match_picks;
INSERT INTO _post (k, n) SELECT 'ow_matches', COUNT(*) FROM ow_matches;
INSERT INTO _post (k, n) SELECT 'ow_hero_roles', COUNT(*) FROM ow_hero_roles;
INSERT INTO _post (k, n) SELECT 'ow_abilities', COUNT(*) FROM ow_abilities;
INSERT INTO _post (k, n) SELECT 'ow_perks', COUNT(*) FROM ow_perks;
INSERT INTO _post (k, n) SELECT 'ow_map_parts', COUNT(*) FROM ow_map_parts;
INSERT INTO _post (k, n) SELECT 'ow_heroes', COUNT(*) FROM ow_heroes;
INSERT INTO _post (k, n) SELECT 'ow_maps', COUNT(*) FROM ow_maps;
INSERT INTO _post (k, n) SELECT 'ow_game_modes', COUNT(*) FROM ow_game_modes;
INSERT INTO _post (k, n) SELECT 'ow_game_formats', COUNT(*) FROM ow_game_formats;
INSERT INTO _post (k, n) SELECT 'ow_game_patches', COUNT(*) FROM ow_game_patches;
INSERT INTO _post (k, n) SELECT 'ow_seasons', COUNT(*) FROM ow_seasons;
INSERT INTO _post (k, n) SELECT 'ow_ranks', COUNT(*) FROM ow_ranks;
INSERT INTO _post (k, n) SELECT 'ow_rank_divisions', COUNT(*) FROM ow_rank_divisions;
INSERT INTO _post (k, n) SELECT 'ow_roles', COUNT(*) FROM ow_roles;
INSERT INTO _post (k, n) SELECT 'ow_subroles', COUNT(*) FROM ow_subroles;
INSERT INTO _post (k, n) SELECT 'ow_situations', COUNT(*) FROM ow_situations;
CREATE TABLE _now (t TEXT NOT NULL, id TEXT NOT NULL);
INSERT INTO _now (t, id) SELECT 'ow_heroes', id FROM ow_heroes;
INSERT INTO _now (t, id) SELECT 'ow_maps', id FROM ow_maps;
INSERT INTO _now (t, id) SELECT 'ow_game_modes', id FROM ow_game_modes;
INSERT INTO _now (t, id) SELECT 'ow_game_formats', id FROM ow_game_formats;
INSERT INTO _now (t, id) SELECT 'ow_game_patches', id FROM ow_game_patches;
INSERT INTO _now (t, id) SELECT 'ow_seasons', id FROM ow_seasons;
INSERT INTO _now (t, id) SELECT 'ow_ranks', id FROM ow_ranks;
INSERT INTO _now (t, id) SELECT 'ow_roles', id FROM ow_roles;
INSERT INTO _now (t, id) SELECT 'ow_subroles', id FROM ow_subroles;
INSERT INTO _now (t, id) SELECT 'ow_situations', id FROM ow_situations;
INSERT INTO _now (t, id) SELECT 'ow_rank_divisions', CAST(division AS TEXT) FROM ow_rank_divisions;
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok)
SELECT CASE WHEN
      (SELECT COUNT(*) FROM _pre) = (SELECT COUNT(*) FROM _post)
  AND NOT EXISTS (SELECT 1 FROM _pre AS a INNER JOIN _post AS b ON b.k = a.k WHERE a.n IS NOT b.n)
  AND NOT EXISTS (SELECT 1 FROM _ids AS i WHERE NOT EXISTS (SELECT 1 FROM _now AS n WHERE n.t = i.t AND n.id = i.id))
  THEN 1 END;
DROP TABLE _check;
DROP TABLE _pre;
DROP TABLE _post;
DROP TABLE _ids;
DROP TABLE _now;
