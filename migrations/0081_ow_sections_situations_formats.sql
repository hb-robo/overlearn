-- Escort and Hybrid sections, sides and the clutch-time swap, and format
-- columns (Hayden, 2026-12-24; evaluation in docs/data-model/ow-formats-parts-evaluation.md).
--
-- Map parts held four different things in one list: stages of a map (Control
-- sub-maps), rounds (Stadium), and for Escort and Hybrid the sides Attack and
-- Defense plus "OT", copied onto every map. A side is not a place on a map,
-- and OT only marks heroes swapped in during round clutch time (it is not the
-- overtime of the match). This migration:
--   1. ow_map_parts.kind ('stage' | 'round') and a "1st", "2nd", "3rd" section
--      on every Escort and Hybrid map (every one has three).
--   2. ow_situations: game-wide Attack, Defense and OT, entities of kind
--      'situation', linked from picks by ow_pick_situations. A cue scopes to
--      one through item_scope slot 'part' (kind 'situation' is now allowed there).
--   3. Moves existing data: every ow_pick_parts link and every cue part scope
--      on an old per-map Attack/Defense/OT part is repointed to the matching
--      situation; the old parts are deleted only after the counts match.
--   4. ow_game_formats.team_size and queue, so filters stop reading the slug.
-- The read-only views match_hero_parts and match_others still list every part
-- of a pick (now stages and situations); ow_part_order orders both kinds.
--
-- Rolling back needs D1 Time Travel (a code-only revert loses the moved links).

-- 1. Sections.
ALTER TABLE ow_map_parts ADD COLUMN kind TEXT NOT NULL DEFAULT 'stage' CHECK (kind IN ('stage', 'round'));
UPDATE ow_map_parts SET kind = 'round' WHERE slug IN ('r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7');

