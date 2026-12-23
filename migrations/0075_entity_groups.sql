-- Step 3 of the multi-game core (design: /mnt/project-files/data-model/design-goals.md).
-- Curated and custom hero groups and map groups were two pairs of tables with
-- the same shape. They are now ONE pair, for groups of any kind of entity:
--
--   entity_groups         replaces custom_hero_groups and map_groups.
--                         member_kind says what the group holds (hero, map, ...).
--   entity_group_members  replaces custom_hero_group_members and
--                         map_group_members; the member is an entity.
--   ow_map_group_modes    the one Overwatch-only fact of a group: the mode a
--                         seeded map group stands for (was map_groups.mode_id).
--   item_scope            group_id -> entity_groups; map_group_id is gone.
--
-- The old names stay as read-only views (hero_groups also adds the role and
-- sub-role groups derived from ow_roles / ow_subroles, as before; map_groups and
-- map_group_members are views over the new tables). Writers use the new tables.
-- game_slot_kinds' hero_group / map_group values are unchanged: a group pick's
-- kind is its member_kind plus "_group".
--
-- Rebuild: the two group tables have children (members, item_scope), so the
-- children are copied to _stash_ tables first, then every old table is dropped
-- and the new ones filled from the stashes, with row counts checked at the end.
-- D1 Time Travel is the rollback; old writers cannot write the new shape.

-- Before anything changes: no group id appears twice across the two old tables,
-- no hero group has kind 'role' (those live in ow_roles), and every member is
-- an entity of the group's game.
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok)
SELECT CASE WHEN
      NOT EXISTS (SELECT 1 FROM custom_hero_groups AS c INNER JOIN map_groups AS m ON m.id = c.id)
  AND NOT EXISTS (SELECT 1 FROM custom_hero_groups WHERE kind = 'role')
  AND NOT EXISTS (SELECT 1 FROM custom_hero_group_members AS x WHERE NOT EXISTS (SELECT 1 FROM entities AS e WHERE e.id = x.hero_id))
  AND NOT EXISTS (SELECT 1 FROM map_group_members AS x WHERE NOT EXISTS (SELECT 1 FROM entities AS e WHERE e.id = x.map_id))
  THEN 1 END;
DROP TABLE _check;

PRAGMA defer_foreign_keys = true;
DROP TABLE IF EXISTS _stash_item_scope;
DROP TABLE IF EXISTS _stash_chg;
DROP TABLE IF EXISTS _stash_chgm;
DROP TABLE IF EXISTS _stash_mg;
DROP TABLE IF EXISTS _stash_mgm;
CREATE TABLE _stash_item_scope AS SELECT * FROM item_scope; -- noqa: AM04
CREATE TABLE _stash_chg AS SELECT * FROM custom_hero_groups; -- noqa: AM04
CREATE TABLE _stash_chgm AS SELECT * FROM custom_hero_group_members; -- noqa: AM04
CREATE TABLE _stash_mg AS SELECT * FROM map_groups; -- noqa: AM04
CREATE TABLE _stash_mgm AS SELECT * FROM map_group_members; -- noqa: AM04

-- The views and triggers that name the old tables go first (SQLite's RENAME and
-- DROP error on a view or trigger that names a table that is briefly gone).
DROP VIEW scope_refs;
DROP VIEW hero_groups;
DROP VIEW hero_group_members;
DROP TRIGGER item_scope_pick_ins;
DROP TRIGGER item_scope_goal_slot_ins;
DROP TABLE item_scope;
DROP TABLE custom_hero_group_members;
DROP TABLE map_group_members;
DROP TABLE custom_hero_groups;
DROP TABLE map_groups;

CREATE TABLE entity_groups (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT REFERENCES users (id) ON DELETE CASCADE,
  game_id     TEXT NOT NULL REFERENCES games (id),
  kind        TEXT NOT NULL CHECK (kind IN ('curated', 'custom')),
  member_kind TEXT NOT NULL CHECK (length(member_kind) BETWEEN 1 AND 24),
  name        TEXT NOT NULL,
  archived_at TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (id, game_id),
  CHECK ((kind = 'custom') = (owner_id IS NOT NULL))
);
CREATE INDEX entity_groups_game ON entity_groups (game_id, member_kind);
CREATE INDEX entity_groups_owner ON entity_groups (owner_id) WHERE owner_id IS NOT NULL;

