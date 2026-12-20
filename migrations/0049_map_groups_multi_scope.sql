-- Map groups, like hero groups: a named set of maps a cue can scope to.
-- A group with mode_id is that game mode itself (Escort, Control, ...): its
-- members are every map of the mode, so new maps join it automatically.
-- Other groups (mode_id NULL) list their maps in map_group_members.
CREATE TABLE map_groups (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games (id),
  mode_id TEXT REFERENCES game_modes (id),
  name TEXT NOT NULL,
  archived_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE TABLE map_group_members (
  group_id TEXT NOT NULL REFERENCES map_groups (id) ON DELETE CASCADE,
  map_id TEXT NOT NULL REFERENCES maps (id),
  PRIMARY KEY (group_id, map_id)
);

-- First groups: one per game mode that has maps.
INSERT INTO map_groups (id, game_id, mode_id, name)
SELECT 'mg' || md.id, md.game_id, md.id, md.name FROM game_modes md
WHERE EXISTS (SELECT 1 FROM maps m WHERE m.mode_id = md.id);

-- A cue's map can now be several maps and/or map groups (comma-separated ids,
-- any of them). map_id keeps the one-plain-map case (it has a foreign key);
-- map_ref holds anything else, and map_id is NULL then. Readers use
-- COALESCE(map_ref, map_id). Hero/group slots (me_ref, ally_ref, enemy_ref)
-- are plain text and now hold the same kind of comma-separated list.
ALTER TABLE cues ADD COLUMN map_ref TEXT;
ALTER TABLE suggestions ADD COLUMN map_ref TEXT;

-- The game-consistency triggers (0008) compare a slot's single id with the
-- cue's game. A list (it holds a comma) can't be looked up that way: the app
-- checks each id of a list against the game's heroes, groups, maps and map
-- groups before it saves, so only single ids are checked here.
DROP TRIGGER cues_game_ins;
DROP TRIGGER cues_game_upd;
CREATE TRIGGER cues_game_ins BEFORE INSERT ON cues
FOR EACH ROW WHEN (NEW.me_ref IS NOT NULL AND instr(NEW.me_ref, ',') = 0 AND (SELECT game_id FROM scope_refs WHERE id = NEW.me_ref) IS NOT NEW.game_id)
    OR (NEW.ally_ref IS NOT NULL AND instr(NEW.ally_ref, ',') = 0 AND (SELECT game_id FROM scope_refs WHERE id = NEW.ally_ref) IS NOT NEW.game_id)
    OR (NEW.enemy_ref IS NOT NULL AND instr(NEW.enemy_ref, ',') = 0 AND (SELECT game_id FROM scope_refs WHERE id = NEW.enemy_ref) IS NOT NEW.game_id)
    OR (NEW.map_id IS NOT NULL AND (SELECT game_id FROM maps WHERE id = NEW.map_id) IS NOT NEW.game_id)
    OR (NEW.part_id IS NOT NULL AND (SELECT m.game_id FROM map_parts p JOIN maps m ON m.id = p.map_id WHERE p.id = NEW.part_id) IS NOT NEW.game_id)
    OR (NEW.part_id IS NOT NULL AND NEW.map_id IS NOT NULL AND (SELECT map_id FROM map_parts WHERE id = NEW.part_id) IS NOT NEW.map_id)
BEGIN
  SELECT RAISE(ABORT, 'cues: a scope slot is from another game, or the part is not on the map of the cue');
END;
CREATE TRIGGER cues_game_upd BEFORE UPDATE OF me_ref, ally_ref, enemy_ref, map_id, part_id ON cues
FOR EACH ROW WHEN (NEW.me_ref IS NOT NULL AND instr(NEW.me_ref, ',') = 0 AND (SELECT game_id FROM scope_refs WHERE id = NEW.me_ref) IS NOT NEW.game_id)
    OR (NEW.ally_ref IS NOT NULL AND instr(NEW.ally_ref, ',') = 0 AND (SELECT game_id FROM scope_refs WHERE id = NEW.ally_ref) IS NOT NEW.game_id)
    OR (NEW.enemy_ref IS NOT NULL AND instr(NEW.enemy_ref, ',') = 0 AND (SELECT game_id FROM scope_refs WHERE id = NEW.enemy_ref) IS NOT NEW.game_id)
    OR (NEW.map_id IS NOT NULL AND (SELECT game_id FROM maps WHERE id = NEW.map_id) IS NOT NEW.game_id)
    OR (NEW.part_id IS NOT NULL AND (SELECT m.game_id FROM map_parts p JOIN maps m ON m.id = p.map_id WHERE p.id = NEW.part_id) IS NOT NEW.game_id)
    OR (NEW.part_id IS NOT NULL AND NEW.map_id IS NOT NULL AND (SELECT map_id FROM map_parts WHERE id = NEW.part_id) IS NOT NEW.map_id)
BEGIN
  SELECT RAISE(ABORT, 'cues: a scope slot is from another game, or the part is not on the map of the cue');
END;
