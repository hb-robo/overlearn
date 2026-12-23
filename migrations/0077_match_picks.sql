-- match_picks: one table for everything a match recorded about what was played
-- (multi-game step 4b, Hayden 2026-12-23; design in docs/data-model/multi-game-direction.md).
--
--   match_heroes      -> match_picks, slot 'me'      (ids kept, so focus counts map straight over)
--   match_others      -> match_picks, slot 'ally' / 'enemy'
--   ow_matches.map_id -> match_picks, slot 'map'     (one new pick per match, id 'map-<match id>')
--   match_hero_parts  -> ow_pick_parts               (the map segment a pick was played on;
--   match_others.part_id                              the goal-credit split rule reads it)
--   goal_counts       rebuilt: match_hero_id -> pick_id, hero_id -> entity_id
--
-- match_heroes, match_others and match_hero_parts become read-only views with
-- the columns they always had, so readers keep working; writers (matches.js,
-- the importer) write picks. ow_matches loses map_id (it is a pick now) and
-- ow_match_log derives map_id from the map pick.
--
-- match_heroes.position_id was never written by any code. The migration stops
-- if a row has one, rather than dropping it.
--
-- Order matters. Dropping a parent table deletes the rows of its children even
-- with deferred foreign keys, so goal_counts (a child of match_heroes) is
-- stashed and rebuilt before match_heroes is dropped. Every table is copied, and
-- every row and value is compared against the _stash_ copies, before those are
-- dropped; if a check fails the migration stops with the stash tables intact.
-- The new tables' triggers are created after the copy, as in 0076, so a spot
-- check that names a hero an edited game no longer lists (allowed before) still
-- comes across.
--
-- Rolling back: a code-only revert breaks, because the three old tables are
-- gone. Take a D1 Time Travel bookmark before this deploys.

-- 0. Stop before touching anything if a hero row has a position.
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok) SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM match_heroes WHERE position_id IS NOT NULL) THEN 1 END;
DROP TABLE _check;

PRAGMA defer_foreign_keys = true;
DROP TABLE IF EXISTS _stash_match_heroes;
DROP TABLE IF EXISTS _stash_match_others;
DROP TABLE IF EXISTS _stash_match_hero_parts;
DROP TABLE IF EXISTS _stash_goal_counts;
DROP TABLE IF EXISTS _stash_ow_matches;

CREATE TABLE _stash_match_heroes AS SELECT * FROM match_heroes; -- noqa: AM04
CREATE TABLE _stash_match_others AS SELECT * FROM match_others; -- noqa: AM04
CREATE TABLE _stash_match_hero_parts AS SELECT * FROM match_hero_parts; -- noqa: AM04
CREATE TABLE _stash_goal_counts AS SELECT * FROM goal_counts; -- noqa: AM04
CREATE TABLE _stash_ow_matches AS SELECT * FROM ow_matches; -- noqa: AM04

-- 1. Which kinds of entity a match can record. A scope may name a role or a
--    group; a match records the concrete thing that was played.
ALTER TABLE game_slot_kinds ADD COLUMN concrete INTEGER NOT NULL DEFAULT 0 CHECK (concrete IN (0, 1));
UPDATE game_slot_kinds SET concrete = 1 WHERE kind IN ('hero', 'map');

