-- Game consistency. Every practice row has a game_id, and everything it
-- points at (heroes, groups, maps, parts, modes, positions, goals, cues) must
-- be from that same game. A foreign key can't say that in SQLite, so these
-- triggers do. Each check runs on INSERT and on UPDATE of the columns it reads.
-- A row's game_id never changes after insert; move work by copying it.

-- Ids a scope slot (goals.scope_ref, cues.me_ref / ally_ref / enemy_ref) can
-- hold, with their game.
CREATE VIEW scope_refs AS
  SELECT id, game_id, 'hero' AS kind FROM heroes
  UNION ALL
  SELECT id, game_id, 'group' AS kind FROM hero_groups;

-- hero_group_members
CREATE TRIGGER hero_group_members_game_ins BEFORE INSERT ON hero_group_members
FOR EACH ROW WHEN (SELECT game_id FROM heroes WHERE id = NEW.hero_id) IS NOT (SELECT game_id FROM hero_groups WHERE id = NEW.group_id)
BEGIN
  SELECT RAISE(ABORT, 'hero_group_members: hero is from another game than the group');
END;
CREATE TRIGGER hero_group_members_game_upd BEFORE UPDATE OF hero_id, group_id ON hero_group_members
FOR EACH ROW WHEN (SELECT game_id FROM heroes WHERE id = NEW.hero_id) IS NOT (SELECT game_id FROM hero_groups WHERE id = NEW.group_id)
BEGIN
  SELECT RAISE(ABORT, 'hero_group_members: hero is from another game than the group');
END;

-- matches
CREATE TRIGGER matches_game_ins BEFORE INSERT ON matches
FOR EACH ROW WHEN (SELECT game_id FROM maps WHERE id = NEW.map_id) IS NOT NEW.game_id
    OR (SELECT game_id FROM game_modes WHERE id = NEW.mode_id) IS NOT NEW.game_id
    OR (NEW.format_id IS NOT NULL AND (SELECT game_id FROM game_formats WHERE id = NEW.format_id) IS NOT NEW.game_id)
BEGIN
  SELECT RAISE(ABORT, 'matches: map, mode or format is from another game');
END;
CREATE TRIGGER matches_game_upd BEFORE UPDATE OF map_id, mode_id, format_id ON matches
FOR EACH ROW WHEN (SELECT game_id FROM maps WHERE id = NEW.map_id) IS NOT NEW.game_id
    OR (SELECT game_id FROM game_modes WHERE id = NEW.mode_id) IS NOT NEW.game_id
    OR (NEW.format_id IS NOT NULL AND (SELECT game_id FROM game_formats WHERE id = NEW.format_id) IS NOT NEW.game_id)
BEGIN
  SELECT RAISE(ABORT, 'matches: map, mode or format is from another game');
END;

