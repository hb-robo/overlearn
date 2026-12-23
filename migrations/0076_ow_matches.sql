-- matches split into a game-neutral core and ow_matches (multi-game step 4a,
-- Hayden 2026-12-23; design in docs/data-model/multi-game-direction.md).
--
--   matches      keeps what any game's played match has: id, user, game, when,
--                result, replay code, review state, source. UNIQUE (id, game_id)
--                so a later table can use a composite foreign key.
--   ow_matches   one row per Overwatch match: map, mode, format, patch,
--                competitive, stack size. The map/mode/format game checks
--                (matches_game_ins/upd) live here now.
--   ow_match_log read-only view with every old column of matches, so readers
--                that need the Overwatch columns only change the table name.
--
-- Nothing else changes: match_heroes, match_others, match_hero_parts and
-- goal_counts keep their shape (step 4b replaces them).
--
-- matches has nine tables pointing at it, so it is rebuilt the 0071 way. A
-- DROP TABLE cascades into its children even with deferred foreign keys, so
-- every child is copied to a _stash_ table, emptied, matches is rebuilt, and
-- the rows are put back. The _stash_ tables are dropped only after a check that
-- every row of every table came back and every moved column kept its value; if
-- anything fails before that, they still hold the data. Triggers that read
-- matches go first (RENAME errors on a trigger naming a table that is briefly
-- gone) and are created again at the end.
--
-- Rolling back: a code-only revert breaks, because map_id and friends are gone
-- from matches. Take a D1 Time Travel bookmark before this deploys.

-- 0. Refuse to run when a match has no map or mode (they were NOT NULL, so none should).
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok) SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM matches WHERE map_id IS NULL OR mode_id IS NULL
) THEN 1 END;
DROP TABLE _check;

PRAGMA defer_foreign_keys = true;
DROP TABLE IF EXISTS _stash_matches;
DROP TABLE IF EXISTS _stash_checkins;
DROP TABLE IF EXISTS _stash_cue_grade_gaps;
DROP TABLE IF EXISTS _stash_cue_grades;
DROP TABLE IF EXISTS _stash_cue_revisions;
DROP TABLE IF EXISTS _stash_match_heroes;
DROP TABLE IF EXISTS _stash_match_hero_parts;
DROP TABLE IF EXISTS _stash_match_others;
DROP TABLE IF EXISTS _stash_goal_counts;
DROP TABLE IF EXISTS _stash_cue_made_in;
DROP TABLE IF EXISTS _stash_goal_made_in;

-- 1. Stash matches and everything that points at it, then empty the children.
CREATE TABLE _stash_matches AS SELECT * FROM matches; -- noqa: AM04
CREATE TABLE _stash_checkins AS SELECT * FROM checkins WHERE match_id IS NOT NULL; -- noqa: AM04
CREATE TABLE _stash_cue_grade_gaps AS SELECT * FROM cue_grade_gaps; -- noqa: AM04
CREATE TABLE _stash_cue_grades AS SELECT * FROM cue_grades; -- noqa: AM04
CREATE TABLE _stash_cue_revisions AS SELECT * FROM cue_revisions WHERE match_id IS NOT NULL; -- noqa: AM04
CREATE TABLE _stash_match_heroes AS SELECT * FROM match_heroes; -- noqa: AM04
CREATE TABLE _stash_match_hero_parts AS SELECT * FROM match_hero_parts; -- noqa: AM04
CREATE TABLE _stash_match_others AS SELECT * FROM match_others; -- noqa: AM04
CREATE TABLE _stash_goal_counts AS SELECT * FROM goal_counts; -- noqa: AM04
CREATE TABLE _stash_cue_made_in AS SELECT id, made_in_match_id FROM cues WHERE made_in_match_id IS NOT NULL;
CREATE TABLE _stash_goal_made_in AS SELECT id, made_in_match_id FROM goals WHERE made_in_match_id IS NOT NULL;