-- 2. The new tables.
CREATE TABLE match_picks (
  id         TEXT PRIMARY KEY,
  match_id   TEXT NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  slot       TEXT NOT NULL CHECK (length(slot) BETWEEN 1 AND 24),
  entity_id  TEXT NOT NULL REFERENCES entities (id),
  ordinal    INTEGER NOT NULL DEFAULT 0,
  goal_id    TEXT REFERENCES goals (id), -- the goal this pick carried (focus-subject slot only)
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX match_picks_match ON match_picks (match_id, slot, ordinal);
CREATE INDEX match_picks_entity ON match_picks (entity_id);
CREATE INDEX match_picks_goal ON match_picks (goal_id) WHERE goal_id IS NOT NULL;

-- Overwatch only: the map segment(s) a pick was played on.
CREATE TABLE ow_pick_parts (
  pick_id TEXT NOT NULL REFERENCES match_picks (id) ON DELETE CASCADE,
  part_id TEXT NOT NULL REFERENCES ow_map_parts (id),
  PRIMARY KEY (pick_id, part_id)
);
CREATE INDEX ow_pick_parts_part ON ow_pick_parts (part_id);

-- 3. Copy. Map first, then the heroes (ids kept), then allies and enemies.
INSERT INTO match_picks (id, match_id, slot, entity_id, ordinal, created_at)
SELECT 'map-' || o.match_id, o.match_id, 'map', o.map_id, 0, m.created_at
FROM ow_matches o INNER JOIN matches m ON m.id = o.match_id;
INSERT INTO match_picks (id, match_id, slot, entity_id, ordinal, goal_id, created_at)
SELECT id, match_id, 'me', hero_id, ordinal, goal_id, created_at FROM match_heroes;
INSERT INTO match_picks (id, match_id, slot, entity_id, ordinal, created_at)
SELECT id, match_id, side, hero_id, ROW_NUMBER() OVER (PARTITION BY match_id, side ORDER BY created_at, id) - 1, created_at
FROM match_others;
INSERT INTO ow_pick_parts (pick_id, part_id) SELECT match_hero_id, part_id FROM match_hero_parts;
INSERT INTO ow_pick_parts (pick_id, part_id) SELECT id, part_id FROM match_others WHERE part_id IS NOT NULL;

-- 4. goal_counts points at picks. It has no children of its own.
DROP TABLE goal_counts;
CREATE TABLE goal_counts (
  id         TEXT PRIMARY KEY,
  match_id   TEXT NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  pick_id    TEXT REFERENCES match_picks (id) ON DELETE CASCADE, -- focus counts
  entity_id  TEXT REFERENCES entities (id), -- spot checks: the focus entity it was about
  goal_id    TEXT NOT NULL REFERENCES goals (id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('focus', 'check')),
  correct    INTEGER NOT NULL CHECK (correct >= 0),
  total      INTEGER NOT NULL CHECK (total >= 0),
  note       TEXT, -- the only free text in a review; focus counts only
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  CHECK (correct <= total),
  CHECK ((kind = 'focus' AND pick_id IS NOT NULL AND entity_id IS NULL) OR (kind = 'check' AND pick_id IS NULL AND note IS NULL))
);
CREATE UNIQUE INDEX goal_counts_focus ON goal_counts (pick_id) WHERE kind = 'focus';
CREATE UNIQUE INDEX goal_counts_check_entity ON goal_counts (match_id, goal_id, entity_id) WHERE kind = 'check' AND entity_id IS NOT NULL;
CREATE UNIQUE INDEX goal_counts_check_game ON goal_counts (match_id, goal_id) WHERE kind = 'check' AND entity_id IS NULL;
CREATE INDEX goal_counts_goal ON goal_counts (goal_id, kind);
CREATE INDEX goal_counts_match ON goal_counts (match_id);
INSERT INTO goal_counts (id, match_id, pick_id, entity_id, goal_id, kind, correct, total, note, created_at)
SELECT id, match_id, match_hero_id, hero_id, goal_id, kind, correct, total, note, created_at FROM _stash_goal_counts;

-- 5. The old tables go, then ow_matches loses map_id (a childless rebuild).
DROP TABLE match_hero_parts;
DROP TABLE match_heroes;
DROP TABLE match_others;
DROP VIEW ow_match_log;

CREATE TABLE ow_matches_new (
  match_id TEXT PRIMARY KEY REFERENCES matches (id) ON DELETE CASCADE,
  -- Usually the map's mode; separate because arcade modes reuse maps.
  mode_id TEXT NOT NULL REFERENCES ow_game_modes (id),
  format_id TEXT REFERENCES ow_game_formats (id),
  patch_id TEXT REFERENCES ow_game_patches (id),
  competitive INTEGER CHECK (competitive IN (0, 1)),
  stack_size INTEGER CHECK (stack_size >= 1)
);
INSERT INTO ow_matches_new (match_id, mode_id, format_id, patch_id, competitive, stack_size)
SELECT match_id, mode_id, format_id, patch_id, competitive, stack_size FROM _stash_ow_matches;
DROP TABLE ow_matches;
ALTER TABLE ow_matches_new RENAME TO ow_matches;

-- 6. Read-only views, so readers keep their shape.
-- Every old column of matches (the map is the match's map pick).
CREATE VIEW ow_match_log AS
SELECT m.id, m.user_id, m.game_id, m.played_at,
  (SELECT p.entity_id FROM match_picks p WHERE p.match_id = m.id AND p.slot = 'map' ORDER BY p.ordinal LIMIT 1) AS map_id,
  o.mode_id, m.result, m.replay_code, o.patch_id, m.reviewed_at,
  m.created_at, m.updated_at, o.format_id, o.competitive, o.stack_size, m.legacy_note, m.source, m.coming_in_skipped, m.no_lesson
FROM matches m INNER JOIN ow_matches o ON o.match_id = m.id;
-- The three old pick tables as they were (Overwatch's slots).
CREATE VIEW match_heroes AS
SELECT id, match_id, entity_id AS hero_id, goal_id, ordinal, created_at FROM match_picks WHERE slot = 'me';
CREATE VIEW match_others AS
SELECT p.id, p.match_id, p.slot AS side, p.entity_id AS hero_id,
  (SELECT pp.part_id FROM ow_pick_parts pp WHERE pp.pick_id = p.id ORDER BY pp.part_id LIMIT 1) AS part_id, p.created_at
FROM match_picks p WHERE p.slot IN ('ally', 'enemy');
CREATE VIEW match_hero_parts AS
SELECT pp.pick_id AS match_hero_id, pp.part_id
FROM ow_pick_parts pp INNER JOIN match_picks p ON p.id = pp.pick_id WHERE p.slot = 'me';

-- 7. Rules, created after the copy.
-- A pick is an entity of the match's game whose kind the slot takes (and a
-- match records concrete things); only the focus-subject slot carries a goal.
CREATE TRIGGER match_picks_ins BEFORE INSERT ON match_picks
FOR EACH ROW WHEN NOT EXISTS (
  SELECT 1 FROM matches m INNER JOIN entities e ON e.id = NEW.entity_id AND e.game_id = m.game_id
  INNER JOIN game_slot_kinds k ON k.game_id = m.game_id AND k.slot = NEW.slot AND k.kind = e.kind AND k.concrete = 1
  WHERE m.id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'match_picks: the entity is from another game than the match, or its kind is not recorded in that slot');
END;
CREATE TRIGGER match_picks_upd BEFORE UPDATE OF match_id, slot, entity_id ON match_picks
FOR EACH ROW WHEN NOT EXISTS (
  SELECT 1 FROM matches m INNER JOIN entities e ON e.id = NEW.entity_id AND e.game_id = m.game_id
  INNER JOIN game_slot_kinds k ON k.game_id = m.game_id AND k.slot = NEW.slot AND k.kind = e.kind AND k.concrete = 1
  WHERE m.id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'match_picks: the entity is from another game than the match, or its kind is not recorded in that slot');
END;
CREATE TRIGGER match_picks_goal_ins BEFORE INSERT ON match_picks
FOR EACH ROW WHEN NEW.goal_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM matches m INNER JOIN goals g ON g.id = NEW.goal_id AND g.game_id = m.game_id
  INNER JOIN game_slots gs ON gs.game_id = m.game_id AND gs.slot = NEW.slot AND gs.is_focus_subject = 1
  WHERE m.id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'match_picks: the goal is from another game than the match, or the slot is not the focus subject');
END;
CREATE TRIGGER match_picks_goal_upd BEFORE UPDATE OF match_id, slot, goal_id ON match_picks
FOR EACH ROW WHEN NEW.goal_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM matches m INNER JOIN goals g ON g.id = NEW.goal_id AND g.game_id = m.game_id
  INNER JOIN game_slots gs ON gs.game_id = m.game_id AND gs.slot = NEW.slot AND gs.is_focus_subject = 1
  WHERE m.id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'match_picks: the goal is from another game than the match, or the slot is not the focus subject');
