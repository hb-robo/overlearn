-- Goals and cues can each exist without being in the player's practice (Hayden,
-- 2026-12-22): a goal gets status 'library', and the cue state 'suggested' is
-- renamed 'library'. A library item is in no queue, is never counted in a game
-- and never a focus. The one active goal per scope is also enforced now.
--
-- SQLite can't edit a CHECK, so goals and cues are rebuilt. Dropping a parent
-- table fires ON DELETE CASCADE on its children, and D1 says so too: deferring
-- foreign keys does not stop it. So every table that points at goals or cues is
-- emptied into a _stash_ copy first, the parents are rebuilt, and the rows are
-- put back. Nothing here relies on how foreign keys are set: the children are
-- empty, with their rows safe in the stash, when the parents are dropped. The
-- stash is dropped only after a check that every table has all its rows back.
-- If anything fails before that, the _stash_ tables still hold the data.

PRAGMA defer_foreign_keys = true;
DROP TABLE IF EXISTS _stash_cue_grades;
DROP TABLE IF EXISTS _stash_cue_grade_gaps;
DROP TABLE IF EXISTS _stash_lessons;
DROP TABLE IF EXISTS _stash_cue_scope;
DROP TABLE IF EXISTS _stash_suggestions;
DROP TABLE IF EXISTS _stash_goal_checks;
DROP TABLE IF EXISTS _stash_goal_results;
DROP TABLE IF EXISTS _stash_match_hero_goals;
DROP TABLE IF EXISTS _check;

-- 1. Goals that already break "one active goal per scope" (before the new
-- index would refuse them). Per player, game and scope one stays active: a
-- coach's goal first, then a pinned one, then the lowest queue position, then
-- the oldest. The others queue at the back of the line in that order. Queued
-- goals in a scope with nothing active are left alone: adopting from a source
-- and review lessons queue on purpose.
WITH ranked AS (
  SELECT
    id, user_id, game_id, created_at,
    ROW_NUMBER() OVER (
      PARTITION BY user_id, game_id, scope_kind, scope_ref
      ORDER BY assigned_by IS NULL, pinned_at IS NULL, queue_pos IS NULL, queue_pos, created_at, id
    ) AS rn
  FROM goals WHERE status = 'active' AND archived_at IS NULL
),
extra AS (
  SELECT id, user_id, game_id, ROW_NUMBER() OVER (PARTITION BY user_id, game_id ORDER BY created_at, id) AS n
  FROM ranked WHERE rn > 1
),
tops AS (SELECT user_id, game_id, MAX(queue_pos) AS top FROM goals GROUP BY user_id, game_id)
UPDATE goals SET
  status = 'queued',
  pinned_at = NULL,
  queue_pos = COALESCE((SELECT t.top FROM tops AS t WHERE t.user_id = goals.user_id AND t.game_id = goals.game_id), 0)
    + (SELECT e.n FROM extra AS e WHERE e.id = goals.id)
WHERE id IN (SELECT id FROM extra);

-- 2. Stash everything that points at goals or cues, then empty it.
CREATE TABLE _stash_cue_grades AS SELECT * FROM cue_grades; -- noqa: AM04
CREATE TABLE _stash_cue_grade_gaps AS SELECT * FROM cue_grade_gaps; -- noqa: AM04
CREATE TABLE _stash_lessons AS SELECT * FROM lessons; -- noqa: AM04
CREATE TABLE _stash_cue_scope AS SELECT * FROM cue_scope; -- noqa: AM04
CREATE TABLE _stash_suggestions AS SELECT * FROM suggestions; -- noqa: AM04
CREATE TABLE _stash_goal_checks AS SELECT * FROM goal_checks; -- noqa: AM04
CREATE TABLE _stash_goal_results AS SELECT * FROM goal_results; -- noqa: AM04
CREATE TABLE _stash_match_hero_goals AS SELECT id, goal_id FROM match_heroes WHERE goal_id IS NOT NULL;

DELETE FROM cue_grades;
DELETE FROM cue_grade_gaps;
DELETE FROM lessons;
DELETE FROM cue_scope;
DELETE FROM suggestions;
DELETE FROM goal_checks;
DELETE FROM goal_results;
UPDATE match_heroes SET goal_id = NULL WHERE goal_id IS NOT NULL;

