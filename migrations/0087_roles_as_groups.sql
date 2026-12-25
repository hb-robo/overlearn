-- Roles and sub-roles become ordinary rows of entity_groups (design: Hayden,
-- 2026-12-25, "option 1 for roles"). A hero's role over time is a row of
-- entity_group_members with valid_from / valid_until, exactly like any other
-- group's membership. This replaces ow_roles, ow_subroles, ow_hero_roles, the
-- ow_hero_current_roles view and the hero_groups / hero_group_members /
-- scope_refs views that stitched them to the group tables.
--
--   entity_groups          kind gains 'role' and 'subrole'; new slug (a game's
--                          own short name for a curated group, NULL elsewhere)
--                          and parent_id (a sub-role's role).
--   entity_group_members   new valid_until (NULL = still in force). A hero is
--                          in one role and one sub-role at a time (trigger),
--                          and a sub-role membership lies inside the hero's
--                          membership of the parent role (trigger).
--   item_scope             a Support / Medic pick was an entity of kind role /
--                          subrole; it is now a group pick. The id is the same
--                          value, so ref_id and every stored scope are unchanged.
--   coach_profile_picks    same: entity_id or group_id.
--
-- Role and sub-role entities leave `entities` (a group is not an entity) and
-- the 'role' / 'subrole' slot kinds go: a role pick is a 'hero_group' pick.
-- Ids of roles, sub-roles and groups never change.
--
-- Rebuild: every table that names entity_groups is emptied (its rows kept in
-- _stash_ tables), the parent is rebuilt, rows go back, and row counts are
-- checked at the end. D1 Time Travel is the rollback.

-- Before anything changes: no role or sub-role entity is used by something
-- that cannot hold a group (match picks, goal counts, entity_parent), no role
-- id is also a group id, and every membership is a hero's.
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok)
SELECT CASE WHEN
      NOT EXISTS (SELECT 1 FROM match_picks AS p INNER JOIN entities AS e ON e.id = p.entity_id WHERE e.kind IN ('role', 'subrole'))
  AND NOT EXISTS (SELECT 1 FROM goal_counts AS c INNER JOIN entities AS e ON e.id = c.entity_id WHERE e.kind IN ('role', 'subrole'))
  AND NOT EXISTS (SELECT 1 FROM entity_parent AS p INNER JOIN entities AS e ON e.id IN (p.entity_id, p.parent_id) WHERE e.kind IN ('role', 'subrole'))
  AND NOT EXISTS (SELECT 1 FROM ow_roles AS r INNER JOIN entity_groups AS g ON g.id = r.id)
  AND NOT EXISTS (SELECT 1 FROM ow_subroles AS r INNER JOIN entity_groups AS g ON g.id = r.id)
  AND NOT EXISTS (SELECT 1 FROM ow_hero_roles AS h WHERE NOT EXISTS (SELECT 1 FROM ow_heroes AS x WHERE x.id = h.hero_id))
  THEN 1 END;
DROP TABLE _check;

DROP TABLE IF EXISTS _stash_item_scope;
DROP TABLE IF EXISTS _stash_groups;
DROP TABLE IF EXISTS _stash_members;
DROP TABLE IF EXISTS _stash_modes;
DROP TABLE IF EXISTS _stash_coach_picks;
DROP TABLE IF EXISTS _stash_hero_roles;
DROP TABLE IF EXISTS _stash_roles;
DROP TABLE IF EXISTS _stash_subroles;
CREATE TABLE _stash_item_scope AS SELECT goal_id, cue_id, slot, position, entity_id, group_id FROM item_scope; -- noqa: AM04
CREATE TABLE _stash_groups AS SELECT * FROM entity_groups; -- noqa: AM04
CREATE TABLE _stash_members AS SELECT * FROM entity_group_members; -- noqa: AM04
CREATE TABLE _stash_modes AS SELECT * FROM ow_map_group_modes; -- noqa: AM04
CREATE TABLE _stash_coach_picks AS SELECT * FROM coach_profile_picks; -- noqa: AM04
CREATE TABLE _stash_hero_roles AS SELECT * FROM ow_hero_roles; -- noqa: AM04
CREATE TABLE _stash_roles AS SELECT * FROM ow_roles; -- noqa: AM04
CREATE TABLE _stash_subroles AS SELECT * FROM ow_subroles; -- noqa: AM04

