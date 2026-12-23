-- Step 1 of the multi-game core (thread "Recommend data model for multiple
-- games"): a game-agnostic registry of the nouns a scope or a match can name.
-- Additive: nothing reads or writes it yet, and no existing table changes.
-- The ow_* tables stay the source of truth for Overwatch facts; each of their
-- rows has an entities row with the SAME id, kept in step by the triggers
-- below, so a later step can repoint the generic tables' foreign keys at
-- entities (ids are ULIDs, unique across tables) without touching any data.
--
-- kind is a word the game defines: hero, map, part, role, subrole here; lane,
-- phase, character, opening for later games. The (id, game_id) key lets child
-- tables use a composite FK that rejects a pick from another game.

CREATE TABLE entities (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games (id),
  kind TEXT NOT NULL CHECK (length(kind) BETWEEN 1 AND 24),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  UNIQUE (game_id, kind, slug),
  UNIQUE (id, game_id)
);

-- Containment: an Overwatch map part belongs to its map.
CREATE TABLE entity_parent (
  entity_id TEXT PRIMARY KEY REFERENCES entities (id) ON DELETE CASCADE,
  parent_id TEXT NOT NULL REFERENCES entities (id) ON DELETE CASCADE
);
CREATE INDEX entity_parent_parent ON entity_parent (parent_id);

-- The slots a game's scopes and match picks may use. Exactly one slot per game
-- is the focus subject: the pick a goal's count hangs off (Overwatch: the hero
-- I played). A new game adds rows here, not a CHECK.
CREATE TABLE game_slots (
  game_id TEXT NOT NULL REFERENCES games (id),
  slot TEXT NOT NULL CHECK (length(slot) BETWEEN 1 AND 24),
  is_focus_subject INTEGER NOT NULL DEFAULT 0 CHECK (is_focus_subject IN (0, 1)),
  PRIMARY KEY (game_id, slot)
);
CREATE UNIQUE INDEX game_slots_focus ON game_slots (game_id) WHERE is_focus_subject = 1;

INSERT INTO game_slots (game_id, slot, is_focus_subject)
SELECT id, 'me', 1 FROM games WHERE slug = 'ow2';
INSERT INTO game_slots (game_id, slot, is_focus_subject)
SELECT id, 'ally', 0 FROM games WHERE slug = 'ow2';
INSERT INTO game_slots (game_id, slot, is_focus_subject)
SELECT id, 'enemy', 0 FROM games WHERE slug = 'ow2';
INSERT INTO game_slots (game_id, slot, is_focus_subject)
SELECT id, 'map', 0 FROM games WHERE slug = 'ow2';

-- Backfill. Map-part slugs are only unique within a map, so the entity slug is
-- "<map slug>/<part slug>".
INSERT INTO entities (id, game_id, kind, slug, name)
SELECT id, game_id, 'hero', slug, name FROM ow_heroes;
INSERT INTO entities (id, game_id, kind, slug, name)
SELECT id, game_id, 'map', slug, name FROM ow_maps;
INSERT INTO entities (id, game_id, kind, slug, name)
SELECT p.id, m.game_id, 'part', m.slug || '/' || p.slug, p.label
FROM ow_map_parts AS p INNER JOIN ow_maps AS m ON m.id = p.map_id;
INSERT INTO entities (id, game_id, kind, slug, name)
SELECT id, game_id, 'role', slug, name FROM ow_roles;
INSERT INTO entities (id, game_id, kind, slug, name)
SELECT id, game_id, 'subrole', slug, name FROM ow_subroles;
INSERT INTO entity_parent (entity_id, parent_id)
SELECT id, map_id FROM ow_map_parts;

-- Keep entities in step with the ow_* tables (the reference editors write
-- those). A delete removes the entity too; once generic tables point at
-- entities, that delete is refused while a pick still uses it.
CREATE TRIGGER ow_heroes_entity_ins AFTER INSERT ON ow_heroes
BEGIN
  INSERT INTO entities (id, game_id, kind, slug, name) VALUES (NEW.id, NEW.game_id, 'hero', NEW.slug, NEW.name);