-- match_heroes
CREATE TRIGGER match_heroes_game_ins BEFORE INSERT ON match_heroes
FOR EACH ROW WHEN (SELECT game_id FROM heroes WHERE id = NEW.hero_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (NEW.part_id IS NOT NULL AND (SELECT map_id FROM map_parts WHERE id = NEW.part_id) IS NOT (SELECT map_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.position_id IS NOT NULL AND (SELECT game_id FROM game_positions WHERE id = NEW.position_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.goal_id IS NOT NULL AND (SELECT game_id FROM goals WHERE id = NEW.goal_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'match_heroes: hero, position or goal is from another game, or the part is not on the map of the match');
END;
CREATE TRIGGER match_heroes_game_upd BEFORE UPDATE OF match_id, hero_id, part_id, position_id, goal_id ON match_heroes
FOR EACH ROW WHEN (SELECT game_id FROM heroes WHERE id = NEW.hero_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (NEW.part_id IS NOT NULL AND (SELECT map_id FROM map_parts WHERE id = NEW.part_id) IS NOT (SELECT map_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.position_id IS NOT NULL AND (SELECT game_id FROM game_positions WHERE id = NEW.position_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.goal_id IS NOT NULL AND (SELECT game_id FROM goals WHERE id = NEW.goal_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'match_heroes: hero, position or goal is from another game, or the part is not on the map of the match');
END;

-- match_others
CREATE TRIGGER match_others_game_ins BEFORE INSERT ON match_others
FOR EACH ROW WHEN (SELECT game_id FROM heroes WHERE id = NEW.hero_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (NEW.part_id IS NOT NULL AND (SELECT map_id FROM map_parts WHERE id = NEW.part_id) IS NOT (SELECT map_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'match_others: hero is from another game, or the part is not on the map of the match');
END;
CREATE TRIGGER match_others_game_upd BEFORE UPDATE OF match_id, hero_id, part_id ON match_others
FOR EACH ROW WHEN (SELECT game_id FROM heroes WHERE id = NEW.hero_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
    OR (NEW.part_id IS NOT NULL AND (SELECT map_id FROM map_parts WHERE id = NEW.part_id) IS NOT (SELECT map_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'match_others: hero is from another game, or the part is not on the map of the match');
END;

-- goals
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

-- cues
CREATE TRIGGER cues_game_ins BEFORE INSERT ON cues
FOR EACH ROW WHEN (NEW.me_ref IS NOT NULL AND (SELECT game_id FROM scope_refs WHERE id = NEW.me_ref) IS NOT NEW.game_id)
    OR (NEW.ally_ref IS NOT NULL AND (SELECT game_id FROM scope_refs WHERE id = NEW.ally_ref) IS NOT NEW.game_id)
    OR (NEW.enemy_ref IS NOT NULL AND (SELECT game_id FROM scope_refs WHERE id = NEW.enemy_ref) IS NOT NEW.game_id)
    OR (NEW.map_id IS NOT NULL AND (SELECT game_id FROM maps WHERE id = NEW.map_id) IS NOT NEW.game_id)
    OR (NEW.part_id IS NOT NULL AND (SELECT m.game_id FROM map_parts p JOIN maps m ON m.id = p.map_id WHERE p.id = NEW.part_id) IS NOT NEW.game_id)
    OR (NEW.part_id IS NOT NULL AND NEW.map_id IS NOT NULL AND (SELECT map_id FROM map_parts WHERE id = NEW.part_id) IS NOT NEW.map_id)
BEGIN
  SELECT RAISE(ABORT, 'cues: a scope slot is from another game, or the part is not on the map of the cue');
END;
CREATE TRIGGER cues_game_upd BEFORE UPDATE OF me_ref, ally_ref, enemy_ref, map_id, part_id ON cues
FOR EACH ROW WHEN (NEW.me_ref IS NOT NULL AND (SELECT game_id FROM scope_refs WHERE id = NEW.me_ref) IS NOT NEW.game_id)
    OR (NEW.ally_ref IS NOT NULL AND (SELECT game_id FROM scope_refs WHERE id = NEW.ally_ref) IS NOT NEW.game_id)
    OR (NEW.enemy_ref IS NOT NULL AND (SELECT game_id FROM scope_refs WHERE id = NEW.enemy_ref) IS NOT NEW.game_id)
    OR (NEW.map_id IS NOT NULL AND (SELECT game_id FROM maps WHERE id = NEW.map_id) IS NOT NEW.game_id)
    OR (NEW.part_id IS NOT NULL AND (SELECT m.game_id FROM map_parts p JOIN maps m ON m.id = p.map_id WHERE p.id = NEW.part_id) IS NOT NEW.game_id)
    OR (NEW.part_id IS NOT NULL AND NEW.map_id IS NOT NULL AND (SELECT map_id FROM map_parts WHERE id = NEW.part_id) IS NOT NEW.map_id)
BEGIN
  SELECT RAISE(ABORT, 'cues: a scope slot is from another game, or the part is not on the map of the cue');
END;

-- goal_results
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

-- cue_grades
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

-- cue_grade_gaps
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

-- lessons
CREATE TRIGGER lessons_game_ins BEFORE INSERT ON lessons
FOR EACH ROW WHEN (SELECT game_id FROM cues WHERE id = NEW.cue_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'lessons: cue is from another game than the match');
END;
CREATE TRIGGER lessons_game_upd BEFORE UPDATE OF cue_id, match_id ON lessons
FOR EACH ROW WHEN (SELECT game_id FROM cues WHERE id = NEW.cue_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'lessons: cue is from another game than the match');
END;

-- checkins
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

-- game_id is set once.
CREATE TRIGGER matches_game_fixed BEFORE UPDATE OF game_id ON matches
FOR EACH ROW WHEN NEW.game_id IS NOT OLD.game_id
BEGIN
  SELECT RAISE(ABORT, 'matches: game_id cannot change');
END;
CREATE TRIGGER goals_game_fixed BEFORE UPDATE OF game_id ON goals
FOR EACH ROW WHEN NEW.game_id IS NOT OLD.game_id
BEGIN
  SELECT RAISE(ABORT, 'goals: game_id cannot change');
END;
CREATE TRIGGER cues_game_fixed BEFORE UPDATE OF game_id ON cues
FOR EACH ROW WHEN NEW.game_id IS NOT OLD.game_id
BEGIN
  SELECT RAISE(ABORT, 'cues: game_id cannot change');
END;
CREATE TRIGGER checkins_game_fixed BEFORE UPDATE OF game_id ON checkins
FOR EACH ROW WHEN NEW.game_id IS NOT OLD.game_id
BEGIN
  SELECT RAISE(ABORT, 'checkins: game_id cannot change');
END;
CREATE TRIGGER rank_snapshots_game_fixed BEFORE UPDATE OF game_id ON rank_snapshots
FOR EACH ROW WHEN NEW.game_id IS NOT OLD.game_id
BEGIN
  SELECT RAISE(ABORT, 'rank_snapshots: game_id cannot change');
END;
CREATE TRIGGER coach_students_game_fixed BEFORE UPDATE OF game_id ON coach_students
FOR EACH ROW WHEN NEW.game_id IS NOT OLD.game_id
BEGIN
  SELECT RAISE(ABORT, 'coach_students: game_id cannot change');
END;
