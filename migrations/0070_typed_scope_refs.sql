-- Typed scope references (Hayden, 2026-12-23): a pick on a goal or cue, and a
-- coach's profile pick, used to be one untyped id that could be a hero, a role,
-- a group or a map. Each kind now has its own column with a real foreign key.
--
--   item_scope          hero_id -> ow_heroes, role_id -> ow_roles,
--                       subrole_id -> ow_subroles, group_id -> custom_hero_groups,
--                       map_id -> ow_maps, map_group_id -> map_groups.
--                       Exactly one is set, and the slot decides which side:
--                       map takes the two map columns, me/ally/enemy the four
--                       hero-side ones. ref_id stays as a generated column (the
--                       one that is set), so every reader is unchanged; writers
--                       fill the typed column (src/data/scope-write.js).
--   coach_profile_picks hero_id -> ow_heroes or role_id -> ow_roles, exactly one.
--
-- Neither table has children, so each is copied to a _stash_ table, rebuilt
-- and filled from it (nothing else can cascade). The old ref_id column can't
-- coexist with a generated one of the same name, so a code-only revert after
-- this needs D1 Time Travel. The triggers that read item_scope are dropped
-- first, because SQLite's RENAME errors on a trigger that names a table that
-- is briefly gone, and created again at the end.
--
-- A new game adds a column per fact table it owns (dl_heroes, dl_roles ...) and
-- a rebuild of item_scope; SQLite can't change a CHECK in place.

-- Which table holds each id, for sorting the old picks into columns. An id in
-- two of them would duplicate rows, and one in none would lose the pick, so
-- both stop the migration before anything changes.
CREATE VIEW _scope_pick_kinds AS
SELECT id, 'hero' AS kind FROM ow_heroes
UNION ALL SELECT id, 'role' FROM ow_roles
UNION ALL SELECT id, 'subrole' FROM ow_subroles
UNION ALL SELECT id, 'group' FROM custom_hero_groups
UNION ALL SELECT id, 'map' FROM ow_maps
UNION ALL SELECT id, 'map_group' FROM map_groups;

CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok)
SELECT CASE WHEN
      NOT EXISTS (SELECT 1 FROM _scope_pick_kinds GROUP BY id HAVING COUNT(*) > 1)
  AND NOT EXISTS (
    SELECT 1 FROM item_scope s LEFT JOIN _scope_pick_kinds k ON k.id = s.ref_id
    WHERE k.kind IS NULL OR (s.slot = 'map') <> (k.kind IN ('map', 'map_group')))
  AND NOT EXISTS (
    SELECT 1 FROM coach_profile_picks p LEFT JOIN _scope_pick_kinds k ON k.id = p.scope_ref
    WHERE k.kind IS NULL OR k.kind NOT IN ('hero', 'role'))
  THEN 1 END;
DROP TABLE _check;

PRAGMA defer_foreign_keys = true;
DROP TABLE IF EXISTS _stash_item_scope;
DROP TABLE IF EXISTS _stash_coach_profile_picks;
CREATE TABLE _stash_item_scope AS SELECT * FROM item_scope; -- noqa: AM04
CREATE TABLE _stash_coach_profile_picks AS SELECT * FROM coach_profile_picks; -- noqa: AM04

DROP TRIGGER goals_scope_ins;
DROP TRIGGER goals_scope_upd;
DROP TRIGGER item_scope_game_ins;
DROP TABLE item_scope;
DROP TABLE coach_profile_picks;

CREATE TABLE item_scope (
  goal_id      TEXT REFERENCES goals (id) ON DELETE CASCADE,
  cue_id       TEXT REFERENCES cues (id) ON DELETE CASCADE,
  slot         TEXT NOT NULL CHECK (slot IN ('me', 'ally', 'enemy', 'map')),
  position     INTEGER NOT NULL DEFAULT 0,
  hero_id      TEXT REFERENCES ow_heroes (id),
  role_id      TEXT REFERENCES ow_roles (id),
  subrole_id   TEXT REFERENCES ow_subroles (id),
  group_id     TEXT REFERENCES custom_hero_groups (id),
  map_id       TEXT REFERENCES ow_maps (id),
  map_group_id TEXT REFERENCES map_groups (id),
  ref_id       TEXT GENERATED ALWAYS AS (COALESCE(hero_id, role_id, subrole_id, group_id, map_id, map_group_id)) VIRTUAL,
  CHECK ((goal_id IS NULL) <> (cue_id IS NULL)),
  CHECK (goal_id IS NULL OR slot = 'me'),
  CHECK ((hero_id IS NOT NULL) + (role_id IS NOT NULL) + (subrole_id IS NOT NULL) + (group_id IS NOT NULL) + (map_id IS NOT NULL) + (map_group_id IS NOT NULL) = 1),
  CHECK ((slot = 'map') = (map_id IS NOT NULL OR map_group_id IS NOT NULL))
);
CREATE UNIQUE INDEX item_scope_goal ON item_scope (goal_id, ref_id) WHERE goal_id IS NOT NULL;
CREATE UNIQUE INDEX item_scope_cue ON item_scope (cue_id, slot, ref_id) WHERE cue_id IS NOT NULL;
CREATE INDEX item_scope_ref ON item_scope (ref_id);
-- A foreign key looks its children up by the typed column when a row it points at changes.
CREATE INDEX item_scope_hero ON item_scope (hero_id) WHERE hero_id IS NOT NULL;
CREATE INDEX item_scope_role ON item_scope (role_id) WHERE role_id IS NOT NULL;
CREATE INDEX item_scope_subrole ON item_scope (subrole_id) WHERE subrole_id IS NOT NULL;
CREATE INDEX item_scope_group ON item_scope (group_id) WHERE group_id IS NOT NULL;
CREATE INDEX item_scope_map ON item_scope (map_id) WHERE map_id IS NOT NULL;
CREATE INDEX item_scope_map_group ON item_scope (map_group_id) WHERE map_group_id IS NOT NULL;