INSERT INTO ow_map_parts (id, map_id, slug, label, ordinal) VALUES
  ('000000000074EXESTP6NV3F78M', '0000000000N5M8AK6AMNQ4E3Z6', '1st', '1st', 0),
  ('0000000000K6WXAWR5TJJQ0GKZ', '0000000000N5M8AK6AMNQ4E3Z6', '2nd', '2nd', 1),
  ('0000000000MXCGM1T2EMQ5CA91', '0000000000N5M8AK6AMNQ4E3Z6', '3rd', '3rd', 2),
  ('00000000003SC3W5QC1D72EVW6', '0000000000JBJMW9KJC1WRC3ER', '1st', '1st', 0),
  ('00000000002E5CN9RC1J21PYW5', '0000000000JBJMW9KJC1WRC3ER', '2nd', '2nd', 1),
  ('0000000000HFY0ZZ6M9J2PPD4Q', '0000000000JBJMW9KJC1WRC3ER', '3rd', '3rd', 2),
  ('0000000000HX5599BZZFG1H75X', '00000000006K4B03CSDN1SCMDB', '1st', '1st', 0),
  ('0000000000E3XHT8AG07051RAK', '00000000006K4B03CSDN1SCMDB', '2nd', '2nd', 1),
  ('0000000000FE0H0D3JZWHVFHYP', '00000000006K4B03CSDN1SCMDB', '3rd', '3rd', 2),
  ('0000000000S5FQ0YSYG9E2BD2T', '0000000000T17C5GNM868VASSV', '1st', '1st', 0),
  ('0000000000H0B3TD3S1X6C74P2', '0000000000T17C5GNM868VASSV', '2nd', '2nd', 1),
  ('0000000000WEV58P7ZVG3ZW2Q1', '0000000000T17C5GNM868VASSV', '3rd', '3rd', 2),
  ('00000000002SAC3J00BSQ16ZSP', '0000000000K3Y1H5BB98GQA25V', '1st', '1st', 0),
  ('00000000003CMV6AB2YJME7WYV', '0000000000K3Y1H5BB98GQA25V', '2nd', '2nd', 1),
  ('00000000003P3H54VCAPSTVJVG', '0000000000K3Y1H5BB98GQA25V', '3rd', '3rd', 2),
  ('0000000000SKHXQWFQH5G16PEF', '0000000000B79KZF24TMXBBA2C', '1st', '1st', 0),
  ('0000000000PN30YZS7T7ZDBNEP', '0000000000B79KZF24TMXBBA2C', '2nd', '2nd', 1),
  ('0000000000D2MA34004EF3BRKN', '0000000000B79KZF24TMXBBA2C', '3rd', '3rd', 2),
  ('0000000000H6YJ01JQMR0088P9', '000000000064PNQ78C7W45NGGA', '1st', '1st', 0),
  ('0000000000NHCNFGD7VX6DPM69', '000000000064PNQ78C7W45NGGA', '2nd', '2nd', 1),
  ('00000000005VX3GN6F7CZFQ64G', '000000000064PNQ78C7W45NGGA', '3rd', '3rd', 2),
  ('000000000052C2SGWT5Y8KMRFC', '00000000008AW8FS01B90E1W8Q', '1st', '1st', 0),
  ('0000000000GKSTMC3PWDBHJE9T', '00000000008AW8FS01B90E1W8Q', '2nd', '2nd', 1),
  ('00000000006BD6GVNNDGBWR3KW', '00000000008AW8FS01B90E1W8Q', '3rd', '3rd', 2),
  ('0000000000YBX2JAZ1M3V4CDMW', '000000000004XTA3QG4PGMDWSB', '1st', '1st', 0),
  ('0000000000CBVFDXGRXAES088H', '000000000004XTA3QG4PGMDWSB', '2nd', '2nd', 1),
  ('0000000000M82J7XE61ZRBVRTS', '000000000004XTA3QG4PGMDWSB', '3rd', '3rd', 2),
  ('000000000018FS09KB73BF9N10', '0000000000J7K3CWC5ARV8EVYN', '1st', '1st', 0),
  ('0000000000M7WDC45EWSQTHDN0', '0000000000J7K3CWC5ARV8EVYN', '2nd', '2nd', 1),
  ('00000000000X8ZWQ384MBSCB02', '0000000000J7K3CWC5ARV8EVYN', '3rd', '3rd', 2),
  ('00000000004RD6KGTEAFCFKAVC', '0000000000KA1XSP5DGAWDG2RS', '1st', '1st', 0),
  ('00000000004GC7E88E54GDEPP1', '0000000000KA1XSP5DGAWDG2RS', '2nd', '2nd', 1),
  ('00000000008T7RATECWS8YVJGN', '0000000000KA1XSP5DGAWDG2RS', '3rd', '3rd', 2),
  ('00000000006XP4ST4C088GBGSJ', '0000000000TQA8DMVBRW9MH08C', '1st', '1st', 0),
  ('0000000000CT1RMTPE06A04291', '0000000000TQA8DMVBRW9MH08C', '2nd', '2nd', 1),
  ('0000000000T4CMR9EBQ8BZDP6X', '0000000000TQA8DMVBRW9MH08C', '3rd', '3rd', 2),
  ('00000000006FTH9VYZKD6G5C2N', '0000000000BR9N6ETGGPGFCTHY', '1st', '1st', 0),
  ('0000000000FKP55V3N5KT20NGM', '0000000000BR9N6ETGGPGFCTHY', '2nd', '2nd', 1),
  ('0000000000GQB6SWF618EXQQMY', '0000000000BR9N6ETGGPGFCTHY', '3rd', '3rd', 2),
  ('00000000008RB2FBVZ6538RH7P', '00000000003QGVMFSSYJSRDCCS', '1st', '1st', 0),
  ('00000000007CAG7PFTEFHGX7DJ', '00000000003QGVMFSSYJSRDCCS', '2nd', '2nd', 1),
  ('000000000010NS4FB69RGAPA6C', '00000000003QGVMFSSYJSRDCCS', '3rd', '3rd', 2),
  ('0000000000DDXEX648YNH0AKK9', '00000000009QCD6C2VVJN9HJ4T', '1st', '1st', 0),
  ('0000000000Y3AVT60CQBEQA5JP', '00000000009QCD6C2VVJN9HJ4T', '2nd', '2nd', 1),
  ('0000000000RD0CY6RY3V573N5R', '00000000009QCD6C2VVJN9HJ4T', '3rd', '3rd', 2),
  ('0000000000FA6ZJ5W5R7BPYJBE', '0000000000M9WRFQSNA4XEB108', '1st', '1st', 0),
  ('000000000054HM5ZW15ZRB12C4', '0000000000M9WRFQSNA4XEB108', '2nd', '2nd', 1),
  ('0000000000VHNGZJVHY4G8FGKT', '0000000000M9WRFQSNA4XEB108', '3rd', '3rd', 2),
  ('0000000000XT6K8M34JHYSCC6F', '0000000000HH35J05WVC5BP01D', '1st', '1st', 0),
  ('0000000000JCJ05YSFNTYQH25K', '0000000000HH35J05WVC5BP01D', '2nd', '2nd', 1),
  ('00000000002A1K6QABSR0YVWNN', '0000000000HH35J05WVC5BP01D', '3rd', '3rd', 2);

