-- Overwatch hero abilities and perks, collected from OverFast (the plan is in
-- docs/data-model/ow-fact-gaps.md). Additive: nothing reads them yet, and no
-- cue is tagged with one yet (a later step, through item_scope). Same pattern
-- as 0073: each row has an entities row with the SAME id (kinds 'ability' and
-- 'perk', parent = the hero), kept in step by triggers.
--
-- The source has no ids, so the app mints one per (hero, slug) the first time
-- it sees a name and keeps it. The sync only inserts and updates text; it never
-- deletes or expires. last_seen_at falls behind ow_kit_sync.synced_at for an
-- ability the source stopped listing, which an admin reviews before setting
-- valid_until. A rename keeps the id (an admin edits name and slug).

CREATE TABLE ow_abilities (
  id TEXT PRIMARY KEY,
  hero_id TEXT NOT NULL REFERENCES ow_heroes (id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  slot TEXT CHECK (slot IS NULL OR slot IN ('primary', 'secondary', 'ability1', 'ability2', 'ability3', 'ultimate', 'passive')),
  description TEXT,
  icon_url TEXT,
  valid_from TEXT NOT NULL,
  valid_until TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  UNIQUE (hero_id, slug)
);

CREATE TABLE ow_perks (
  id TEXT PRIMARY KEY,
  hero_id TEXT NOT NULL REFERENCES ow_heroes (id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  tier TEXT NOT NULL CHECK (tier IN ('minor', 'major')),
  description TEXT,
  icon_url TEXT,
  valid_from TEXT NOT NULL,
  valid_until TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  UNIQUE (hero_id, slug)
);

-- When each hero was last read from the source, so a cron run can take the
-- stalest few (a Worker run has a small subrequest budget).
CREATE TABLE ow_kit_sync (
  hero_id TEXT PRIMARY KEY REFERENCES ow_heroes (id),
  synced_at TEXT NOT NULL,
  error TEXT
);

-- Entities. Slugs are unique per (game, kind), and an ability name can repeat
-- across heroes, so the entity slug is "<hero slug>/<ability slug>".
CREATE TRIGGER ow_abilities_entity_ins AFTER INSERT ON ow_abilities
BEGIN
  INSERT INTO entities (id, game_id, kind, slug, name)
  SELECT NEW.id, h.game_id, 'ability', h.slug || '/' || NEW.slug, NEW.name FROM ow_heroes AS h WHERE h.id = NEW.hero_id;
  INSERT INTO entity_parent (entity_id, parent_id) VALUES (NEW.id, NEW.hero_id);
END;
CREATE TRIGGER ow_abilities_entity_upd AFTER UPDATE OF slug, name ON ow_abilities
BEGIN
  UPDATE entities
  SET slug = (SELECT h.slug FROM ow_heroes AS h WHERE h.id = NEW.hero_id) || '/' || NEW.slug, name = NEW.name
  WHERE id = NEW.id;
END;
CREATE TRIGGER ow_abilities_entity_del AFTER DELETE ON ow_abilities
BEGIN
  DELETE FROM entities WHERE id = OLD.id;
END;

CREATE TRIGGER ow_perks_entity_ins AFTER INSERT ON ow_perks
BEGIN
  INSERT INTO entities (id, game_id, kind, slug, name)
  SELECT NEW.id, h.game_id, 'perk', h.slug || '/' || NEW.slug, NEW.name FROM ow_heroes AS h WHERE h.id = NEW.hero_id;
  INSERT INTO entity_parent (entity_id, parent_id) VALUES (NEW.id, NEW.hero_id);
END;
CREATE TRIGGER ow_perks_entity_upd AFTER UPDATE OF slug, name ON ow_perks
BEGIN
  UPDATE entities
  SET slug = (SELECT h.slug FROM ow_heroes AS h WHERE h.id = NEW.hero_id) || '/' || NEW.slug, name = NEW.name
  WHERE id = NEW.id;
END;
CREATE TRIGGER ow_perks_entity_del AFTER DELETE ON ow_perks
BEGIN
  DELETE FROM entities WHERE id = OLD.id;
END;

-- A hero's slug change must reach its abilities' and perks' entity slugs.
CREATE TRIGGER ow_heroes_kit_entity_upd AFTER UPDATE OF slug ON ow_heroes
BEGIN
  UPDATE entities SET slug = NEW.slug || '/' || substr(slug, instr(slug, '/') + 1)
  WHERE id IN (SELECT id FROM ow_abilities WHERE hero_id = NEW.id UNION ALL SELECT id FROM ow_perks WHERE hero_id = NEW.id);
END;