END;
CREATE TRIGGER ow_heroes_entity_upd AFTER UPDATE OF slug, name ON ow_heroes
BEGIN
  UPDATE entities SET slug = NEW.slug, name = NEW.name WHERE id = NEW.id;
END;
CREATE TRIGGER ow_heroes_entity_del AFTER DELETE ON ow_heroes
BEGIN
  DELETE FROM entities WHERE id = OLD.id;
END;

CREATE TRIGGER ow_maps_entity_ins AFTER INSERT ON ow_maps
BEGIN
  INSERT INTO entities (id, game_id, kind, slug, name) VALUES (NEW.id, NEW.game_id, 'map', NEW.slug, NEW.name);
END;
CREATE TRIGGER ow_maps_entity_upd AFTER UPDATE OF slug, name ON ow_maps
BEGIN
  UPDATE entities SET slug = NEW.slug, name = NEW.name WHERE id = NEW.id;
  UPDATE entities SET slug = NEW.slug || '/' || substr(slug, instr(slug, '/') + 1)
  WHERE id IN (SELECT id FROM ow_map_parts WHERE map_id = NEW.id);
END;
CREATE TRIGGER ow_maps_entity_del AFTER DELETE ON ow_maps
BEGIN
  DELETE FROM entities WHERE id = OLD.id;
END;

CREATE TRIGGER ow_map_parts_entity_ins AFTER INSERT ON ow_map_parts
BEGIN
  INSERT INTO entities (id, game_id, kind, slug, name)
  SELECT NEW.id, m.game_id, 'part', m.slug || '/' || NEW.slug, NEW.label FROM ow_maps AS m WHERE m.id = NEW.map_id;
  INSERT INTO entity_parent (entity_id, parent_id) VALUES (NEW.id, NEW.map_id);
END;
CREATE TRIGGER ow_map_parts_entity_upd AFTER UPDATE OF slug, label ON ow_map_parts
BEGIN
  UPDATE entities
  SET slug = (SELECT m.slug FROM ow_maps AS m WHERE m.id = NEW.map_id) || '/' || NEW.slug, name = NEW.label
  WHERE id = NEW.id;
END;
CREATE TRIGGER ow_map_parts_entity_del AFTER DELETE ON ow_map_parts
BEGIN
  DELETE FROM entities WHERE id = OLD.id;
END;

CREATE TRIGGER ow_roles_entity_ins AFTER INSERT ON ow_roles
BEGIN
  INSERT INTO entities (id, game_id, kind, slug, name) VALUES (NEW.id, NEW.game_id, 'role', NEW.slug, NEW.name);
END;
CREATE TRIGGER ow_roles_entity_upd AFTER UPDATE OF slug, name ON ow_roles
BEGIN
  UPDATE entities SET slug = NEW.slug, name = NEW.name WHERE id = NEW.id;
END;
CREATE TRIGGER ow_roles_entity_del AFTER DELETE ON ow_roles
BEGIN
  DELETE FROM entities WHERE id = OLD.id;
END;

CREATE TRIGGER ow_subroles_entity_ins AFTER INSERT ON ow_subroles
BEGIN
  INSERT INTO entities (id, game_id, kind, slug, name) VALUES (NEW.id, NEW.game_id, 'subrole', NEW.slug, NEW.name);
END;
CREATE TRIGGER ow_subroles_entity_upd AFTER UPDATE OF slug, name ON ow_subroles
BEGIN
  UPDATE entities SET slug = NEW.slug, name = NEW.name WHERE id = NEW.id;
END;
CREATE TRIGGER ow_subroles_entity_del AFTER DELETE ON ow_subroles
BEGIN
  DELETE FROM entities WHERE id = OLD.id;
END;
