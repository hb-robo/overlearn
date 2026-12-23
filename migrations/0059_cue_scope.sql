-- A cue's scope (who I play, who is with me, who I face, which map) was text in
-- the cues row: me_ref/ally_ref/enemy_ref held one id or comma-separated ids,
-- and the map lived in two columns (map_id, map_ref). Now each pick is a row.
-- slot: me | ally | enemy | map. ref_id is a hero or hero group (me, ally,
-- enemy) or a map or map group (map). It can't be a foreign key (several
-- tables, and hero_groups is a view), so a trigger checks it against the game.
-- part_id stays on cues: a Part needs one plain map.
--
-- Expand step: the old columns stay in cues, no longer read or written, so a
-- code revert still finds the data. A later migration drops them.

CREATE TABLE cue_scope (
  cue_id TEXT NOT NULL REFERENCES cues (id) ON DELETE CASCADE,
  slot TEXT NOT NULL CHECK (slot IN ('me', 'ally', 'enemy', 'map')),
  ref_id TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (cue_id, slot, ref_id)
);

CREATE INDEX cue_scope_ref ON cue_scope (ref_id);

-- Split each comma list into rows. The map slot is map_ref when set, else the
-- one map_id.
INSERT INTO cue_scope (cue_id, slot, ref_id, position)
WITH RECURSIVE lists (cue_id, slot, rest, item, position) AS (
  SELECT id, 'me', me_ref || ',', '', -1 FROM cues WHERE me_ref IS NOT NULL AND me_ref <> ''
  UNION ALL
  SELECT id, 'ally', ally_ref || ',', '', -1 FROM cues WHERE ally_ref IS NOT NULL AND ally_ref <> ''
  UNION ALL
  SELECT id, 'enemy', enemy_ref || ',', '', -1 FROM cues WHERE enemy_ref IS NOT NULL AND enemy_ref <> ''
  UNION ALL
  SELECT id, 'map', COALESCE(NULLIF(map_ref, ''), map_id) || ',', '', -1 FROM cues WHERE COALESCE(NULLIF(map_ref, ''), map_id) IS NOT NULL
  UNION ALL
  SELECT cue_id, slot, substr(rest, instr(rest, ',') + 1), trim(substr(rest, 1, instr(rest, ',') - 1)), position + 1
  FROM lists WHERE rest <> ''
)
SELECT cue_id, slot, item, position FROM lists WHERE item <> '';

-- Every pick must belong to the cue's game. Heroes and groups for me/ally/enemy,
-- maps and map groups for map.
CREATE TRIGGER cue_scope_game_ins BEFORE INSERT ON cue_scope
FOR EACH ROW WHEN
  (NEW.slot <> 'map' AND (SELECT game_id FROM scope_refs WHERE id = NEW.ref_id) IS NOT (SELECT game_id FROM cues WHERE id = NEW.cue_id))
  OR (NEW.slot = 'map' AND COALESCE((SELECT game_id FROM ow_maps WHERE id = NEW.ref_id), (SELECT game_id FROM map_groups WHERE id = NEW.ref_id)) IS NOT (SELECT game_id FROM cues WHERE id = NEW.cue_id))
BEGIN
  SELECT RAISE(ABORT, 'cue_scope: the pick is not a hero, group or map of the cue''s game');
END;

-- Replace the cue triggers that read the old columns. They keep the game and
-- part checks that still make sense on cues: a part must be from the cue's game.
DROP TRIGGER cues_game_ins;
DROP TRIGGER cues_game_upd;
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
