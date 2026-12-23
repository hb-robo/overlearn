-- Rebuild users (Hayden, 2026-12-22): email becomes nullable, so an account
-- that signed up with a handle and password has NO email instead of a made-up
-- one ending in @no-email.invalid. The settings and one-time flags that moved to
-- user_settings and user_flags in 0065 leave the table for good.
--
-- SQLite can't make a column nullable, so users is rebuilt. Dropping a parent
-- table fires ON DELETE CASCADE and SET NULL in its children, and D1 says that
-- deferring foreign keys does not stop it. The cascade also runs on down the
-- chain (users, then goals, then goal_checks and so on), so the 33 tables
-- below are every table that can be reached from users that way. Each is copied
-- to a _stash_ table and emptied, users is rebuilt, and the rows are put back,
-- parents first. All triggers on those tables are dropped meanwhile (restoring
-- rows must not fire them: users_default_settings would add a second settings
-- row) and created again at the end, exactly as they were. The stash is dropped
-- only after every table is checked to have all its rows back. If anything fails
-- before that, the _stash_ tables still hold the data.
--
-- The test in test/migrations.test.js fails if a table that points at users is
-- missing from this list.

PRAGMA defer_foreign_keys = true;
DROP TABLE IF EXISTS _stash_coach_profiles;
DROP TABLE IF EXISTS _stash_coach_students;
DROP TABLE IF EXISTS _stash_cues;
DROP TABLE IF EXISTS _stash_custom_hero_groups;
DROP TABLE IF EXISTS _stash_follows;
DROP TABLE IF EXISTS _stash_game_accounts;
DROP TABLE IF EXISTS _stash_goals;
DROP TABLE IF EXISTS _stash_matches;
DROP TABLE IF EXISTS _stash_notifications;
DROP TABLE IF EXISTS _stash_rank_snapshots;
DROP TABLE IF EXISTS _stash_sessions;
DROP TABLE IF EXISTS _stash_sources;
DROP TABLE IF EXISTS _stash_suggestion_mutes;
DROP TABLE IF EXISTS _stash_user_badges;
DROP TABLE IF EXISTS _stash_user_flags;
DROP TABLE IF EXISTS _stash_user_settings;
DROP TABLE IF EXISTS _stash_checkins;
DROP TABLE IF EXISTS _stash_coach_profile_picks;
DROP TABLE IF EXISTS _stash_cue_grade_gaps;
DROP TABLE IF EXISTS _stash_cue_grades;
DROP TABLE IF EXISTS _stash_cue_scope;
DROP TABLE IF EXISTS _stash_custom_hero_group_members;
DROP TABLE IF EXISTS _stash_goal_checks;
DROP TABLE IF EXISTS _stash_item_provenance;
DROP TABLE IF EXISTS _stash_lessons;
DROP TABLE IF EXISTS _stash_match_heroes;
DROP TABLE IF EXISTS _stash_match_others;
DROP TABLE IF EXISTS _stash_source_events;
DROP TABLE IF EXISTS _stash_source_notes;
DROP TABLE IF EXISTS _stash_suggestions;
DROP TABLE IF EXISTS _stash_goal_results;
DROP TABLE IF EXISTS _stash_match_hero_parts;
DROP TABLE IF EXISTS _stash_note_mentions;
DROP TABLE IF EXISTS _stash_users;
DROP TABLE IF EXISTS _check;