-- Triggers on the children read goals and cues; SQLite refuses to rename a table
-- while they point at one that is missing, so they go now and come back in step 5.
DROP TRIGGER cue_grade_gaps_game_ins;
DROP TRIGGER cue_grade_gaps_game_upd;
DROP TRIGGER cue_grades_game_ins;
DROP TRIGGER cue_grades_game_upd;
DROP TRIGGER cue_scope_game_ins;
DROP TRIGGER goal_checks_game_ins;
DROP TRIGGER goal_results_game_ins;
DROP TRIGGER goal_results_game_upd;
DROP TRIGGER lessons_game_ins;
DROP TRIGGER lessons_game_upd;
DROP TRIGGER match_heroes_game_ins;
DROP TRIGGER match_heroes_game_upd;

-- 3. Rebuild goals: status gains 'library'; a library goal has no queue position.
CREATE TABLE goals_new (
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
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'queued', 'done', 'library')),
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  source TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'owdb')),
  done_at TEXT,
  check_interval_days REAL,
  check_ease REAL,
  check_due_at TEXT,
  origin TEXT CHECK (origin IN ('starter', 'coach')),
  suggested_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  credit_text TEXT,
  credit_url TEXT,
  pinned_at TEXT,
  rank_pos INTEGER,
  source_id TEXT REFERENCES sources (id) ON DELETE SET NULL,
  CHECK ((scope_kind = 'all') = (scope_ref IS NULL)),
  CHECK (status <> 'library' OR queue_pos IS NULL)
);
INSERT INTO goals_new (id, user_id, assigned_by, game_id, scope_kind, scope_ref, title, success_text, failure_text, target_pct, queue_pos, status, archived_at, created_at, updated_at, source, done_at, check_interval_days, check_ease, check_due_at, origin, suggested_by, credit_text, credit_url, pinned_at, rank_pos, source_id)
SELECT id, user_id, assigned_by, game_id, scope_kind, scope_ref, title, success_text, failure_text, target_pct, queue_pos, status, archived_at, created_at, updated_at, source, done_at, check_interval_days, check_ease, check_due_at, origin, suggested_by, credit_text, credit_url, pinned_at, rank_pos, source_id FROM goals;
DROP TABLE goals;
ALTER TABLE goals_new RENAME TO goals;
CREATE INDEX goals_user_idx ON goals (user_id, game_id, status);
CREATE INDEX goals_source ON goals (source_id) WHERE source_id IS NOT NULL;
-- One active goal per scope (a hero, a group or Any hero).
CREATE UNIQUE INDEX goals_one_active_per_scope ON goals (user_id, game_id, scope_kind, COALESCE(scope_ref, '')) WHERE status = 'active' AND archived_at IS NULL;

CREATE TRIGGER goals_game_ins BEFORE INSERT ON goals
FOR EACH ROW WHEN NEW.scope_kind <> 'all' AND NOT EXISTS (
  SELECT 1 FROM scope_refs WHERE id = NEW.scope_ref AND kind = NEW.scope_kind AND game_id = NEW.game_id)
BEGIN
  SELECT RAISE(ABORT, 'goals: scope_ref is not a hero or group of the game of the goal');
END;
CREATE TRIGGER goals_game_upd BEFORE UPDATE OF scope_kind, scope_ref ON goals
FOR EACH ROW WHEN NEW.scope_kind <> 'all' AND NOT EXISTS (
  SELECT 1 FROM scope_refs WHERE id = NEW.scope_ref AND kind = NEW.scope_kind AND game_id = NEW.game_id)
BEGIN
  SELECT RAISE(ABORT, 'goals: scope_ref is not a hero or group of the game of the goal');
END;
CREATE TRIGGER goals_game_fixed BEFORE UPDATE OF game_id ON goals
FOR EACH ROW WHEN NEW.game_id IS NOT OLD.game_id
BEGIN
  SELECT RAISE(ABORT, 'goals: game_id cannot change');
END;

-- 4. Rebuild cues: state 'suggested' (Backlog) is now 'library'.
CREATE TABLE cues_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  author_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  game_id TEXT NOT NULL REFERENCES games (id),
  if_text TEXT NOT NULL,
  then_text TEXT NOT NULL,
  me_ref TEXT, -- frozen since 0059: scope lives in cue_scope
  map_id TEXT REFERENCES ow_maps (id), -- frozen
  part_id TEXT REFERENCES ow_map_parts (id),
  ally_ref TEXT, -- frozen
  enemy_ref TEXT, -- frozen
  due_at TEXT,
  interval_days REAL NOT NULL DEFAULT 1,
  ease REAL NOT NULL DEFAULT 2.5,
  automatic_streak INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL DEFAULT 'learning' CHECK (state IN ('library', 'learning', 'learned')),
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  source TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'owdb')),
  origin TEXT CHECK (origin IN ('starter', 'coach')),
  suggested_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  credit_text TEXT,
  credit_url TEXT,
  source_id TEXT REFERENCES sources (id) ON DELETE SET NULL,
  map_ref TEXT -- frozen
);
INSERT INTO cues_new (id, user_id, author_id, game_id, if_text, then_text, me_ref, map_id, part_id, ally_ref, enemy_ref, due_at, interval_days, ease, automatic_streak, state, archived_at, created_at, updated_at, source, origin, suggested_by, credit_text, credit_url, source_id, map_ref)
SELECT id, user_id, author_id, game_id, if_text, then_text, me_ref, map_id, part_id, ally_ref, enemy_ref, due_at, interval_days, ease, automatic_streak, CASE state WHEN 'suggested' THEN 'library' ELSE state END, archived_at, created_at, updated_at, source, origin, suggested_by, credit_text, credit_url, source_id, map_ref FROM cues;
DROP TABLE cues;
ALTER TABLE cues_new RENAME TO cues;
CREATE INDEX cues_due_idx ON cues (user_id, game_id, state, due_at);
CREATE INDEX cues_source ON cues (source_id) WHERE source_id IS NOT NULL;