INSERT INTO item_scope (goal_id, cue_id, slot, position, hero_id, role_id, subrole_id, group_id, map_id, map_group_id)
SELECT s.goal_id, s.cue_id, s.slot, s.position,
  CASE k.kind WHEN 'hero' THEN s.ref_id END,
  CASE k.kind WHEN 'role' THEN s.ref_id END,
  CASE k.kind WHEN 'subrole' THEN s.ref_id END,
  CASE k.kind WHEN 'group' THEN s.ref_id END,
  CASE k.kind WHEN 'map' THEN s.ref_id END,
  CASE k.kind WHEN 'map_group' THEN s.ref_id END
FROM _stash_item_scope s JOIN _scope_pick_kinds k ON k.id = s.ref_id;

-- The pick belongs to the item's game: the foreign key proves the row exists,
-- not that it is the same game's.
CREATE TRIGGER item_scope_game_ins BEFORE INSERT ON item_scope
FOR EACH ROW WHEN
  (NEW.slot <> 'map' AND (SELECT game_id FROM scope_refs WHERE id = COALESCE(NEW.hero_id, NEW.role_id, NEW.subrole_id, NEW.group_id)) IS NOT COALESCE((SELECT game_id FROM goals WHERE id = NEW.goal_id), (SELECT game_id FROM cues WHERE id = NEW.cue_id)))
  OR (NEW.slot = 'map' AND COALESCE((SELECT game_id FROM ow_maps WHERE id = NEW.map_id), (SELECT game_id FROM map_groups WHERE id = NEW.map_group_id)) IS NOT (SELECT game_id FROM cues WHERE id = NEW.cue_id))
BEGIN
  SELECT RAISE(ABORT, 'item_scope: the pick is not a hero, group or map of the item''s game');
END;

-- goals.scope_kind/scope_ref still hold a goal's first pick for a revert (until
-- they are dropped); these keep item_scope in step when code writes them directly.
CREATE TRIGGER goals_scope_ins AFTER INSERT ON goals
FOR EACH ROW WHEN NEW.scope_kind <> 'all'
BEGIN
  INSERT INTO item_scope (goal_id, slot, position, hero_id, role_id, subrole_id, group_id)
  VALUES (NEW.id, 'me', 0, (SELECT id FROM ow_heroes WHERE id = NEW.scope_ref), (SELECT id FROM ow_roles WHERE id = NEW.scope_ref),
    (SELECT id FROM ow_subroles WHERE id = NEW.scope_ref), (SELECT id FROM custom_hero_groups WHERE id = NEW.scope_ref));
END;
CREATE TRIGGER goals_scope_upd AFTER UPDATE OF scope_kind, scope_ref ON goals
FOR EACH ROW WHEN NEW.scope_kind IS NOT OLD.scope_kind OR NEW.scope_ref IS NOT OLD.scope_ref
BEGIN
  DELETE FROM item_scope WHERE goal_id = NEW.id;
  INSERT INTO item_scope (goal_id, slot, position, hero_id, role_id, subrole_id, group_id)
  SELECT NEW.id, 'me', 0, (SELECT id FROM ow_heroes WHERE id = NEW.scope_ref), (SELECT id FROM ow_roles WHERE id = NEW.scope_ref),
    (SELECT id FROM ow_subroles WHERE id = NEW.scope_ref), (SELECT id FROM custom_hero_groups WHERE id = NEW.scope_ref)
  WHERE NEW.scope_kind <> 'all';
END;

-- A coach's picks: heroes and roles, in the order they picked them.
CREATE TABLE coach_profile_picks (
  user_id  TEXT NOT NULL REFERENCES coach_profiles (user_id) ON DELETE CASCADE,
  hero_id  TEXT REFERENCES ow_heroes (id),
  role_id  TEXT REFERENCES ow_roles (id),
  position INTEGER NOT NULL,
  CHECK ((hero_id IS NULL) <> (role_id IS NULL))
);
CREATE UNIQUE INDEX coach_profile_picks_pick ON coach_profile_picks (user_id, COALESCE(hero_id, role_id));
INSERT INTO coach_profile_picks (user_id, hero_id, role_id, position)
SELECT p.user_id, CASE k.kind WHEN 'hero' THEN p.scope_ref END, CASE k.kind WHEN 'role' THEN p.scope_ref END, p.position
FROM _stash_coach_profile_picks p JOIN _scope_pick_kinds k ON k.id = p.scope_ref;

CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok)
SELECT CASE WHEN
        (SELECT COUNT(*) FROM item_scope) = (SELECT COUNT(*) FROM _stash_item_scope)
  AND   (SELECT COUNT(*) FROM coach_profile_picks) = (SELECT COUNT(*) FROM _stash_coach_profile_picks)
  AND   NOT EXISTS (SELECT 1 FROM _stash_item_scope s WHERE NOT EXISTS (
          SELECT 1 FROM item_scope n WHERE n.ref_id = s.ref_id AND n.slot = s.slot AND n.position = s.position
            AND n.goal_id IS s.goal_id AND n.cue_id IS s.cue_id))
  THEN 1 END;
DROP TABLE _check;

DROP VIEW _scope_pick_kinds;
DROP TABLE _stash_item_scope;
DROP TABLE _stash_coach_profile_picks;