-- 1. Stash everything the cascade can reach.
CREATE TABLE _stash_coach_profiles AS SELECT * FROM coach_profiles; -- noqa: AM04
CREATE TABLE _stash_coach_students AS SELECT * FROM coach_students; -- noqa: AM04
CREATE TABLE _stash_cues AS SELECT * FROM cues; -- noqa: AM04
CREATE TABLE _stash_custom_hero_groups AS SELECT * FROM custom_hero_groups; -- noqa: AM04
CREATE TABLE _stash_follows AS SELECT * FROM follows; -- noqa: AM04
CREATE TABLE _stash_game_accounts AS SELECT * FROM game_accounts; -- noqa: AM04
CREATE TABLE _stash_goals AS SELECT * FROM goals; -- noqa: AM04
CREATE TABLE _stash_matches AS SELECT * FROM matches; -- noqa: AM04
CREATE TABLE _stash_notifications AS SELECT * FROM notifications; -- noqa: AM04
CREATE TABLE _stash_rank_snapshots AS SELECT * FROM rank_snapshots; -- noqa: AM04
CREATE TABLE _stash_sessions AS SELECT * FROM sessions; -- noqa: AM04
CREATE TABLE _stash_sources AS SELECT * FROM sources; -- noqa: AM04
CREATE TABLE _stash_suggestion_mutes AS SELECT * FROM suggestion_mutes; -- noqa: AM04
CREATE TABLE _stash_user_badges AS SELECT * FROM user_badges; -- noqa: AM04
CREATE TABLE _stash_user_flags AS SELECT * FROM user_flags; -- noqa: AM04
CREATE TABLE _stash_user_settings AS SELECT * FROM user_settings; -- noqa: AM04
CREATE TABLE _stash_checkins AS SELECT * FROM checkins; -- noqa: AM04
CREATE TABLE _stash_coach_profile_picks AS SELECT * FROM coach_profile_picks; -- noqa: AM04
CREATE TABLE _stash_cue_grade_gaps AS SELECT * FROM cue_grade_gaps; -- noqa: AM04
CREATE TABLE _stash_cue_grades AS SELECT * FROM cue_grades; -- noqa: AM04
CREATE TABLE _stash_cue_scope AS SELECT * FROM cue_scope; -- noqa: AM04
CREATE TABLE _stash_custom_hero_group_members AS SELECT * FROM custom_hero_group_members; -- noqa: AM04
CREATE TABLE _stash_goal_checks AS SELECT * FROM goal_checks; -- noqa: AM04
CREATE TABLE _stash_item_provenance AS SELECT * FROM item_provenance; -- noqa: AM04
CREATE TABLE _stash_lessons AS SELECT * FROM lessons; -- noqa: AM04
CREATE TABLE _stash_match_heroes AS SELECT * FROM match_heroes; -- noqa: AM04
CREATE TABLE _stash_match_others AS SELECT * FROM match_others; -- noqa: AM04
CREATE TABLE _stash_source_events AS SELECT * FROM source_events; -- noqa: AM04
CREATE TABLE _stash_source_notes AS SELECT * FROM source_notes; -- noqa: AM04
CREATE TABLE _stash_suggestions AS SELECT * FROM suggestions; -- noqa: AM04
CREATE TABLE _stash_goal_results AS SELECT * FROM goal_results; -- noqa: AM04
CREATE TABLE _stash_match_hero_parts AS SELECT * FROM match_hero_parts; -- noqa: AM04
CREATE TABLE _stash_note_mentions AS SELECT * FROM note_mentions; -- noqa: AM04
CREATE TABLE _stash_users AS SELECT * FROM users; -- noqa: AM04

-- 2. Drop the triggers on those tables (they are created again in step 7).
DROP TRIGGER checkins_game_fixed;
DROP TRIGGER checkins_game_ins;
DROP TRIGGER checkins_game_upd;
DROP TRIGGER coach_students_game_fixed;
DROP TRIGGER cue_grade_gaps_game_ins;
DROP TRIGGER cue_grade_gaps_game_upd;
DROP TRIGGER cue_grades_game_ins;
DROP TRIGGER cue_grades_game_upd;
DROP TRIGGER cue_scope_game_ins;
DROP TRIGGER cues_game_fixed;
DROP TRIGGER cues_game_ins;
DROP TRIGGER cues_game_upd;
DROP TRIGGER goal_checks_game_ins;
DROP TRIGGER goal_results_game_ins;
DROP TRIGGER goal_results_game_upd;
DROP TRIGGER goals_game_fixed;
DROP TRIGGER goals_game_ins;
DROP TRIGGER goals_game_upd;
DROP TRIGGER hero_group_members_game_ins;
DROP TRIGGER hero_group_members_game_upd;
DROP TRIGGER lessons_game_ins;
DROP TRIGGER lessons_game_upd;
DROP TRIGGER match_hero_parts_map_ins;
DROP TRIGGER match_hero_parts_map_upd;
DROP TRIGGER match_heroes_game_ins;
DROP TRIGGER match_heroes_game_upd;
DROP TRIGGER match_others_game_ins;
DROP TRIGGER match_others_game_upd;
DROP TRIGGER matches_game_fixed;
DROP TRIGGER matches_game_ins;
DROP TRIGGER matches_game_upd;
DROP TRIGGER rank_snapshots_game_fixed;
DROP TRIGGER users_default_settings;