CREATE TRIGGER cues_game_fixed BEFORE UPDATE OF game_id ON cues
FOR EACH ROW WHEN NEW.game_id IS NOT OLD.game_id
BEGIN
  SELECT RAISE(ABORT, 'cues: game_id cannot change');
END;
CREATE TRIGGER cues_game_ins BEFORE INSERT ON cues
FOR EACH ROW WHEN NEW.part_id IS NOT NULL AND (SELECT m.game_id FROM ow_map_parts AS p JOIN ow_maps AS m ON m.id = p.map_id WHERE p.id = NEW.part_id) IS NOT NEW.game_id
BEGIN
  SELECT RAISE(ABORT, 'cues: the part is from another game');
END;
CREATE TRIGGER cues_game_upd BEFORE UPDATE OF part_id ON cues
FOR EACH ROW WHEN NEW.part_id IS NOT NULL AND (SELECT m.game_id FROM ow_map_parts AS p JOIN ow_maps AS m ON m.id = p.map_id WHERE p.id = NEW.part_id) IS NOT NEW.game_id
BEGIN
  SELECT RAISE(ABORT, 'cues: the part is from another game');
END;

-- 5. Put the children back: their triggers first, then their rows.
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

CREATE TRIGGER cue_scope_game_ins BEFORE INSERT ON cue_scope
FOR EACH ROW WHEN
  (NEW.slot <> 'map' AND (SELECT game_id FROM scope_refs WHERE id = NEW.ref_id) IS NOT (SELECT game_id FROM cues WHERE id = NEW.cue_id))
  OR (NEW.slot = 'map' AND COALESCE((SELECT game_id FROM ow_maps WHERE id = NEW.ref_id), (SELECT game_id FROM map_groups WHERE id = NEW.ref_id)) IS NOT (SELECT game_id FROM cues WHERE id = NEW.cue_id))
BEGIN
  SELECT RAISE(ABORT, 'cue_scope: the pick is not a hero, group or map of the cue''s game');
END;

CREATE TRIGGER goal_checks_game_ins BEFORE INSERT ON goal_checks
WHEN (SELECT game_id FROM goals WHERE id = NEW.goal_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'goal_checks: goal and match are from different games');
END;

CREATE TRIGGER goal_results_game_ins BEFORE INSERT ON goal_results
FOR EACH ROW WHEN (SELECT game_id FROM goals WHERE id = NEW.goal_id) IS NOT
      (SELECT m.game_id FROM match_heroes mh JOIN matches m ON m.id = mh.match_id WHERE mh.id = NEW.match_hero_id)
BEGIN
  SELECT RAISE(ABORT, 'goal_results: goal is from another game than the match');
END;

CREATE TRIGGER goal_results_game_upd BEFORE UPDATE OF match_hero_id, goal_id ON goal_results
FOR EACH ROW WHEN (SELECT game_id FROM goals WHERE id = NEW.goal_id) IS NOT
      (SELECT m.game_id FROM match_heroes mh JOIN matches m ON m.id = mh.match_id WHERE mh.id = NEW.match_hero_id)
BEGIN
  SELECT RAISE(ABORT, 'goal_results: goal is from another game than the match');
END;

