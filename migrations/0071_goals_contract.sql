-- Goals without their old bookkeeping (Hayden, 2026-12-23). Contract step of
-- 0067 to 0070:
--
--   * scope_kind, scope_ref   gone. item_scope is the one home of a goal's
--                             scope (no rows = any hero), so a goal can be any
--                             combination of heroes and groups.
--   * queue_pos, rank_pos     gone. Frozen since 0068; position is the one order.
--   * status                  active and queued are one thing, 'live'. The code
--                             already treated them alike (0068). Values are now
--                             live | done | library.
--   * goals_game_ins/upd and goals_scope_ins/upd triggers gone. The first pair
--                             checked scope_ref, the second mirrored it into
--                             item_scope; item_scope_game_ins checks the game.
--   * cue_scope (frozen since 0067), goal_results and goal_checks (replaced by
--     goal_counts in 0069) are dropped.
--
-- Kept: done_at and check_interval_days/check_ease/check_due_at (the spot-check
-- schedule for done goals), source (importer and "imported" tag), pinned_at,
-- author_id, position.
--
-- SQLite can't drop a column that a table-level CHECK mentions, so goals is
-- rebuilt. Dropping a parent table fires ON DELETE CASCADE on its children, and
-- D1 says so too: deferring foreign keys does not stop it. So every table that
-- points at goals is emptied into a _stash_ copy first, goals is rebuilt, and
-- the rows are put back (the 0061 and 0070 pattern). The stash is dropped only
-- after a check that every table has all its rows back. If anything fails
-- before that, the _stash_ tables still hold the data. Triggers that read goals
-- go first (RENAME errors on a trigger that names a table that is briefly gone)
-- and are created again at the end.
--
-- Rolling back: a code-only revert breaks, because the old columns are gone.
-- Take a D1 Time Travel bookmark before this deploys.

-- 0. Refuse to run when dropping the old columns or tables would lose something.
--    Each condition is its own statement: D1 rejects long compound expressions.
CREATE TABLE _check (ok INTEGER NOT NULL);
-- goal_counts carries everything goal_results and goal_checks held.
INSERT INTO _check (ok) SELECT CASE WHEN
  (SELECT COUNT(*) FROM goal_counts) >= (SELECT COUNT(*) FROM goal_results) + (SELECT COUNT(*) FROM goal_checks)
  THEN 1 END;
-- item_scope carries every scope that scope_ref does: a scoped goal has rows,
-- an any-hero goal has none (else it would change meaning when scope_ref goes).
INSERT INTO _check (ok) SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM goals g WHERE g.scope_kind <> 'all' AND NOT EXISTS (SELECT 1 FROM item_scope s WHERE s.goal_id = g.id)
) THEN 1 END;
INSERT INTO _check (ok) SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM goals g WHERE g.scope_kind = 'all' AND EXISTS (SELECT 1 FROM item_scope s WHERE s.goal_id = g.id)
) THEN 1 END;
-- Every live goal has its place in the order.
INSERT INTO _check (ok) SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM goals WHERE status IN ('active', 'queued') AND archived_at IS NULL AND position IS NULL
) THEN 1 END;
DROP TABLE _check;

PRAGMA defer_foreign_keys = true;
DROP TABLE IF EXISTS _stash_goal_ids;
DROP TABLE IF EXISTS _stash_lessons;
DROP TABLE IF EXISTS _stash_suggestions;
DROP TABLE IF EXISTS _stash_item_provenance;
DROP TABLE IF EXISTS _stash_goal_counts;
DROP TABLE IF EXISTS _stash_item_scope;
DROP TABLE IF EXISTS _stash_match_hero_goals;

-- 1. Retire the tables nothing reads. Their triggers go with them.
DROP TABLE goal_results;
DROP TABLE goal_checks;
DROP TABLE cue_scope;

-- 2. Stash everything that points at goals, then empty it.
CREATE TABLE _stash_goal_ids AS SELECT id, status, archived_at FROM goals;
CREATE TABLE _stash_lessons AS SELECT * FROM lessons WHERE goal_id IS NOT NULL; -- noqa: AM04
CREATE TABLE _stash_suggestions AS SELECT * FROM suggestions WHERE goal_id IS NOT NULL; -- noqa: AM04
CREATE TABLE _stash_item_provenance AS SELECT * FROM item_provenance WHERE goal_id IS NOT NULL; -- noqa: AM04
CREATE TABLE _stash_goal_counts AS SELECT * FROM goal_counts; -- noqa: AM04
CREATE TABLE _stash_item_scope AS SELECT goal_id, slot, position, hero_id, role_id, subrole_id, group_id FROM item_scope WHERE goal_id IS NOT NULL;
CREATE TABLE _stash_match_hero_goals AS SELECT id, goal_id FROM match_heroes WHERE goal_id IS NOT NULL;

DELETE FROM lessons WHERE goal_id IS NOT NULL;
DELETE FROM suggestions WHERE goal_id IS NOT NULL;
DELETE FROM item_provenance WHERE goal_id IS NOT NULL;
DELETE FROM goal_counts;
DELETE FROM item_scope WHERE goal_id IS NOT NULL;
UPDATE match_heroes SET goal_id = NULL WHERE goal_id IS NOT NULL;

DROP TRIGGER goal_counts_game_ins;
DROP TRIGGER goal_counts_game_upd;
DROP TRIGGER lessons_game_ins;
DROP TRIGGER lessons_game_upd;
DROP TRIGGER match_heroes_game_ins;
DROP TRIGGER match_heroes_game_upd;
DROP TRIGGER item_scope_game_ins;