-- 3. Empty the stashed tables, children first.
DELETE FROM note_mentions;
DELETE FROM match_hero_parts;
DELETE FROM goal_results;
DELETE FROM suggestions;
DELETE FROM source_notes;
DELETE FROM source_events;
DELETE FROM match_others;
DELETE FROM match_heroes;
DELETE FROM lessons;
DELETE FROM item_provenance;
DELETE FROM goal_checks;
DELETE FROM custom_hero_group_members;
DELETE FROM cue_scope;
DELETE FROM cue_grades;
DELETE FROM cue_grade_gaps;
DELETE FROM coach_profile_picks;
DELETE FROM checkins;
DELETE FROM user_settings;
DELETE FROM user_flags;
DELETE FROM user_badges;
DELETE FROM suggestion_mutes;
DELETE FROM sources;
DELETE FROM sessions;
DELETE FROM rank_snapshots;
DELETE FROM notifications;
DELETE FROM matches;
DELETE FROM goals;
DELETE FROM game_accounts;
DELETE FROM follows;
DELETE FROM custom_hero_groups;
DELETE FROM cues;
DELETE FROM coach_students;
DELETE FROM coach_profiles;

-- 4. Rebuild users: nullable email, no settings or flags, placeholders become NULL.
CREATE TABLE users_new (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE, -- NULL: signed up with a handle and password
  display_name TEXT NOT NULL,
  tz TEXT NOT NULL DEFAULT 'UTC',
  username TEXT,
  banner_goal TEXT,
  twitch TEXT,
  is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1)),
  setup_at TEXT, -- finished /welcome; unfinished accounts are hidden and sent there
  profile_public INTEGER NOT NULL DEFAULT 1,
  password_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

INSERT INTO users_new (id, email, display_name, tz, username, banner_goal, twitch, is_admin, setup_at, profile_public, password_hash, created_at, updated_at)
SELECT
  id,
  CASE WHEN email LIKE '%@no-email.invalid' THEN NULL ELSE email END,
  display_name, tz, username, banner_goal, twitch, is_admin, setup_at, profile_public, password_hash, created_at, updated_at
FROM users;

DROP TABLE users;
ALTER TABLE users_new RENAME TO users;
CREATE UNIQUE INDEX users_username_idx ON users (username COLLATE NOCASE) WHERE username IS NOT NULL;

-- 5. Put the rows back, parents first.
INSERT INTO coach_profiles SELECT * FROM _stash_coach_profiles; -- noqa: AM04
INSERT INTO coach_students SELECT * FROM _stash_coach_students; -- noqa: AM04
INSERT INTO cues SELECT * FROM _stash_cues; -- noqa: AM04
INSERT INTO custom_hero_groups SELECT * FROM _stash_custom_hero_groups; -- noqa: AM04
INSERT INTO follows SELECT * FROM _stash_follows; -- noqa: AM04
INSERT INTO game_accounts SELECT * FROM _stash_game_accounts; -- noqa: AM04
INSERT INTO goals SELECT * FROM _stash_goals; -- noqa: AM04
INSERT INTO matches SELECT * FROM _stash_matches; -- noqa: AM04
INSERT INTO notifications SELECT * FROM _stash_notifications; -- noqa: AM04
INSERT INTO rank_snapshots SELECT * FROM _stash_rank_snapshots; -- noqa: AM04
INSERT INTO sessions SELECT * FROM _stash_sessions; -- noqa: AM04
INSERT INTO sources SELECT * FROM _stash_sources; -- noqa: AM04
INSERT INTO suggestion_mutes SELECT * FROM _stash_suggestion_mutes; -- noqa: AM04
INSERT INTO user_badges SELECT * FROM _stash_user_badges; -- noqa: AM04
INSERT INTO user_flags SELECT * FROM _stash_user_flags; -- noqa: AM04
INSERT INTO user_settings SELECT * FROM _stash_user_settings; -- noqa: AM04
INSERT INTO checkins SELECT * FROM _stash_checkins; -- noqa: AM04
INSERT INTO coach_profile_picks SELECT * FROM _stash_coach_profile_picks; -- noqa: AM04
INSERT INTO cue_grade_gaps SELECT * FROM _stash_cue_grade_gaps; -- noqa: AM04
INSERT INTO cue_grades SELECT * FROM _stash_cue_grades; -- noqa: AM04
INSERT INTO cue_scope SELECT * FROM _stash_cue_scope; -- noqa: AM04
INSERT INTO custom_hero_group_members SELECT * FROM _stash_custom_hero_group_members; -- noqa: AM04
INSERT INTO goal_checks SELECT * FROM _stash_goal_checks; -- noqa: AM04
INSERT INTO item_provenance SELECT * FROM _stash_item_provenance; -- noqa: AM04
INSERT INTO lessons SELECT * FROM _stash_lessons; -- noqa: AM04
INSERT INTO match_heroes SELECT * FROM _stash_match_heroes; -- noqa: AM04
INSERT INTO match_others SELECT * FROM _stash_match_others; -- noqa: AM04
INSERT INTO source_events SELECT * FROM _stash_source_events; -- noqa: AM04
INSERT INTO source_notes SELECT * FROM _stash_source_notes; -- noqa: AM04
INSERT INTO suggestions SELECT * FROM _stash_suggestions; -- noqa: AM04
INSERT INTO goal_results SELECT * FROM _stash_goal_results; -- noqa: AM04
INSERT INTO match_hero_parts SELECT * FROM _stash_match_hero_parts; -- noqa: AM04
INSERT INTO note_mentions SELECT * FROM _stash_note_mentions; -- noqa: AM04