END;

-- Overwatch: the part is on the map the match was played on.
CREATE TRIGGER ow_pick_parts_map_ins BEFORE INSERT ON ow_pick_parts
FOR EACH ROW WHEN (SELECT map_id FROM ow_map_parts WHERE id = NEW.part_id) IS NOT
  (SELECT mp.entity_id FROM match_picks p INNER JOIN match_picks mp ON mp.match_id = p.match_id AND mp.slot = 'map' WHERE p.id = NEW.pick_id)
BEGIN
  SELECT RAISE(ABORT, 'ow_pick_parts: the part is not on the map of the match');
END;
CREATE TRIGGER ow_pick_parts_map_upd BEFORE UPDATE ON ow_pick_parts
FOR EACH ROW WHEN (SELECT map_id FROM ow_map_parts WHERE id = NEW.part_id) IS NOT
  (SELECT mp.entity_id FROM match_picks p INNER JOIN match_picks mp ON mp.match_id = p.match_id AND mp.slot = 'map' WHERE p.id = NEW.pick_id)
BEGIN
  SELECT RAISE(ABORT, 'ow_pick_parts: the part is not on the map of the match');
END;

-- ow_matches: the mode, format and patch belong to the match's game (as 0076, minus the map).
CREATE TRIGGER ow_matches_game_ins BEFORE INSERT ON ow_matches
FOR EACH ROW WHEN (SELECT game_id FROM ow_game_modes WHERE id = NEW.mode_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (NEW.format_id IS NOT NULL AND (SELECT game_id FROM ow_game_formats WHERE id = NEW.format_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.patch_id IS NOT NULL AND (SELECT game_id FROM ow_game_patches WHERE id = NEW.patch_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'ow_matches: mode, format or patch is from another game');
END;
CREATE TRIGGER ow_matches_game_upd BEFORE UPDATE OF match_id, mode_id, format_id, patch_id ON ow_matches
FOR EACH ROW WHEN (SELECT game_id FROM ow_game_modes WHERE id = NEW.mode_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (NEW.format_id IS NOT NULL AND (SELECT game_id FROM ow_game_formats WHERE id = NEW.format_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.patch_id IS NOT NULL AND (SELECT game_id FROM ow_game_patches WHERE id = NEW.patch_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'ow_matches: mode, format or patch is from another game');
END;

-- goal_counts: the goal and the match are of one game; a focus count hangs off
-- a focus-subject pick of its own match; a spot check names a focus entity that
-- was played in the match (checked when it is written, not afterwards: editing
-- a game rewrites its picks and leaves spot checks alone).
CREATE TRIGGER goal_counts_game_ins BEFORE INSERT ON goal_counts
FOR EACH ROW WHEN (SELECT game_id FROM goals WHERE id = NEW.goal_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'goal_counts: goal and match are from different games');
END;
CREATE TRIGGER goal_counts_game_upd BEFORE UPDATE OF match_id, goal_id ON goal_counts
FOR EACH ROW WHEN (SELECT game_id FROM goals WHERE id = NEW.goal_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'goal_counts: goal and match are from different games');
END;
CREATE TRIGGER goal_counts_pick_ins BEFORE INSERT ON goal_counts
FOR EACH ROW WHEN (NEW.pick_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM match_picks p INNER JOIN matches m ON m.id = p.match_id
    INNER JOIN game_slots gs ON gs.game_id = m.game_id AND gs.slot = p.slot AND gs.is_focus_subject = 1
    WHERE p.id = NEW.pick_id AND p.match_id = NEW.match_id))
  OR (NEW.entity_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM match_picks p INNER JOIN matches m ON m.id = p.match_id
    INNER JOIN game_slots gs ON gs.game_id = m.game_id AND gs.slot = p.slot AND gs.is_focus_subject = 1
    WHERE p.match_id = NEW.match_id AND p.entity_id = NEW.entity_id))
BEGIN
  SELECT RAISE(ABORT, 'goal_counts: hero was not played in that match');
END;
CREATE TRIGGER goal_counts_pick_upd BEFORE UPDATE OF match_id, pick_id ON goal_counts
FOR EACH ROW WHEN NEW.pick_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM match_picks p INNER JOIN matches m ON m.id = p.match_id
    INNER JOIN game_slots gs ON gs.game_id = m.game_id AND gs.slot = p.slot AND gs.is_focus_subject = 1
    WHERE p.id = NEW.pick_id AND p.match_id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'goal_counts: hero was not played in that match');
END;

-- 8. Every row is back and every value kept. Each condition is its own
--    statement: D1 rejects long compound expressions.
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok) SELECT CASE WHEN
  (SELECT COUNT(*) FROM match_picks WHERE slot = 'me') = (SELECT COUNT(*) FROM _stash_match_heroes)
  AND (SELECT COUNT(*) FROM match_picks WHERE slot IN ('ally', 'enemy')) = (SELECT COUNT(*) FROM _stash_match_others)
  AND (SELECT COUNT(*) FROM match_picks WHERE slot = 'map') = (SELECT COUNT(*) FROM _stash_ow_matches)
  AND (SELECT COUNT(*) FROM match_picks) = (SELECT COUNT(*) FROM _stash_match_heroes) + (SELECT COUNT(*) FROM _stash_match_others) + (SELECT COUNT(*) FROM _stash_ow_matches)
  THEN 1 END;
INSERT INTO _check (ok) SELECT CASE WHEN
  (SELECT COUNT(*) FROM goal_counts) = (SELECT COUNT(*) FROM _stash_goal_counts)
  AND (SELECT COUNT(*) FROM ow_matches) = (SELECT COUNT(*) FROM _stash_ow_matches)
  AND (SELECT COUNT(*) FROM ow_pick_parts) = (SELECT COUNT(*) FROM _stash_match_hero_parts) + (SELECT COUNT(*) FROM _stash_match_others WHERE part_id IS NOT NULL)
  THEN 1 END;
-- The views read exactly what the old tables held.
INSERT INTO _check (ok) SELECT CASE WHEN NOT EXISTS (
  SELECT id, match_id, hero_id, goal_id, ordinal, created_at FROM _stash_match_heroes
  EXCEPT
  SELECT id, match_id, hero_id, goal_id, ordinal, created_at FROM match_heroes
) THEN 1 END;
INSERT INTO _check (ok) SELECT CASE WHEN NOT EXISTS (
  SELECT id, match_id, side, hero_id, part_id, created_at FROM _stash_match_others
  EXCEPT
  SELECT id, match_id, side, hero_id, part_id, created_at FROM match_others
) THEN 1 END;
INSERT INTO _check (ok) SELECT CASE WHEN NOT EXISTS (
  SELECT match_hero_id, part_id FROM _stash_match_hero_parts
  EXCEPT
  SELECT match_hero_id, part_id FROM match_hero_parts
) THEN 1 END;
-- Allies and enemies keep their order within a side.
INSERT INTO _check (ok) SELECT CASE WHEN NOT EXISTS (
  SELECT o.id FROM _stash_match_others o INNER JOIN match_picks p ON p.id = o.id
  WHERE p.ordinal <> (SELECT COUNT(*) FROM _stash_match_others x WHERE x.match_id = o.match_id AND x.side = o.side AND (x.created_at < o.created_at OR (x.created_at = o.created_at AND x.id < o.id)))
) THEN 1 END;
-- A count still hangs off the pick (or names the entity) it did, with the same numbers.
INSERT INTO _check (ok) SELECT CASE WHEN NOT EXISTS (
  SELECT id, match_id, match_hero_id, hero_id, goal_id, kind, correct, total, note, created_at FROM _stash_goal_counts
  EXCEPT
  SELECT id, match_id, pick_id, entity_id, goal_id, kind, correct, total, note, created_at FROM goal_counts
) THEN 1 END;
-- The map and the other match columns survived.
INSERT INTO _check (ok) SELECT CASE WHEN NOT EXISTS (
  SELECT match_id, map_id, mode_id, format_id, patch_id, competitive, stack_size FROM _stash_ow_matches
  EXCEPT
  SELECT id, map_id, mode_id, format_id, patch_id, competitive, stack_size FROM ow_match_log
) THEN 1 END;
-- Every pick is an entity of its match's game that its slot records.
INSERT INTO _check (ok) SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM match_picks p INNER JOIN matches m ON m.id = p.match_id
  LEFT JOIN entities e ON e.id = p.entity_id AND e.game_id = m.game_id
  LEFT JOIN game_slot_kinds k ON k.game_id = m.game_id AND k.slot = p.slot AND k.kind = e.kind AND k.concrete = 1
  WHERE k.kind IS NULL
) THEN 1 END;
DROP TABLE _check;

DROP TABLE _stash_match_heroes;
DROP TABLE _stash_match_others;
DROP TABLE _stash_match_hero_parts;
DROP TABLE _stash_goal_counts;
DROP TABLE _stash_ow_matches;