DROP TRIGGER checkins_game_ins;
DROP TRIGGER checkins_game_upd;
DROP TRIGGER cue_grade_gaps_game_ins;
DROP TRIGGER cue_grade_gaps_game_upd;
DROP TRIGGER cue_grades_game_ins;
DROP TRIGGER cue_grades_game_upd;
DROP TRIGGER cue_revisions_game_ins;
DROP TRIGGER cues_made_in_ins;
DROP TRIGGER cues_made_in_upd;
DROP TRIGGER goals_made_in_ins;
DROP TRIGGER goals_made_in_upd;
DROP TRIGGER goal_counts_game_ins;
DROP TRIGGER goal_counts_game_upd;
DROP TRIGGER match_hero_parts_map_ins;
DROP TRIGGER match_hero_parts_map_upd;
DROP TRIGGER match_heroes_game_ins;
DROP TRIGGER match_heroes_game_upd;
DROP TRIGGER match_others_game_ins;
DROP TRIGGER match_others_game_upd;
DROP TRIGGER matches_game_fixed;
DROP TRIGGER matches_game_ins;
DROP TRIGGER matches_game_upd;

DELETE FROM goal_counts;
DELETE FROM match_hero_parts;
DELETE FROM match_heroes;
DELETE FROM match_others;
DELETE FROM checkins WHERE match_id IS NOT NULL;
DELETE FROM cue_grade_gaps;
DELETE FROM cue_grades;
DELETE FROM cue_revisions WHERE match_id IS NOT NULL;
UPDATE cues SET made_in_match_id = NULL WHERE made_in_match_id IS NOT NULL;
UPDATE goals SET made_in_match_id = NULL WHERE made_in_match_id IS NOT NULL;

-- 2. Rebuild matches without the Overwatch columns, and add ow_matches.
CREATE TABLE matches_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  game_id TEXT NOT NULL REFERENCES games (id),
  played_at TEXT NOT NULL,
  result TEXT CHECK (result IN ('win', 'loss', 'draw')), -- only if user_settings.track_results
  replay_code TEXT,
  reviewed_at TEXT,
  coming_in_skipped INTEGER NOT NULL DEFAULT 0 CHECK (coming_in_skipped IN (0, 1)),
  no_lesson INTEGER NOT NULL DEFAULT 0 CHECK (no_lesson IN (0, 1)),
  legacy_note TEXT,
  source TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'owdb')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (id, game_id)
);
INSERT INTO matches_new (id, user_id, game_id, played_at, result, replay_code, reviewed_at, coming_in_skipped, no_lesson, legacy_note, source, created_at, updated_at)
SELECT id, user_id, game_id, played_at, result, replay_code, reviewed_at, coming_in_skipped, no_lesson, legacy_note, source, created_at, updated_at
FROM _stash_matches;
DROP TABLE matches;
ALTER TABLE matches_new RENAME TO matches;
CREATE INDEX matches_user_played_idx ON matches (user_id, game_id, played_at DESC);

CREATE TABLE ow_matches (
  match_id TEXT PRIMARY KEY REFERENCES matches (id) ON DELETE CASCADE,
  map_id TEXT NOT NULL REFERENCES ow_maps (id),
  -- Usually the map's mode; separate because arcade modes reuse maps.
  mode_id TEXT NOT NULL REFERENCES ow_game_modes (id),
  format_id TEXT REFERENCES ow_game_formats (id),
  patch_id TEXT REFERENCES ow_game_patches (id),
  competitive INTEGER CHECK (competitive IN (0, 1)),
  stack_size INTEGER CHECK (stack_size >= 1)
);
INSERT INTO ow_matches (match_id, map_id, mode_id, format_id, patch_id, competitive, stack_size)
SELECT id, map_id, mode_id, format_id, patch_id, competitive, stack_size FROM _stash_matches;

-- Every old column of matches, for readers that need the Overwatch ones.
CREATE VIEW ow_match_log AS
SELECT m.id, m.user_id, m.game_id, m.played_at, o.map_id, o.mode_id, m.result, m.replay_code, o.patch_id, m.reviewed_at,
  m.created_at, m.updated_at, o.format_id, o.competitive, o.stack_size, m.legacy_note, m.source, m.coming_in_skipped, m.no_lesson
FROM matches m JOIN ow_matches o ON o.match_id = m.id;