CREATE TABLE entity_group_members (
  group_id   TEXT NOT NULL REFERENCES entity_groups (id) ON DELETE CASCADE,
  entity_id  TEXT NOT NULL REFERENCES entities (id),
  valid_from TEXT NOT NULL DEFAULT '1970-01-01T00:00:00Z',
  only_when  TEXT CHECK (only_when IS NULL OR length(only_when) BETWEEN 1 AND 40),
  PRIMARY KEY (group_id, entity_id, valid_from)
);
CREATE INDEX entity_group_members_entity ON entity_group_members (entity_id);

-- Overwatch-only: the mode a seeded map group stands for (Control, Push ...).
CREATE TABLE ow_map_group_modes (
  group_id TEXT PRIMARY KEY REFERENCES entity_groups (id) ON DELETE CASCADE,
  mode_id  TEXT NOT NULL REFERENCES ow_game_modes (id)
);

-- A member is an entity of the group's game and of the kind the group holds.
CREATE TRIGGER entity_group_members_ins BEFORE INSERT ON entity_group_members
FOR EACH ROW WHEN NOT EXISTS (
  SELECT 1 FROM entity_groups AS g INNER JOIN entities AS e ON e.game_id = g.game_id AND e.kind = g.member_kind
  WHERE g.id = NEW.group_id AND e.id = NEW.entity_id)
BEGIN
  SELECT RAISE(ABORT, 'entity_group_members: the member is not an entity of the group''s game and kind');
END;
CREATE TRIGGER entity_group_members_upd BEFORE UPDATE OF group_id, entity_id ON entity_group_members
FOR EACH ROW WHEN NOT EXISTS (
  SELECT 1 FROM entity_groups AS g INNER JOIN entities AS e ON e.game_id = g.game_id AND e.kind = g.member_kind
  WHERE g.id = NEW.group_id AND e.id = NEW.entity_id)
BEGIN
  SELECT RAISE(ABORT, 'entity_group_members: the member is not an entity of the group''s game and kind');
END;

INSERT INTO entity_groups (id, owner_id, game_id, kind, member_kind, name, archived_at, created_at, updated_at)
SELECT id, owner_id, game_id, kind, 'hero', name, archived_at, created_at, updated_at FROM _stash_chg;
INSERT INTO entity_groups (id, owner_id, game_id, kind, member_kind, name, archived_at, created_at, updated_at)
SELECT id, NULL, game_id, 'curated', 'map', name, archived_at, created_at, updated_at FROM _stash_mg;
INSERT INTO ow_map_group_modes (group_id, mode_id)
SELECT id, mode_id FROM _stash_mg WHERE mode_id IS NOT NULL;
INSERT INTO entity_group_members (group_id, entity_id, valid_from, only_when)
SELECT group_id, hero_id, valid_from, only_when FROM _stash_chgm;
INSERT INTO entity_group_members (group_id, entity_id)
SELECT group_id, map_id FROM _stash_mgm;

-- Compatibility views (read-only; write to entity_groups / entity_group_members).
CREATE VIEW hero_groups AS
SELECT id, owner_id, game_id, kind, name, archived_at, created_at, updated_at
FROM entity_groups WHERE member_kind = 'hero'
UNION ALL
SELECT id, NULL, game_id, 'role', name, NULL, '1970-01-01T00:00:00Z', '1970-01-01T00:00:00Z'
FROM ow_roles
UNION ALL
SELECT id, NULL, game_id, 'subrole', name, NULL, '1970-01-01T00:00:00Z', '1970-01-01T00:00:00Z'
FROM ow_subroles;

CREATE VIEW hero_group_members AS
SELECT m.group_id, m.entity_id AS hero_id, m.valid_from, m.only_when, NULL AS valid_until
FROM entity_group_members AS m INNER JOIN entity_groups AS g ON g.id = m.group_id
WHERE g.member_kind = 'hero'
UNION ALL
SELECT role_id, hero_id, valid_from, NULL,
  LEAD(valid_from) OVER (PARTITION BY hero_id ORDER BY valid_from)
FROM ow_hero_roles
UNION ALL
SELECT subrole_id, hero_id, valid_from, NULL,
  LEAD(valid_from) OVER (PARTITION BY hero_id ORDER BY valid_from)
FROM ow_hero_roles
WHERE subrole_id IS NOT NULL;

CREATE VIEW map_groups AS
SELECT g.id, g.game_id, mm.mode_id, g.name, g.archived_at, g.created_at, g.updated_at
FROM entity_groups AS g LEFT JOIN ow_map_group_modes AS mm ON mm.group_id = g.id
WHERE g.member_kind = 'map';

CREATE VIEW map_group_members AS
SELECT m.group_id, m.entity_id AS map_id
FROM entity_group_members AS m INNER JOIN entity_groups AS g ON g.id = m.group_id
WHERE g.member_kind = 'map';