-- 2. Situations.
CREATE TABLE ow_situations (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games (id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('side', 'swap')),
  ordinal INTEGER NOT NULL DEFAULT 0,
  UNIQUE (game_id, slug)
);

CREATE TABLE ow_pick_situations (
  pick_id TEXT NOT NULL REFERENCES match_picks (id) ON DELETE CASCADE,
  situation_id TEXT NOT NULL REFERENCES ow_situations (id),
  PRIMARY KEY (pick_id, situation_id)
);
CREATE INDEX ow_pick_situations_situation ON ow_pick_situations (situation_id);

CREATE TRIGGER ow_situations_entity_ins AFTER INSERT ON ow_situations
BEGIN
  INSERT INTO entities (id, game_id, kind, slug, name) VALUES (NEW.id, NEW.game_id, 'situation', NEW.slug, NEW.name);
END;
CREATE TRIGGER ow_situations_entity_upd AFTER UPDATE OF slug, name ON ow_situations
BEGIN
  UPDATE entities SET slug = NEW.slug, name = NEW.name WHERE id = NEW.id;
END;
CREATE TRIGGER ow_situations_entity_del AFTER DELETE ON ow_situations
BEGIN
  DELETE FROM entities WHERE id = OLD.id;
END;

-- A pick's situation is of the match's game.
CREATE TRIGGER ow_pick_situations_game_ins BEFORE INSERT ON ow_pick_situations
FOR EACH ROW WHEN (SELECT game_id FROM ow_situations WHERE id = NEW.situation_id) IS NOT
  (SELECT m.game_id FROM match_picks p INNER JOIN matches m ON m.id = p.match_id WHERE p.id = NEW.pick_id)
BEGIN
  SELECT RAISE(ABORT, 'ow_pick_situations: the situation is of another game than the match');
END;

INSERT INTO ow_situations (id, game_id, slug, name, kind, ordinal)
SELECT v.column1, g.id, v.column2, v.column3, v.column4, v.column5
FROM (VALUES
  ('0000000000MT9A1K02T7X85GE0', 'attack', 'Attack', 'side', 0),
  ('0000000000DGCP0CYJYPGFWKM9', 'defense', 'Defense', 'side', 1),
  ('00000000005062VH9N8XFJ4WNW', 'ot', 'OT', 'swap', 2)
) v INNER JOIN games g ON g.slug = 'ow2';

-- A cue may name a situation in its 'part' slot, as it names a map part.
INSERT INTO game_slot_kinds (game_id, slot, kind, concrete)
SELECT id, 'part', 'situation', 0 FROM games WHERE slug = 'ow2';

-- Parts and situations in one order (stages first, then situations), with the
-- dimension each splits a game on: 'stage' (a section, sub-map or round),
-- 'side' (attack or defense) or 'swap' (OT). Goal credit splits a game over
-- stages and sides; a swap marks a hero but is not a stretch of the game.
CREATE VIEW ow_part_order AS
SELECT id, ordinal, 'stage' AS dim FROM ow_map_parts
UNION ALL
SELECT id, ordinal + 100 AS ordinal, kind AS dim FROM ow_situations;