-- Views and triggers that name the tables being rebuilt go first. map_groups
-- and map_group_members are compatibility views dropped for good in 0086.
DROP VIEW IF EXISTS map_groups;
DROP VIEW IF EXISTS map_group_members;
DROP VIEW hero_groups;
DROP VIEW hero_group_members;
DROP VIEW scope_refs;
DROP VIEW ow_hero_current_roles;
DROP TRIGGER item_scope_pick_ins;
DROP TRIGGER item_scope_goal_slot_ins;
DROP TRIGGER coach_profile_picks_kind_ins;
DROP TRIGGER entity_group_members_ins;
DROP TRIGGER entity_group_members_upd;

DELETE FROM item_scope;
DROP TABLE entity_group_members;
DROP TABLE ow_map_group_modes;
DROP TABLE coach_profile_picks;
DROP TABLE entity_groups;

CREATE TABLE entity_groups (
  id          TEXT PRIMARY KEY,
  owner_id    TEXT REFERENCES users (id) ON DELETE CASCADE,
  game_id     TEXT NOT NULL REFERENCES games (id),
  kind        TEXT NOT NULL CHECK (kind IN ('role', 'subrole', 'curated', 'custom')),
  member_kind TEXT NOT NULL CHECK (length(member_kind) BETWEEN 1 AND 24),
  name        TEXT NOT NULL,
  slug        TEXT,
  parent_id   TEXT REFERENCES entity_groups (id),
  archived_at TEXT,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (id, game_id),
  CHECK ((kind = 'custom') = (owner_id IS NOT NULL)),
  CHECK ((kind = 'subrole') = (parent_id IS NOT NULL))
);
CREATE INDEX entity_groups_game ON entity_groups (game_id, member_kind);
CREATE INDEX entity_groups_owner ON entity_groups (owner_id) WHERE owner_id IS NOT NULL;
CREATE INDEX entity_groups_parent ON entity_groups (parent_id) WHERE parent_id IS NOT NULL;
CREATE UNIQUE INDEX entity_groups_slug ON entity_groups (game_id, kind, slug) WHERE slug IS NOT NULL;

CREATE TABLE entity_group_members (
  group_id    TEXT NOT NULL REFERENCES entity_groups (id) ON DELETE CASCADE,
  entity_id   TEXT NOT NULL REFERENCES entities (id),
  valid_from  TEXT NOT NULL DEFAULT '1970-01-01T00:00:00Z',
  valid_until TEXT,
  only_when   TEXT CHECK (only_when IS NULL OR length(only_when) BETWEEN 1 AND 40),
  PRIMARY KEY (group_id, entity_id, valid_from),
  CHECK (valid_until IS NULL OR valid_until > valid_from)
);
CREATE INDEX entity_group_members_entity ON entity_group_members (entity_id);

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

-- An entity is in one role (and one sub-role) at a time: periods of two groups
-- of the same kind never overlap for one member.
CREATE TRIGGER entity_group_members_one_role_ins BEFORE INSERT ON entity_group_members
FOR EACH ROW WHEN EXISTS (
  SELECT 1 FROM entity_groups AS g
  INNER JOIN entity_groups AS o ON o.kind = g.kind AND o.game_id = g.game_id AND o.id <> g.id
  INNER JOIN entity_group_members AS m ON m.group_id = o.id
  WHERE g.id = NEW.group_id AND g.kind IN ('role', 'subrole') AND m.entity_id = NEW.entity_id
    AND m.valid_from < COALESCE(NEW.valid_until, '9999') AND COALESCE(m.valid_until, '9999') > NEW.valid_from)
BEGIN
  SELECT RAISE(ABORT, 'entity_group_members: the hero is already in another role (or sub-role) in that period');