CREATE VIEW scope_refs AS
SELECT id, game_id, 'hero' AS kind FROM ow_heroes
UNION ALL
SELECT id, game_id, 'group' AS kind FROM hero_groups;

CREATE TABLE item_scope (
  goal_id   TEXT REFERENCES goals (id) ON DELETE CASCADE,
  cue_id    TEXT REFERENCES cues (id) ON DELETE CASCADE,
  slot      TEXT NOT NULL CHECK (length(slot) BETWEEN 1 AND 24),
  position  INTEGER NOT NULL DEFAULT 0,
  entity_id TEXT REFERENCES entities (id),
  group_id  TEXT REFERENCES entity_groups (id),
  ref_id    TEXT GENERATED ALWAYS AS (COALESCE(entity_id, group_id)) VIRTUAL,
  CHECK ((goal_id IS NULL) <> (cue_id IS NULL)),
  CHECK ((entity_id IS NULL) <> (group_id IS NULL))
);
CREATE UNIQUE INDEX item_scope_goal ON item_scope (goal_id, ref_id) WHERE goal_id IS NOT NULL;
CREATE UNIQUE INDEX item_scope_cue ON item_scope (cue_id, slot, ref_id) WHERE cue_id IS NOT NULL;
CREATE INDEX item_scope_ref ON item_scope (ref_id);
-- A foreign key looks its children up by the typed column when a row it points at changes.
CREATE INDEX item_scope_entity ON item_scope (entity_id) WHERE entity_id IS NOT NULL;
CREATE INDEX item_scope_group ON item_scope (group_id) WHERE group_id IS NOT NULL;

-- A pick is of the item's game and of a kind its slot accepts.
CREATE TRIGGER item_scope_pick_ins BEFORE INSERT ON item_scope
FOR EACH ROW WHEN NOT EXISTS (
  SELECT 1 FROM game_slot_kinds AS k
  WHERE k.slot = NEW.slot
    AND k.game_id = COALESCE((SELECT g.game_id FROM goals AS g WHERE g.id = NEW.goal_id), (SELECT c.game_id FROM cues AS c WHERE c.id = NEW.cue_id))
    AND k.kind = COALESCE(
      (SELECT e.kind FROM entities AS e WHERE e.id = NEW.entity_id AND e.game_id = k.game_id),
      (SELECT x.member_kind || '_group' FROM entity_groups AS x WHERE x.id = NEW.group_id AND x.game_id = k.game_id)))
BEGIN
  SELECT RAISE(ABORT, 'item_scope: the pick is not of the item''s game, or its kind is not allowed in that slot');
END;

CREATE TRIGGER item_scope_goal_slot_ins BEFORE INSERT ON item_scope
FOR EACH ROW WHEN NEW.goal_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM game_slots AS gs INNER JOIN goals AS g ON g.game_id = gs.game_id
  WHERE g.id = NEW.goal_id AND gs.slot = NEW.slot AND gs.is_focus_subject = 1)
BEGIN
  SELECT RAISE(ABORT, 'item_scope: a goal can only be scoped in the focus-subject slot');
END;

INSERT INTO item_scope (goal_id, cue_id, slot, position, entity_id, group_id)
SELECT s.goal_id, s.cue_id, s.slot, s.position, s.entity_id, COALESCE(s.group_id, s.map_group_id)
FROM _stash_item_scope AS s;

CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok)
SELECT CASE WHEN
        (SELECT COUNT(*) FROM item_scope) = (SELECT COUNT(*) FROM _stash_item_scope)
  AND   (SELECT COUNT(*) FROM entity_groups) = (SELECT COUNT(*) FROM _stash_chg) + (SELECT COUNT(*) FROM _stash_mg)
  AND   (SELECT COUNT(*) FROM entity_group_members) = (SELECT COUNT(*) FROM _stash_chgm) + (SELECT COUNT(*) FROM _stash_mgm)
  AND   (SELECT COUNT(*) FROM ow_map_group_modes) = (SELECT COUNT(*) FROM _stash_mg WHERE mode_id IS NOT NULL)
  AND   NOT EXISTS (SELECT 1 FROM _stash_item_scope s WHERE NOT EXISTS (
          SELECT 1 FROM item_scope n WHERE n.ref_id = s.ref_id AND n.slot = s.slot AND n.position = s.position
            AND n.goal_id IS s.goal_id AND n.cue_id IS s.cue_id))
  THEN 1 END;
DROP TABLE _check;

DROP TABLE _stash_item_scope;
DROP TABLE _stash_chg;
DROP TABLE _stash_chgm;
DROP TABLE _stash_mg;
DROP TABLE _stash_mgm;