-- 3. Put the children back, then their triggers.
INSERT INTO match_heroes SELECT * FROM _stash_match_heroes; -- noqa: AM04
INSERT INTO match_hero_parts SELECT * FROM _stash_match_hero_parts; -- noqa: AM04
INSERT INTO match_others SELECT * FROM _stash_match_others; -- noqa: AM04
INSERT INTO goal_counts SELECT * FROM _stash_goal_counts; -- noqa: AM04
INSERT INTO checkins SELECT * FROM _stash_checkins; -- noqa: AM04
INSERT INTO cue_grade_gaps SELECT * FROM _stash_cue_grade_gaps; -- noqa: AM04
INSERT INTO cue_grades SELECT * FROM _stash_cue_grades; -- noqa: AM04
INSERT INTO cue_revisions SELECT * FROM _stash_cue_revisions; -- noqa: AM04
UPDATE cues SET made_in_match_id = (SELECT s.made_in_match_id FROM _stash_cue_made_in s WHERE s.id = cues.id)
WHERE id IN (SELECT id FROM _stash_cue_made_in);
UPDATE goals SET made_in_match_id = (SELECT s.made_in_match_id FROM _stash_goal_made_in s WHERE s.id = goals.id)
WHERE id IN (SELECT id FROM _stash_goal_made_in);

CREATE TRIGGER matches_game_fixed BEFORE UPDATE OF game_id ON matches
FOR EACH ROW WHEN NEW.game_id IS NOT OLD.game_id
BEGIN
  SELECT RAISE(ABORT, 'matches: game_id cannot change');
END;