END;
CREATE TRIGGER entity_group_members_one_role_upd BEFORE UPDATE OF group_id, entity_id, valid_from, valid_until ON entity_group_members
FOR EACH ROW WHEN EXISTS (
  SELECT 1 FROM entity_groups AS g
  INNER JOIN entity_groups AS o ON o.kind = g.kind AND o.game_id = g.game_id
  INNER JOIN entity_group_members AS m ON m.group_id = o.id
  WHERE g.id = NEW.group_id AND g.kind IN ('role', 'subrole') AND m.entity_id = NEW.entity_id
    AND NOT (m.group_id = OLD.group_id AND m.entity_id = OLD.entity_id AND m.valid_from = OLD.valid_from)
    AND m.valid_from < COALESCE(NEW.valid_until, '9999') AND COALESCE(m.valid_until, '9999') > NEW.valid_from)
BEGIN
  SELECT RAISE(ABORT, 'entity_group_members: the hero is already in another role (or sub-role) in that period');
END;

-- A sub-role membership lies inside the same hero's membership of its role.
CREATE TRIGGER entity_group_members_subrole_ins BEFORE INSERT ON entity_group_members
FOR EACH ROW WHEN (SELECT parent_id FROM entity_groups WHERE id = NEW.group_id) IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM entity_groups AS g INNER JOIN entity_group_members AS p ON p.group_id = g.parent_id
  WHERE g.id = NEW.group_id AND p.entity_id = NEW.entity_id AND p.valid_from <= NEW.valid_from
    AND COALESCE(p.valid_until, '9999') >= COALESCE(NEW.valid_until, '9999'))
BEGIN
  SELECT RAISE(ABORT, 'entity_group_members: the sub-role must belong to the hero''s role in that period');
END;

-- Roles and sub-roles, with the ids they had. A role has no parent; a sub-role
-- points at its role.
INSERT INTO entity_groups (id, owner_id, game_id, kind, member_kind, name, slug, parent_id)
SELECT r.id, NULL, (SELECT g.id FROM ow_game AS g), 'role', 'hero', r.name, r.slug, NULL FROM ow_roles AS r;
INSERT INTO entity_groups (id, owner_id, game_id, kind, member_kind, name, slug, parent_id)
SELECT s.id, NULL, (SELECT g.id FROM ow_game AS g), 'subrole', 'hero', s.name, s.slug, s.role_id FROM ow_subroles AS s;
INSERT INTO entity_groups (id, owner_id, game_id, kind, member_kind, name, archived_at, created_at, updated_at)
SELECT id, owner_id, game_id, kind, member_kind, name, archived_at, created_at, updated_at FROM _stash_groups;
INSERT INTO ow_map_group_modes (group_id, mode_id) SELECT group_id, mode_id FROM _stash_modes;
INSERT INTO entity_group_members (group_id, entity_id, valid_from, only_when)
SELECT group_id, entity_id, valid_from, only_when FROM _stash_members;

-- Each ow_hero_roles row ran until the hero's next row (the old view's LEAD).
-- Roles first, so the sub-role trigger finds the role membership.
INSERT INTO entity_group_members (group_id, entity_id, valid_from, valid_until)
SELECT role_id, hero_id, valid_from, LEAD(valid_from) OVER (PARTITION BY hero_id ORDER BY valid_from)
FROM _stash_hero_roles;
INSERT INTO entity_group_members (group_id, entity_id, valid_from, valid_until)
SELECT subrole_id, hero_id, valid_from, valid_until FROM (
  SELECT subrole_id, hero_id, valid_from, LEAD(valid_from) OVER (PARTITION BY hero_id ORDER BY valid_from) AS valid_until
  FROM _stash_hero_roles)
WHERE subrole_id IS NOT NULL;

-- Picks of a role or sub-role were entities; they are group picks now.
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
SELECT s.goal_id, s.cue_id, s.slot, s.position,
  CASE WHEN e.kind IN ('role', 'subrole') THEN NULL ELSE s.entity_id END,
  COALESCE(s.group_id, CASE WHEN e.kind IN ('role', 'subrole') THEN s.entity_id END)
FROM _stash_item_scope AS s LEFT JOIN entities AS e ON e.id = s.entity_id;