-- 6. Every table must have all its rows back, or the next statement fails and the migration stops.
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok) SELECT
  CASE WHEN
    (SELECT COUNT(*) FROM coach_profiles) = (SELECT COUNT(*) FROM _stash_coach_profiles)
    AND     (SELECT COUNT(*) FROM coach_students) = (SELECT COUNT(*) FROM _stash_coach_students)
    AND     (SELECT COUNT(*) FROM cues) = (SELECT COUNT(*) FROM _stash_cues)
    AND     (SELECT COUNT(*) FROM custom_hero_groups) = (SELECT COUNT(*) FROM _stash_custom_hero_groups)
    AND     (SELECT COUNT(*) FROM follows) = (SELECT COUNT(*) FROM _stash_follows)
    AND     (SELECT COUNT(*) FROM game_accounts) = (SELECT COUNT(*) FROM _stash_game_accounts)
    AND     (SELECT COUNT(*) FROM goals) = (SELECT COUNT(*) FROM _stash_goals)
    AND     (SELECT COUNT(*) FROM matches) = (SELECT COUNT(*) FROM _stash_matches)
    AND     (SELECT COUNT(*) FROM notifications) = (SELECT COUNT(*) FROM _stash_notifications)
    AND     (SELECT COUNT(*) FROM rank_snapshots) = (SELECT COUNT(*) FROM _stash_rank_snapshots)
    AND     (SELECT COUNT(*) FROM sessions) = (SELECT COUNT(*) FROM _stash_sessions)
    AND     (SELECT COUNT(*) FROM sources) = (SELECT COUNT(*) FROM _stash_sources)
    AND     (SELECT COUNT(*) FROM suggestion_mutes) = (SELECT COUNT(*) FROM _stash_suggestion_mutes)
    AND     (SELECT COUNT(*) FROM user_badges) = (SELECT COUNT(*) FROM _stash_user_badges)
    AND     (SELECT COUNT(*) FROM user_flags) = (SELECT COUNT(*) FROM _stash_user_flags)
    AND     (SELECT COUNT(*) FROM user_settings) = (SELECT COUNT(*) FROM _stash_user_settings)
    AND     (SELECT COUNT(*) FROM checkins) = (SELECT COUNT(*) FROM _stash_checkins)
    AND     (SELECT COUNT(*) FROM coach_profile_picks) = (SELECT COUNT(*) FROM _stash_coach_profile_picks)
    AND     (SELECT COUNT(*) FROM cue_grade_gaps) = (SELECT COUNT(*) FROM _stash_cue_grade_gaps)
    AND     (SELECT COUNT(*) FROM cue_grades) = (SELECT COUNT(*) FROM _stash_cue_grades)
    AND     (SELECT COUNT(*) FROM cue_scope) = (SELECT COUNT(*) FROM _stash_cue_scope)
    AND     (SELECT COUNT(*) FROM custom_hero_group_members) = (SELECT COUNT(*) FROM _stash_custom_hero_group_members)
    AND     (SELECT COUNT(*) FROM goal_checks) = (SELECT COUNT(*) FROM _stash_goal_checks)
    AND     (SELECT COUNT(*) FROM item_provenance) = (SELECT COUNT(*) FROM _stash_item_provenance)
    AND     (SELECT COUNT(*) FROM lessons) = (SELECT COUNT(*) FROM _stash_lessons)
    AND     (SELECT COUNT(*) FROM match_heroes) = (SELECT COUNT(*) FROM _stash_match_heroes)
    AND     (SELECT COUNT(*) FROM match_others) = (SELECT COUNT(*) FROM _stash_match_others)
    AND     (SELECT COUNT(*) FROM source_events) = (SELECT COUNT(*) FROM _stash_source_events)
    AND     (SELECT COUNT(*) FROM source_notes) = (SELECT COUNT(*) FROM _stash_source_notes)
    AND     (SELECT COUNT(*) FROM suggestions) = (SELECT COUNT(*) FROM _stash_suggestions)
    AND     (SELECT COUNT(*) FROM goal_results) = (SELECT COUNT(*) FROM _stash_goal_results)
    AND     (SELECT COUNT(*) FROM match_hero_parts) = (SELECT COUNT(*) FROM _stash_match_hero_parts)
    AND     (SELECT COUNT(*) FROM note_mentions) = (SELECT COUNT(*) FROM _stash_note_mentions)
    AND     (SELECT COUNT(*) FROM users) = (SELECT COUNT(*) FROM _stash_users)
  THEN 1 END;
