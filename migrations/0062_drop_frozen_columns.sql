-- The contract step of two earlier expand steps:
--  * cues.me_ref, ally_ref, enemy_ref, map_ref and map_id were frozen when the
--    scope moved into cue_scope (0059). Nothing reads or writes them.
--  * match_heroes.part_id was emptied when parts moved to match_hero_parts
--    (0009); nothing writes it. The migration stops if any row still has one.
-- DROP COLUMN only touches the one table, so nothing that points at cues or
-- match_heroes is rebuilt and no child rows can cascade away.

DROP TABLE IF EXISTS _check;
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok) SELECT CASE WHEN EXISTS (SELECT 1 FROM match_heroes WHERE part_id IS NOT NULL) THEN NULL ELSE 1 END;
DROP TABLE _check;

ALTER TABLE cues DROP COLUMN me_ref;
ALTER TABLE cues DROP COLUMN ally_ref;
ALTER TABLE cues DROP COLUMN enemy_ref;
ALTER TABLE cues DROP COLUMN map_ref;
ALTER TABLE cues DROP COLUMN map_id;

-- The match_heroes triggers name part_id, so they go first and come back
-- without the part check (match_hero_parts has its own).
DROP TRIGGER match_heroes_game_ins;
DROP TRIGGER match_heroes_game_upd;
ALTER TABLE match_heroes DROP COLUMN part_id;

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