-- 3. Rebuild goals.
CREATE TABLE goals_new (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  game_id TEXT NOT NULL REFERENCES games (id),
  title TEXT NOT NULL,
  success_text TEXT,
  failure_text TEXT,
  target_pct INTEGER NOT NULL CHECK (target_pct BETWEEN 1 AND 100),
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'done', 'library')),
  position INTEGER, -- the one order of live goals (lower = earlier)
  pinned_at TEXT,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  author_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'app' CHECK (source IN ('app', 'owdb')),
  done_at TEXT,
  check_interval_days REAL,
  check_ease REAL,
  check_due_at TEXT
);
INSERT INTO goals_new (id, user_id, game_id, title, success_text, failure_text, target_pct, status, position, pinned_at, archived_at, created_at, updated_at, author_id, source, done_at, check_interval_days, check_ease, check_due_at)
SELECT id, user_id, game_id, title, success_text, failure_text, target_pct,
  CASE status WHEN 'active' THEN 'live' WHEN 'queued' THEN 'live' ELSE status END,
  position, pinned_at, archived_at, created_at, updated_at, author_id, source, done_at, check_interval_days, check_ease, check_due_at
FROM goals;
DROP TABLE goals;
ALTER TABLE goals_new RENAME TO goals;
CREATE INDEX goals_user_idx ON goals (user_id, game_id, status);
CREATE INDEX goals_position ON goals (user_id, game_id, position) WHERE position IS NOT NULL;

CREATE TRIGGER goals_game_fixed BEFORE UPDATE OF game_id ON goals
FOR EACH ROW WHEN NEW.game_id IS NOT OLD.game_id
BEGIN
  SELECT RAISE(ABORT, 'goals: game_id cannot change');
END;

-- 4. Put the children back, then their triggers.
INSERT INTO item_scope (goal_id, slot, position, hero_id, role_id, subrole_id, group_id)
SELECT goal_id, slot, position, hero_id, role_id, subrole_id, group_id FROM _stash_item_scope;
INSERT INTO item_provenance SELECT * FROM _stash_item_provenance; -- noqa: AM04
INSERT INTO lessons SELECT * FROM _stash_lessons; -- noqa: AM04
INSERT INTO suggestions SELECT * FROM _stash_suggestions; -- noqa: AM04
INSERT INTO goal_counts SELECT * FROM _stash_goal_counts; -- noqa: AM04
UPDATE match_heroes SET goal_id = (SELECT s.goal_id FROM _stash_match_hero_goals s WHERE s.id = match_heroes.id)
WHERE id IN (SELECT id FROM _stash_match_hero_goals);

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

-- The pick belongs to the item's game: the foreign key proves the row exists,
-- not that it is the same game's.
CREATE TRIGGER item_scope_game_ins BEFORE INSERT ON item_scope
FOR EACH ROW WHEN
  (NEW.slot <> 'map' AND (SELECT game_id FROM scope_refs WHERE id = COALESCE(NEW.hero_id, NEW.role_id, NEW.subrole_id, NEW.group_id)) IS NOT COALESCE((SELECT game_id FROM goals WHERE id = NEW.goal_id), (SELECT game_id FROM cues WHERE id = NEW.cue_id)))
  OR (NEW.slot = 'map' AND COALESCE((SELECT game_id FROM ow_maps WHERE id = NEW.map_id), (SELECT game_id FROM map_groups WHERE id = NEW.map_group_id)) IS NOT (SELECT game_id FROM cues WHERE id = NEW.cue_id))
BEGIN
  SELECT RAISE(ABORT, 'item_scope: the pick is not a hero, group or map of the item''s game');
END;

-- 5. Every goal and every child row is back, and each status landed where it should.
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok) SELECT CASE WHEN
  (SELECT COUNT(*) FROM goals) = (SELECT COUNT(*) FROM _stash_goal_ids)
  AND (SELECT COUNT(*) FROM goals WHERE status = 'live') = (SELECT COUNT(*) FROM _stash_goal_ids WHERE status IN ('active', 'queued'))
  AND (SELECT COUNT(*) FROM goals WHERE status = 'done') = (SELECT COUNT(*) FROM _stash_goal_ids WHERE status = 'done')
  AND (SELECT COUNT(*) FROM goals WHERE status = 'library') = (SELECT COUNT(*) FROM _stash_goal_ids WHERE status = 'library')
  THEN 1 END;
INSERT INTO _check (ok) SELECT CASE WHEN
  (SELECT COUNT(*) FROM lessons WHERE goal_id IS NOT NULL) = (SELECT COUNT(*) FROM _stash_lessons)
  AND (SELECT COUNT(*) FROM suggestions WHERE goal_id IS NOT NULL) = (SELECT COUNT(*) FROM _stash_suggestions)
  AND (SELECT COUNT(*) FROM item_provenance WHERE goal_id IS NOT NULL) = (SELECT COUNT(*) FROM _stash_item_provenance)
  AND (SELECT COUNT(*) FROM goal_counts) = (SELECT COUNT(*) FROM _stash_goal_counts)
  AND (SELECT COUNT(*) FROM item_scope WHERE goal_id IS NOT NULL) = (SELECT COUNT(*) FROM _stash_item_scope)
  AND (SELECT COUNT(*) FROM match_heroes WHERE goal_id IS NOT NULL) = (SELECT COUNT(*) FROM _stash_match_hero_goals)
  THEN 1 END;
DROP TABLE _check;

DROP TABLE _stash_goal_ids;
DROP TABLE _stash_lessons;
DROP TABLE _stash_suggestions;
DROP TABLE _stash_item_provenance;
DROP TABLE _stash_goal_counts;
DROP TABLE _stash_item_scope;
DROP TABLE _stash_match_hero_goals;