DROP TABLE _check;

-- 7. The triggers, as they were.
CREATE TRIGGER checkins_game_fixed BEFORE UPDATE OF game_id ON checkins
FOR EACH ROW WHEN NEW.game_id IS NOT OLD.game_id
BEGIN
  SELECT RAISE(ABORT, 'checkins: game_id cannot change');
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
CREATE TRIGGER coach_students_game_fixed BEFORE UPDATE OF game_id ON coach_students
FOR EACH ROW WHEN NEW.game_id IS NOT OLD.game_id
BEGIN
  SELECT RAISE(ABORT, 'coach_students: game_id cannot change');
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
CREATE TRIGGER cue_scope_game_ins BEFORE INSERT ON cue_scope
FOR EACH ROW WHEN
  (NEW.slot <> 'map' AND (SELECT game_id FROM scope_refs WHERE id = NEW.ref_id) IS NOT (SELECT game_id FROM cues WHERE id = NEW.cue_id))
  OR (NEW.slot = 'map' AND COALESCE((SELECT game_id FROM ow_maps WHERE id = NEW.ref_id), (SELECT game_id FROM map_groups WHERE id = NEW.ref_id)) IS NOT (SELECT game_id FROM cues WHERE id = NEW.cue_id))
BEGIN
  SELECT RAISE(ABORT, 'cue_scope: the pick is not a hero, group or map of the cue''s game');
END;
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
CREATE TRIGGER goals_game_fixed BEFORE UPDATE OF game_id ON goals
FOR EACH ROW WHEN NEW.game_id IS NOT OLD.game_id
BEGIN
  SELECT RAISE(ABORT, 'goals: game_id cannot change');
END;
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
CREATE TRIGGER hero_group_members_game_ins BEFORE INSERT ON "custom_hero_group_members"
FOR EACH ROW WHEN (SELECT game_id FROM "ow_heroes" WHERE id = NEW.hero_id) IS NOT (SELECT game_id FROM "custom_hero_groups" WHERE id = NEW.group_id)
BEGIN
  SELECT RAISE(ABORT, 'hero_group_members: hero is from another game than the group');
END;
CREATE TRIGGER hero_group_members_game_upd BEFORE UPDATE OF hero_id, group_id ON "custom_hero_group_members"
FOR EACH ROW WHEN (SELECT game_id FROM "ow_heroes" WHERE id = NEW.hero_id) IS NOT (SELECT game_id FROM "custom_hero_groups" WHERE id = NEW.group_id)
BEGIN
  SELECT RAISE(ABORT, 'hero_group_members: hero is from another game than the group');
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
CREATE TRIGGER match_hero_parts_map_ins BEFORE INSERT ON match_hero_parts
FOR EACH ROW WHEN (SELECT map_id FROM "ow_map_parts" WHERE id = NEW.part_id) IS NOT
  (SELECT m.map_id FROM match_heroes mh JOIN matches m ON m.id = mh.match_id WHERE mh.id = NEW.match_hero_id)
BEGIN
  SELECT RAISE(ABORT, 'match_hero_parts: the part is not on the map of the match');
END;
CREATE TRIGGER match_hero_parts_map_upd BEFORE UPDATE ON match_hero_parts
FOR EACH ROW WHEN (SELECT map_id FROM "ow_map_parts" WHERE id = NEW.part_id) IS NOT
  (SELECT m.map_id FROM match_heroes mh JOIN matches m ON m.id = mh.match_id WHERE mh.id = NEW.match_hero_id)