-- Coach picks: a hero (entity) or a role (group), in the order picked.
CREATE TABLE coach_profile_picks (
  user_id   TEXT NOT NULL REFERENCES coach_profiles (user_id) ON DELETE CASCADE,
  entity_id TEXT REFERENCES entities (id),
  group_id  TEXT REFERENCES entity_groups (id),
  pick_id   TEXT GENERATED ALWAYS AS (COALESCE(entity_id, group_id)) VIRTUAL,
  position  INTEGER NOT NULL,
  CHECK ((entity_id IS NULL) <> (group_id IS NULL))
);
CREATE UNIQUE INDEX coach_profile_picks_pick ON coach_profile_picks (user_id, pick_id);
CREATE INDEX coach_profile_picks_entity ON coach_profile_picks (entity_id) WHERE entity_id IS NOT NULL;
CREATE INDEX coach_profile_picks_group ON coach_profile_picks (group_id) WHERE group_id IS NOT NULL;

-- A pick is something a player of the game can be: an entity kind, or a group
-- of such entities, that the focus slot accepts.
CREATE TRIGGER coach_profile_picks_kind_ins BEFORE INSERT ON coach_profile_picks
FOR EACH ROW WHEN NOT EXISTS (
  SELECT 1 FROM game_slots AS gs
  INNER JOIN game_slot_kinds AS k ON k.game_id = gs.game_id AND k.slot = gs.slot
  WHERE gs.is_focus_subject = 1 AND k.kind = COALESCE(
    (SELECT e.kind FROM entities AS e WHERE e.id = NEW.entity_id AND e.game_id = gs.game_id),
    (SELECT x.member_kind || '_group' FROM entity_groups AS x WHERE x.id = NEW.group_id AND x.game_id = gs.game_id)))
BEGIN
  SELECT RAISE(ABORT, 'coach_profile_picks: the pick is not something a player of the game can be');
END;

INSERT INTO coach_profile_picks (user_id, entity_id, group_id, position)
SELECT p.user_id,
  CASE WHEN e.kind IN ('role', 'subrole') THEN NULL ELSE p.entity_id END,
  CASE WHEN e.kind IN ('role', 'subrole') THEN p.entity_id END,
  p.position
FROM _stash_coach_picks AS p LEFT JOIN entities AS e ON e.id = p.entity_id;

-- Roles and sub-roles are no longer entities or entity kinds.
DELETE FROM entities WHERE kind IN ('role', 'subrole');
DELETE FROM game_slot_kinds WHERE kind IN ('role', 'subrole');
DROP TABLE ow_hero_roles;
DROP TABLE ow_subroles;
DROP TABLE ow_roles;

CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok)
SELECT CASE WHEN
        (SELECT COUNT(*) FROM item_scope) = (SELECT COUNT(*) FROM _stash_item_scope)
  AND   (SELECT COUNT(*) FROM coach_profile_picks) = (SELECT COUNT(*) FROM _stash_coach_picks)
  AND   (SELECT COUNT(*) FROM ow_map_group_modes) = (SELECT COUNT(*) FROM _stash_modes)
  AND   (SELECT COUNT(*) FROM entity_groups) = (SELECT COUNT(*) FROM _stash_groups) + (SELECT COUNT(*) FROM _stash_roles) + (SELECT COUNT(*) FROM _stash_subroles)
  AND   (SELECT COUNT(*) FROM entity_group_members) = (SELECT COUNT(*) FROM _stash_members)
          + (SELECT COUNT(*) FROM _stash_hero_roles) + (SELECT COUNT(*) FROM _stash_hero_roles WHERE subrole_id IS NOT NULL)
  AND   NOT EXISTS (SELECT 1 FROM _stash_item_scope AS s WHERE NOT EXISTS (
          SELECT 1 FROM item_scope AS n WHERE n.ref_id = COALESCE(s.entity_id, s.group_id) AND n.slot = s.slot AND n.position = s.position
            AND n.goal_id IS s.goal_id AND n.cue_id IS s.cue_id))
  THEN 1 END;
DROP TABLE _check;

DROP TABLE _stash_item_scope;
DROP TABLE _stash_groups;
DROP TABLE _stash_members;
DROP TABLE _stash_modes;
DROP TABLE _stash_coach_picks;
DROP TABLE _stash_hero_roles;
DROP TABLE _stash_roles;
DROP TABLE _stash_subroles;