-- The map, mode, format and patch belong to the match's game.
CREATE TRIGGER ow_matches_game_ins BEFORE INSERT ON ow_matches
FOR EACH ROW WHEN (SELECT game_id FROM ow_maps WHERE id = NEW.map_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (SELECT game_id FROM ow_game_modes WHERE id = NEW.mode_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (NEW.format_id IS NOT NULL AND (SELECT game_id FROM ow_game_formats WHERE id = NEW.format_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.patch_id IS NOT NULL AND (SELECT game_id FROM ow_game_patches WHERE id = NEW.patch_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'ow_matches: map, mode, format or patch is from another game');
END;
CREATE TRIGGER ow_matches_game_upd BEFORE UPDATE OF match_id, map_id, mode_id, format_id, patch_id ON ow_matches
FOR EACH ROW WHEN (SELECT game_id FROM ow_maps WHERE id = NEW.map_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (SELECT game_id FROM ow_game_modes WHERE id = NEW.mode_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (NEW.format_id IS NOT NULL AND (SELECT game_id FROM ow_game_formats WHERE id = NEW.format_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.patch_id IS NOT NULL AND (SELECT game_id FROM ow_game_patches WHERE id = NEW.patch_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'ow_matches: map, mode, format or patch is from another game');
END;

CREATE TRIGGER checkins_game_ins BEFORE INSERT ON checkins
FOR EACH ROW WHEN NEW.match_id IS NOT NULL AND (SELECT game_id FROM matches WHERE id = NEW.match_id) IS NOT NEW.game_id
BEGIN
  SELECT RAISE(ABORT, 'checkins: match is from another game than the check-in');
END;
CREATE TRIGGER checkins_game_upd BEFORE UPDATE OF match_id ON checkins
FOR EACH ROW WHEN NEW.match_id IS NOT NULL AND (SELECT game_id FROM matches WHERE id = NEW.match_id) IS NOT NEW.game_id
BEGIN
  SELECT RAISE(ABORT, 'checkins: match is from another game than the check-in');
END;

CREATE TRIGGER cue_grade_gaps_game_ins BEFORE INSERT ON cue_grade_gaps
FOR EACH ROW WHEN (SELECT game_id FROM cues WHERE id = NEW.cue_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'cue_grade_gaps: cue is from another game than the match');
END;
CREATE TRIGGER cue_grade_gaps_game_upd BEFORE UPDATE OF cue_id, match_id ON cue_grade_gaps
FOR EACH ROW WHEN (SELECT game_id FROM cues WHERE id = NEW.cue_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'cue_grade_gaps: cue is from another game than the match');
END;

CREATE TRIGGER cue_grades_game_ins BEFORE INSERT ON cue_grades
FOR EACH ROW WHEN (SELECT game_id FROM cues WHERE id = NEW.cue_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'cue_grades: cue is from another game than the match');
END;
CREATE TRIGGER cue_grades_game_upd BEFORE UPDATE OF cue_id, match_id ON cue_grades
FOR EACH ROW WHEN (SELECT game_id FROM cues WHERE id = NEW.cue_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'cue_grades: cue is from another game than the match');
END;

CREATE TRIGGER cue_revisions_game_ins BEFORE INSERT ON cue_revisions
FOR EACH ROW WHEN NEW.match_id IS NOT NULL
    AND (SELECT game_id FROM cues WHERE id = NEW.cue_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'cue_revisions: cue is from another game than the match');
END;

CREATE TRIGGER cues_made_in_ins BEFORE INSERT ON cues
FOR EACH ROW WHEN NEW.made_in_match_id IS NOT NULL
    AND (SELECT game_id FROM matches WHERE id = NEW.made_in_match_id) IS NOT NEW.game_id
BEGIN
  SELECT RAISE(ABORT, 'cues: made in a match of another game');
END;
CREATE TRIGGER cues_made_in_upd BEFORE UPDATE OF made_in_match_id ON cues
FOR EACH ROW WHEN NEW.made_in_match_id IS NOT NULL
    AND (SELECT game_id FROM matches WHERE id = NEW.made_in_match_id) IS NOT NEW.game_id
BEGIN
  SELECT RAISE(ABORT, 'cues: made in a match of another game');
END;

CREATE TRIGGER goals_made_in_ins BEFORE INSERT ON goals
FOR EACH ROW WHEN NEW.made_in_match_id IS NOT NULL
    AND (SELECT game_id FROM matches WHERE id = NEW.made_in_match_id) IS NOT NEW.game_id
BEGIN
  SELECT RAISE(ABORT, 'goals: made in a match of another game');
END;
CREATE TRIGGER goals_made_in_upd BEFORE UPDATE OF made_in_match_id ON goals
FOR EACH ROW WHEN NEW.made_in_match_id IS NOT NULL
    AND (SELECT game_id FROM matches WHERE id = NEW.made_in_match_id) IS NOT NEW.game_id
BEGIN
  SELECT RAISE(ABORT, 'goals: made in a match of another game');
END;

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

CREATE TRIGGER match_heroes_game_ins BEFORE INSERT ON match_heroes
FOR EACH ROW WHEN (SELECT game_id FROM ow_heroes WHERE id = NEW.hero_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (NEW.position_id IS NOT NULL AND (SELECT game_id FROM ow_game_positions WHERE id = NEW.position_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.goal_id IS NOT NULL AND (SELECT game_id FROM goals WHERE id = NEW.goal_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'match_heroes: hero, position or goal is from another game');
END;
CREATE TRIGGER match_heroes_game_upd BEFORE UPDATE OF match_id, hero_id, position_id, goal_id ON match_heroes
FOR EACH ROW WHEN (SELECT game_id FROM ow_heroes WHERE id = NEW.hero_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (NEW.position_id IS NOT NULL AND (SELECT game_id FROM ow_game_positions WHERE id = NEW.position_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.goal_id IS NOT NULL AND (SELECT game_id FROM goals WHERE id = NEW.goal_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'match_heroes: hero, position or goal is from another game');
END;

-- The part is on the map of the match (now read from ow_matches).
CREATE TRIGGER match_hero_parts_map_ins BEFORE INSERT ON match_hero_parts
FOR EACH ROW WHEN (SELECT map_id FROM ow_map_parts WHERE id = NEW.part_id) IS NOT
  (SELECT o.map_id FROM match_heroes mh JOIN ow_matches o ON o.match_id = mh.match_id WHERE mh.id = NEW.match_hero_id)
BEGIN
  SELECT RAISE(ABORT, 'match_hero_parts: the part is not on the map of the match');
END;
CREATE TRIGGER match_hero_parts_map_upd BEFORE UPDATE ON match_hero_parts
FOR EACH ROW WHEN (SELECT map_id FROM ow_map_parts WHERE id = NEW.part_id) IS NOT
  (SELECT o.map_id FROM match_heroes mh JOIN ow_matches o ON o.match_id = mh.match_id WHERE mh.id = NEW.match_hero_id)
BEGIN
  SELECT RAISE(ABORT, 'match_hero_parts: the part is not on the map of the match');
END;

CREATE TRIGGER match_others_game_ins BEFORE INSERT ON match_others
FOR EACH ROW WHEN (SELECT game_id FROM ow_heroes WHERE id = NEW.hero_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (NEW.part_id IS NOT NULL AND (SELECT map_id FROM ow_map_parts WHERE id = NEW.part_id) IS NOT (SELECT map_id FROM ow_matches WHERE match_id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'match_others: hero is from another game, or the part is not on the map of the match');
END;
CREATE TRIGGER match_others_game_upd BEFORE UPDATE OF match_id, hero_id, part_id ON match_others
FOR EACH ROW WHEN (SELECT game_id FROM ow_heroes WHERE id = NEW.hero_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (NEW.part_id IS NOT NULL AND (SELECT map_id FROM ow_map_parts WHERE id = NEW.part_id) IS NOT (SELECT map_id FROM ow_matches WHERE match_id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'match_others: hero is from another game, or the part is not on the map of the match');
END;

-- 4. Every row is back and every moved column kept its value. Each condition
--    is its own statement: D1 rejects long compound expressions.
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok) SELECT CASE WHEN
  (SELECT COUNT(*) FROM matches) = (SELECT COUNT(*) FROM _stash_matches)
  AND (SELECT COUNT(*) FROM ow_matches) = (SELECT COUNT(*) FROM _stash_matches)
  AND (SELECT COUNT(*) FROM ow_match_log) = (SELECT COUNT(*) FROM _stash_matches)
  THEN 1 END;
INSERT INTO _check (ok) SELECT CASE WHEN
  (SELECT COUNT(*) FROM match_heroes) = (SELECT COUNT(*) FROM _stash_match_heroes)
  AND (SELECT COUNT(*) FROM match_hero_parts) = (SELECT COUNT(*) FROM _stash_match_hero_parts)
  AND (SELECT COUNT(*) FROM match_others) = (SELECT COUNT(*) FROM _stash_match_others)
  AND (SELECT COUNT(*) FROM goal_counts) = (SELECT COUNT(*) FROM _stash_goal_counts)
  THEN 1 END;
INSERT INTO _check (ok) SELECT CASE WHEN
  (SELECT COUNT(*) FROM checkins WHERE match_id IS NOT NULL) = (SELECT COUNT(*) FROM _stash_checkins)
  AND (SELECT COUNT(*) FROM cue_grade_gaps) = (SELECT COUNT(*) FROM _stash_cue_grade_gaps)
  AND (SELECT COUNT(*) FROM cue_grades) = (SELECT COUNT(*) FROM _stash_cue_grades)
  AND (SELECT COUNT(*) FROM cue_revisions WHERE match_id IS NOT NULL) = (SELECT COUNT(*) FROM _stash_cue_revisions)
  THEN 1 END;
INSERT INTO _check (ok) SELECT CASE WHEN
  (SELECT COUNT(*) FROM cues WHERE made_in_match_id IS NOT NULL) = (SELECT COUNT(*) FROM _stash_cue_made_in)
  AND (SELECT COUNT(*) FROM goals WHERE made_in_match_id IS NOT NULL) = (SELECT COUNT(*) FROM _stash_goal_made_in)
  THEN 1 END;
-- Row by row: the view returns exactly the old matches rows.
INSERT INTO _check (ok) SELECT CASE WHEN NOT EXISTS (
  SELECT id, user_id, game_id, played_at, map_id, mode_id, result, replay_code, patch_id, reviewed_at, created_at, updated_at, format_id, competitive, stack_size, legacy_note, source, coming_in_skipped, no_lesson FROM _stash_matches
  EXCEPT
  SELECT id, user_id, game_id, played_at, map_id, mode_id, result, replay_code, patch_id, reviewed_at, created_at, updated_at, format_id, competitive, stack_size, legacy_note, source, coming_in_skipped, no_lesson FROM ow_match_log
) THEN 1 END;
-- A goal count still points at the hero row it counted.
INSERT INTO _check (ok) SELECT CASE WHEN NOT EXISTS (
  SELECT id, match_id, match_hero_id, hero_id, goal_id, kind, correct, total FROM _stash_goal_counts
  EXCEPT
  SELECT id, match_id, match_hero_id, hero_id, goal_id, kind, correct, total FROM goal_counts
) THEN 1 END;
INSERT INTO _check (ok) SELECT CASE WHEN NOT EXISTS (
  SELECT id, match_id, hero_id, goal_id, ordinal FROM _stash_match_heroes
  EXCEPT
  SELECT id, match_id, hero_id, goal_id, ordinal FROM match_heroes
) THEN 1 END;
DROP TABLE _check;

DROP TABLE _stash_matches;
DROP TABLE _stash_checkins;
DROP TABLE _stash_cue_grade_gaps;
DROP TABLE _stash_cue_grades;
DROP TABLE _stash_cue_revisions;
DROP TABLE _stash_match_heroes;
DROP TABLE _stash_match_hero_parts;
DROP TABLE _stash_match_others;
DROP TABLE _stash_goal_counts;
DROP TABLE _stash_cue_made_in;
DROP TABLE _stash_goal_made_in;