BEGIN
  SELECT RAISE(ABORT, 'match_hero_parts: the part is not on the map of the match');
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
CREATE TRIGGER match_others_game_ins BEFORE INSERT ON match_others
FOR EACH ROW WHEN (SELECT game_id FROM "ow_heroes" WHERE id = NEW.hero_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (NEW.part_id IS NOT NULL AND (SELECT map_id FROM "ow_map_parts" WHERE id = NEW.part_id) IS NOT (SELECT map_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'match_others: hero is from another game, or the part is not on the map of the match');
END;
CREATE TRIGGER match_others_game_upd BEFORE UPDATE OF match_id, hero_id, part_id ON match_others
FOR EACH ROW WHEN (SELECT game_id FROM "ow_heroes" WHERE id = NEW.hero_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (NEW.part_id IS NOT NULL AND (SELECT map_id FROM "ow_map_parts" WHERE id = NEW.part_id) IS NOT (SELECT map_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'match_others: hero is from another game, or the part is not on the map of the match');
END;
CREATE TRIGGER matches_game_fixed BEFORE UPDATE OF game_id ON matches
FOR EACH ROW WHEN NEW.game_id IS NOT OLD.game_id
BEGIN
  SELECT RAISE(ABORT, 'matches: game_id cannot change');
END;
CREATE TRIGGER matches_game_ins BEFORE INSERT ON matches
FOR EACH ROW WHEN (SELECT game_id FROM "ow_maps" WHERE id = NEW.map_id) IS NOT NEW.game_id
    OR (SELECT game_id FROM "ow_game_modes" WHERE id = NEW.mode_id) IS NOT NEW.game_id
    OR (NEW.format_id IS NOT NULL AND (SELECT game_id FROM "ow_game_formats" WHERE id = NEW.format_id) IS NOT NEW.game_id)
BEGIN
  SELECT RAISE(ABORT, 'matches: map, mode or format is from another game');
END;
CREATE TRIGGER matches_game_upd BEFORE UPDATE OF map_id, mode_id, format_id ON matches
FOR EACH ROW WHEN (SELECT game_id FROM "ow_maps" WHERE id = NEW.map_id) IS NOT NEW.game_id
    OR (SELECT game_id FROM "ow_game_modes" WHERE id = NEW.mode_id) IS NOT NEW.game_id
    OR (NEW.format_id IS NOT NULL AND (SELECT game_id FROM "ow_game_formats" WHERE id = NEW.format_id) IS NOT NEW.game_id)
BEGIN
  SELECT RAISE(ABORT, 'matches: map, mode or format is from another game');
END;
CREATE TRIGGER rank_snapshots_game_fixed BEFORE UPDATE OF game_id ON rank_snapshots
FOR EACH ROW WHEN NEW.game_id IS NOT OLD.game_id
BEGIN
  SELECT RAISE(ABORT, 'rank_snapshots: game_id cannot change');
END;
CREATE TRIGGER users_default_settings AFTER INSERT ON users
BEGIN
  INSERT INTO user_settings (user_id) VALUES (NEW.id);
END;

-- 8. The stash is no longer needed.
DROP TABLE _stash_coach_profiles;
DROP TABLE _stash_coach_students;
DROP TABLE _stash_cues;
DROP TABLE _stash_custom_hero_groups;
DROP TABLE _stash_follows;
DROP TABLE _stash_game_accounts;
DROP TABLE _stash_goals;
DROP TABLE _stash_matches;
DROP TABLE _stash_notifications;
DROP TABLE _stash_rank_snapshots;
DROP TABLE _stash_sessions;
DROP TABLE _stash_sources;
DROP TABLE _stash_suggestion_mutes;
DROP TABLE _stash_user_badges;
DROP TABLE _stash_user_flags;
DROP TABLE _stash_user_settings;
DROP TABLE _stash_checkins;
DROP TABLE _stash_coach_profile_picks;
DROP TABLE _stash_cue_grade_gaps;
DROP TABLE _stash_cue_grades;
DROP TABLE _stash_cue_scope;
DROP TABLE _stash_custom_hero_group_members;
DROP TABLE _stash_goal_checks;
DROP TABLE _stash_item_provenance;
DROP TABLE _stash_lessons;
DROP TABLE _stash_match_heroes;
DROP TABLE _stash_match_others;
DROP TABLE _stash_source_events;
DROP TABLE _stash_source_notes;
DROP TABLE _stash_suggestions;
DROP TABLE _stash_goal_results;
DROP TABLE _stash_match_hero_parts;
DROP TABLE _stash_note_mentions;
DROP TABLE _stash_users;