CREATE TRIGGER lessons_game_ins BEFORE INSERT ON lessons
FOR EACH ROW WHEN (NEW.cue_id IS NOT NULL AND (SELECT game_id FROM cues WHERE id = NEW.cue_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.goal_id IS NOT NULL AND (SELECT game_id FROM goals WHERE id = NEW.goal_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'lessons: cue or goal is from another game than the match');
END;

CREATE TRIGGER lessons_game_upd BEFORE UPDATE OF cue_id, goal_id, match_id ON lessons
FOR EACH ROW WHEN (NEW.cue_id IS NOT NULL AND (SELECT game_id FROM cues WHERE id = NEW.cue_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.goal_id IS NOT NULL AND (SELECT game_id FROM goals WHERE id = NEW.goal_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'lessons: cue or goal is from another game than the match');
END;

CREATE TRIGGER match_heroes_game_ins BEFORE INSERT ON match_heroes
FOR EACH ROW WHEN (SELECT game_id FROM ow_heroes WHERE id = NEW.hero_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (NEW.part_id IS NOT NULL AND (SELECT map_id FROM ow_map_parts WHERE id = NEW.part_id) IS NOT (SELECT map_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.position_id IS NOT NULL AND (SELECT game_id FROM ow_game_positions WHERE id = NEW.position_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.goal_id IS NOT NULL AND (SELECT game_id FROM goals WHERE id = NEW.goal_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'match_heroes: hero, position or goal is from another game, or the part is not on the map of the match');
END;

CREATE TRIGGER match_heroes_game_upd BEFORE UPDATE OF match_id, hero_id, part_id, position_id, goal_id ON match_heroes
FOR EACH ROW WHEN (SELECT game_id FROM ow_heroes WHERE id = NEW.hero_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (NEW.part_id IS NOT NULL AND (SELECT map_id FROM ow_map_parts WHERE id = NEW.part_id) IS NOT (SELECT map_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.position_id IS NOT NULL AND (SELECT game_id FROM ow_game_positions WHERE id = NEW.position_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.goal_id IS NOT NULL AND (SELECT game_id FROM goals WHERE id = NEW.goal_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'match_heroes: hero, position or goal is from another game, or the part is not on the map of the match');
END;

INSERT INTO cue_grades SELECT * FROM _stash_cue_grades; -- noqa: AM04
INSERT INTO cue_grade_gaps SELECT * FROM _stash_cue_grade_gaps; -- noqa: AM04
INSERT INTO lessons SELECT * FROM _stash_lessons; -- noqa: AM04
INSERT INTO cue_scope SELECT * FROM _stash_cue_scope; -- noqa: AM04
INSERT INTO suggestions SELECT * FROM _stash_suggestions; -- noqa: AM04
INSERT INTO goal_checks SELECT * FROM _stash_goal_checks; -- noqa: AM04
INSERT INTO goal_results SELECT * FROM _stash_goal_results; -- noqa: AM04
UPDATE match_heroes SET goal_id = (SELECT s.goal_id FROM _stash_match_hero_goals AS s WHERE s.id = match_heroes.id)
WHERE id IN (SELECT id FROM _stash_match_hero_goals);

-- Goals that migration 0060 made for pending suggestions (same id as the
-- suggestion) belong in their sender's library, not their plan.
UPDATE goals SET status = 'library', queue_pos = NULL, pinned_at = NULL, rank_pos = NULL
WHERE id IN (SELECT id FROM suggestions WHERE goal_id = id AND status = 'pending');

-- 6. Nothing may be missing. A NULL into a NOT NULL column stops the migration
-- with the stash still in place.
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok) SELECT
  CASE WHEN
    (SELECT COUNT(*) FROM cue_grades) = (SELECT COUNT(*) FROM _stash_cue_grades)
    AND (SELECT COUNT(*) FROM cue_grade_gaps) = (SELECT COUNT(*) FROM _stash_cue_grade_gaps)
    AND (SELECT COUNT(*) FROM lessons) = (SELECT COUNT(*) FROM _stash_lessons)
    AND (SELECT COUNT(*) FROM cue_scope) = (SELECT COUNT(*) FROM _stash_cue_scope)
    AND (SELECT COUNT(*) FROM suggestions) = (SELECT COUNT(*) FROM _stash_suggestions)
    AND (SELECT COUNT(*) FROM goal_checks) = (SELECT COUNT(*) FROM _stash_goal_checks)
    AND (SELECT COUNT(*) FROM goal_results) = (SELECT COUNT(*) FROM _stash_goal_results)
    AND (SELECT COUNT(*) FROM match_heroes WHERE goal_id IS NOT NULL) = (SELECT COUNT(*) FROM _stash_match_hero_goals)
  THEN 1 END;
DROP TABLE _check;

DROP TABLE _stash_cue_grades;
DROP TABLE _stash_cue_grade_gaps;
DROP TABLE _stash_lessons;
DROP TABLE _stash_cue_scope;
DROP TABLE _stash_suggestions;
DROP TABLE _stash_goal_checks;
DROP TABLE _stash_goal_results;
DROP TABLE _stash_match_hero_goals;