-- 3. Move the data. _old maps each per-map Attack/Defense/OT part to its situation.
CREATE TABLE _old AS -- noqa: AM04
SELECT p.id AS part_id, s.id AS situation_id
FROM ow_map_parts AS p
INNER JOIN ow_maps AS m ON m.id = p.map_id
INNER JOIN ow_game_modes AS md ON md.id = m.mode_id
INNER JOIN ow_situations AS s ON s.game_id = m.game_id AND s.slug = p.slug
WHERE md.slug IN ('escort', 'hybrid') AND p.slug IN ('attack', 'defense', 'ot');

CREATE TABLE _want (picks INTEGER NOT NULL, scopes INTEGER NOT NULL);
INSERT INTO _want (picks, scopes)
SELECT
  (SELECT COUNT(*) FROM ow_pick_parts AS pp INNER JOIN _old AS o ON o.part_id = pp.part_id),
  (SELECT COUNT(*) FROM item_scope AS s INNER JOIN _old AS o ON o.part_id = s.entity_id);

INSERT OR IGNORE INTO ow_pick_situations (pick_id, situation_id)
SELECT pp.pick_id, o.situation_id FROM ow_pick_parts AS pp INNER JOIN _old AS o ON o.part_id = pp.part_id;

UPDATE item_scope SET entity_id = (SELECT o.situation_id FROM _old AS o WHERE o.part_id = item_scope.entity_id)
WHERE entity_id IN (SELECT part_id FROM _old);

-- Stop before deleting if a link or a scope did not come across.
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok)
SELECT CASE WHEN
      (SELECT COUNT(*) FROM ow_pick_situations) = (SELECT picks FROM _want)
  AND (SELECT COUNT(*) FROM item_scope AS s INNER JOIN ow_situations AS x ON x.id = s.entity_id) = (SELECT scopes FROM _want)
  AND NOT EXISTS (SELECT 1 FROM item_scope AS s INNER JOIN _old AS o ON o.part_id = s.entity_id)
  THEN 1 END;
DROP TABLE _check;

DELETE FROM ow_pick_parts WHERE part_id IN (SELECT part_id FROM _old);
DELETE FROM ow_map_parts WHERE id IN (SELECT part_id FROM _old);
DROP TABLE _old;
DROP TABLE _want;

-- The old read shapes list stages and situations alike.
DROP VIEW match_hero_parts;
DROP VIEW match_others;
CREATE VIEW match_hero_parts AS
SELECT pp.pick_id AS match_hero_id, pp.part_id
FROM ow_pick_parts AS pp INNER JOIN match_picks AS p ON p.id = pp.pick_id WHERE p.slot = 'me'
UNION ALL
SELECT ps.pick_id AS match_hero_id, ps.situation_id AS part_id
FROM ow_pick_situations AS ps INNER JOIN match_picks AS p ON p.id = ps.pick_id WHERE p.slot = 'me';
CREATE VIEW match_others AS
SELECT p.id, p.match_id, p.slot AS side, p.entity_id AS hero_id, p.created_at,
  (SELECT x.part_id FROM (
    SELECT pp.part_id FROM ow_pick_parts AS pp WHERE pp.pick_id = p.id
    UNION ALL
    SELECT ps.situation_id FROM ow_pick_situations AS ps WHERE ps.pick_id = p.id) AS x ORDER BY x.part_id LIMIT 1) AS part_id
FROM match_picks AS p WHERE p.slot IN ('ally', 'enemy');

-- 4. Formats: team size and queue as columns.
ALTER TABLE ow_game_formats ADD COLUMN team_size INTEGER CHECK (team_size >= 1);
ALTER TABLE ow_game_formats ADD COLUMN queue TEXT CHECK (queue IN ('role', 'open'));
UPDATE ow_game_formats SET team_size = CAST(substr(slug, 1, instr(slug, 'v') - 1) AS INTEGER),
  queue = CASE WHEN slug LIKE '%\_role' ESCAPE '\' THEN 'role' WHEN slug LIKE '%\_open' ESCAPE '\' THEN 'open' END
WHERE slug GLOB '[0-9]v[0-9]_*';
