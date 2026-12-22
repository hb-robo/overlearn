-- Three cleanups (Hayden, 2026-12-22), one migration:
--
--   1. note_mentions is dropped. It was meant to index the heroes, maps and
--      parts a goal-result note mentions (0004) and nothing ever wrote to it.
--   2. goal_counts replaces goal_results and goal_checks. Both stored "how many
--      times did this goal go right in this game"; they were two tables only
--      because goal_results.match_hero_id is unique (one goal per hero played),
--      so a spot check on a done goal had nowhere to go.
--        kind 'focus'  the goal the hero carried into the game (was goal_results)
--        kind 'check'  an unannounced spot check of a done goal on a hero who
--                      fits it (was goal_checks); total = 0 means "didn't come
--                      up for this hero", which the player can leave it at
--      A focus count hangs off match_hero_id (editing a game rewrites its hero
--      rows and their counts with them). A spot check names the hero by hero_id
--      instead, so it survives that rewrite like goal_checks did. Old
--      goal_checks rows had no hero, so they come over with hero_id NULL; new
--      spot checks always name one. goal_results and goal_checks
--      are left as they are (frozen, never written again) so a code revert still
--      has its data; a later migration drops them.
--   3. sources.game_id becomes a real foreign key to games. SQLite can't add one
--      to an existing column, so sources is rebuilt. Dropping a parent table
--      cascades into its children even with deferred keys (D1 documents this), so
--      the three tables that point at sources are stashed, emptied and put back,
--      exactly as 0066 does for users.
--
-- The test in test/migrations.test.js fails if a table that points at sources
-- is missing from the stash list below.

-- Stop before touching anything if a source names a game that doesn't exist.
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok)
SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM sources WHERE sources.game_id NOT IN (SELECT games.id FROM games)) THEN 1 END;
DROP TABLE _check;

PRAGMA defer_foreign_keys = true;
DROP TABLE IF EXISTS _stash_item_provenance;
DROP TABLE IF EXISTS _stash_source_events;
DROP TABLE IF EXISTS _stash_source_notes;
DROP TABLE IF EXISTS _stash_sources;

-- 1. The dead table.
DROP TABLE note_mentions;

-- 2. goal_counts.
CREATE TABLE goal_counts (
  id            TEXT PRIMARY KEY,
  match_id      TEXT NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  match_hero_id TEXT REFERENCES match_heroes (id) ON DELETE CASCADE, -- focus counts
  hero_id       TEXT REFERENCES ow_heroes (id), -- spot checks: the hero it was about
  goal_id       TEXT NOT NULL REFERENCES goals (id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('focus', 'check')),
  correct       INTEGER NOT NULL CHECK (correct >= 0),
  total         INTEGER NOT NULL CHECK (total >= 0),
  note          TEXT, -- the only free text in a review; focus counts only
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  CHECK (correct <= total),
  CHECK ((kind = 'focus' AND match_hero_id IS NOT NULL AND hero_id IS NULL) OR (kind = 'check' AND match_hero_id IS NULL AND note IS NULL))
);
-- A hero carries one goal; a goal is spot-checked once per hero per game.
-- Spot checks from before this table have no hero: one per goal per game.
CREATE UNIQUE INDEX goal_counts_focus ON goal_counts (match_hero_id) WHERE kind = 'focus';
CREATE UNIQUE INDEX goal_counts_check_hero ON goal_counts (match_id, goal_id, hero_id) WHERE kind = 'check' AND hero_id IS NOT NULL;
CREATE UNIQUE INDEX goal_counts_check_game ON goal_counts (match_id, goal_id) WHERE kind = 'check' AND hero_id IS NULL;
CREATE INDEX goal_counts_goal ON goal_counts (goal_id, kind);
CREATE INDEX goal_counts_match ON goal_counts (match_id);

INSERT INTO goal_counts (id, match_id, match_hero_id, goal_id, kind, correct, total, note, created_at)
SELECT r.id, mh.match_id, r.match_hero_id, r.goal_id, 'focus', r.correct, r.total, r.note, r.created_at
FROM goal_results r JOIN match_heroes mh ON mh.id = r.match_hero_id;
INSERT INTO goal_counts (id, match_id, hero_id, goal_id, kind, correct, total, note, created_at)
SELECT id, match_id, NULL, goal_id, 'check', correct, total, NULL, created_at
FROM goal_checks;

