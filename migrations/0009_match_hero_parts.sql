-- A hero can be played on several parts of a map (Sojourn on attack,
-- defense and OT), so parts move from match_heroes.part_id to a link
-- table. The hero row keeps one goal and one count; logging the same hero
-- twice with different parts is how a side gets its own goal.
--
-- match_heroes.part_id stays (SQLite can't drop a column that has a foreign
-- key) but is no longer written: existing values are copied here and
-- cleared.

ALTER TABLE map_parts ADD COLUMN ordinal INTEGER NOT NULL DEFAULT 0;

CREATE TABLE match_hero_parts (
  match_hero_id TEXT NOT NULL REFERENCES match_heroes (id) ON DELETE CASCADE,
  part_id TEXT NOT NULL REFERENCES map_parts (id),
  PRIMARY KEY (match_hero_id, part_id)
);
CREATE INDEX match_hero_parts_part_idx ON match_hero_parts (part_id);

CREATE TRIGGER match_hero_parts_map_ins BEFORE INSERT ON match_hero_parts
FOR EACH ROW WHEN (SELECT map_id FROM map_parts WHERE id = NEW.part_id) IS NOT
  (SELECT m.map_id FROM match_heroes mh JOIN matches m ON m.id = mh.match_id WHERE mh.id = NEW.match_hero_id)
BEGIN
  SELECT RAISE(ABORT, 'match_hero_parts: the part is not on the map of the match');
END;
CREATE TRIGGER match_hero_parts_map_upd BEFORE UPDATE ON match_hero_parts
FOR EACH ROW WHEN (SELECT map_id FROM map_parts WHERE id = NEW.part_id) IS NOT
  (SELECT m.map_id FROM match_heroes mh JOIN matches m ON m.id = mh.match_id WHERE mh.id = NEW.match_hero_id)
BEGIN
  SELECT RAISE(ABORT, 'match_hero_parts: the part is not on the map of the match');
END;

INSERT INTO match_hero_parts (match_hero_id, part_id)
  SELECT id, part_id FROM match_heroes WHERE part_id IS NOT NULL;
UPDATE match_heroes SET part_id = NULL WHERE part_id IS NOT NULL;