-- The same game-consistency rules the two old tables had, plus: the hero a
-- count names was played in the game it names.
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
CREATE TRIGGER goal_counts_hero_ins BEFORE INSERT ON goal_counts
FOR EACH ROW WHEN (NEW.match_hero_id IS NOT NULL AND (SELECT match_id FROM match_heroes WHERE id = NEW.match_hero_id) IS NOT NEW.match_id)
  OR (NEW.hero_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM match_heroes WHERE match_id = NEW.match_id AND hero_id = NEW.hero_id))
BEGIN
  SELECT RAISE(ABORT, 'goal_counts: hero was not played in that match');
END;
CREATE TRIGGER goal_counts_hero_upd BEFORE UPDATE OF match_id, match_hero_id ON goal_counts
FOR EACH ROW WHEN NEW.match_hero_id IS NOT NULL AND (SELECT match_id FROM match_heroes WHERE id = NEW.match_hero_id) IS NOT NEW.match_id
BEGIN
  SELECT RAISE(ABORT, 'goal_counts: hero was not played in that match');
END;

-- 3. sources, with a real game_id key.
CREATE TABLE _stash_item_provenance AS SELECT * FROM item_provenance; -- noqa: AM04
CREATE TABLE _stash_source_events AS SELECT * FROM source_events; -- noqa: AM04
CREATE TABLE _stash_source_notes AS SELECT * FROM source_notes; -- noqa: AM04
CREATE TABLE _stash_sources AS SELECT * FROM sources; -- noqa: AM04

DELETE FROM item_provenance;
DELETE FROM source_events;
DELETE FROM source_notes;

CREATE TABLE sources_new (
  id                 TEXT PRIMARY KEY,
  user_id            TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  game_id            TEXT NOT NULL REFERENCES games (id),
  title              TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  url                TEXT CHECK (url IS NULL OR length(url) <= 500),
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  preview_image      TEXT CHECK (preview_image IS NULL OR length(preview_image) <= 500),
  preview_title      TEXT CHECK (preview_title IS NULL OR length(preview_title) <= 200),
  preview_desc       TEXT CHECK (preview_desc IS NULL OR length(preview_desc) <= 300),
  preview_checked_at TEXT,
  listed             INTEGER NOT NULL DEFAULT 1 CHECK (listed IN (0, 1))
);
INSERT INTO sources_new (id, user_id, game_id, title, url, created_at, updated_at, preview_image, preview_title, preview_desc, preview_checked_at, listed)
SELECT id, user_id, game_id, title, url, created_at, updated_at, preview_image, preview_title, preview_desc, preview_checked_at, listed
FROM _stash_sources;
DROP TABLE sources;
ALTER TABLE sources_new RENAME TO sources;
CREATE INDEX sources_user ON sources (user_id, game_id, created_at DESC);

INSERT INTO source_notes SELECT * FROM _stash_source_notes; -- noqa: AM04
INSERT INTO source_events SELECT * FROM _stash_source_events; -- noqa: AM04
INSERT INTO item_provenance SELECT * FROM _stash_item_provenance; -- noqa: AM04

-- Every row is back, and every old count is in goal_counts; otherwise stop
-- here with the stash still in place.
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok)
SELECT CASE WHEN
        (SELECT COUNT(*) FROM sources) = (SELECT COUNT(*) FROM _stash_sources)
  AND   (SELECT COUNT(*) FROM source_notes) = (SELECT COUNT(*) FROM _stash_source_notes)
  AND   (SELECT COUNT(*) FROM source_events) = (SELECT COUNT(*) FROM _stash_source_events)
  AND   (SELECT COUNT(*) FROM item_provenance) = (SELECT COUNT(*) FROM _stash_item_provenance)
  AND   (SELECT COUNT(*) FROM goal_counts WHERE kind = 'focus') = (SELECT COUNT(*) FROM goal_results)
  AND   (SELECT COUNT(*) FROM goal_counts WHERE kind = 'check') = (SELECT COUNT(*) FROM goal_checks)
  THEN 1 END;
DROP TABLE _check;

DROP TABLE _stash_item_provenance;
DROP TABLE _stash_source_events;
DROP TABLE _stash_source_notes;
DROP TABLE _stash_sources;
