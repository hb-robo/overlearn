-- Step 2 of the multi-game core (design: /mnt/project-files/data-model/design-goals.md).
-- The generic pick tables used to have one real FK column per kind of Overwatch
-- fact (hero_id, role_id, subrole_id, map_id). They now have ONE, entity_id ->
-- entities (0073, same ids as the ow_* rows), so a new game's heroes, lanes or
-- openings need no new column and no rebuild of item_scope:
--
--   item_scope          hero_id | role_id | subrole_id | map_id  ->  entity_id.
--                       group_id (custom_hero_groups) and map_group_id stay until
--                       step 3 merges groups. ref_id is still the one that is set.
--   coach_profile_picks hero_id | role_id  ->  entity_id.
--
-- What a slot accepts moves out of CHECK constraints into data:
--   game_slot_kinds(game_id, slot, kind) says which kinds of pick a slot takes
--   (kind is the entity's kind, or hero_group / map_group for the two group
--   columns). A trigger checks every pick against it and against the item's game.
--   A goal's picks must sit in the game's focus-subject slot (game_slots, 0073).
-- A new game adds rows to game_slots and game_slot_kinds, not a CHECK.
--
-- Not changed here, on purpose: goal_counts.hero_id, the match tables and
-- cues.part_id. Step 4 replaces them (match_picks), so rebuilding them now
-- would mean rebuilding them twice.
--
-- Neither table has children, so each is copied to a _stash_ table, rebuilt and
-- filled from it. Applying this migration triggers a rebuild of item_scope: a
-- code-only revert is not possible afterwards (readers still use ref_id, but
-- writers use entity_id); D1 Time Travel is the rollback.

CREATE TABLE game_slot_kinds (
  game_id TEXT NOT NULL,
  slot    TEXT NOT NULL,
  kind    TEXT NOT NULL CHECK (length(kind) BETWEEN 1 AND 24),
  PRIMARY KEY (game_id, slot, kind),
  FOREIGN KEY (game_id, slot) REFERENCES game_slots (game_id, slot)
);

INSERT INTO game_slot_kinds (game_id, slot, kind)
SELECT id, 'me', 'hero' FROM games WHERE slug = 'ow2';
INSERT INTO game_slot_kinds (game_id, slot, kind)
SELECT id, 'me', 'role' FROM games WHERE slug = 'ow2';
INSERT INTO game_slot_kinds (game_id, slot, kind)
SELECT id, 'me', 'subrole' FROM games WHERE slug = 'ow2';
INSERT INTO game_slot_kinds (game_id, slot, kind)
SELECT id, 'me', 'hero_group' FROM games WHERE slug = 'ow2';
INSERT INTO game_slot_kinds (game_id, slot, kind)
SELECT id, 'ally', 'hero' FROM games WHERE slug = 'ow2';
INSERT INTO game_slot_kinds (game_id, slot, kind)
SELECT id, 'ally', 'role' FROM games WHERE slug = 'ow2';
INSERT INTO game_slot_kinds (game_id, slot, kind)
SELECT id, 'ally', 'subrole' FROM games WHERE slug = 'ow2';
INSERT INTO game_slot_kinds (game_id, slot, kind)
SELECT id, 'ally', 'hero_group' FROM games WHERE slug = 'ow2';
INSERT INTO game_slot_kinds (game_id, slot, kind)
SELECT id, 'enemy', 'hero' FROM games WHERE slug = 'ow2';
INSERT INTO game_slot_kinds (game_id, slot, kind)
SELECT id, 'enemy', 'role' FROM games WHERE slug = 'ow2';
INSERT INTO game_slot_kinds (game_id, slot, kind)
SELECT id, 'enemy', 'subrole' FROM games WHERE slug = 'ow2';
INSERT INTO game_slot_kinds (game_id, slot, kind)
SELECT id, 'enemy', 'hero_group' FROM games WHERE slug = 'ow2';
INSERT INTO game_slot_kinds (game_id, slot, kind)
SELECT id, 'map', 'map' FROM games WHERE slug = 'ow2';
INSERT INTO game_slot_kinds (game_id, slot, kind)
SELECT id, 'map', 'map_group' FROM games WHERE slug = 'ow2';

-- Before anything changes, every pick must have an entity (or be a group), so
-- the copy loses nothing. Each table is tested on its own: D1 rejects a compound
-- SELECT of more than five terms.
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok)
SELECT CASE WHEN
      NOT EXISTS (
        SELECT 1 FROM item_scope s
        WHERE COALESCE(s.hero_id, s.role_id, s.subrole_id, s.map_id) IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM entities e WHERE e.id = COALESCE(s.hero_id, s.role_id, s.subrole_id, s.map_id)))
  AND NOT EXISTS (
        SELECT 1 FROM coach_profile_picks p
        WHERE NOT EXISTS (SELECT 1 FROM entities e WHERE e.id = COALESCE(p.hero_id, p.role_id)))
  THEN 1 END;
DROP TABLE _check;

PRAGMA defer_foreign_keys = true;
DROP TABLE IF EXISTS _stash_item_scope;
DROP TABLE IF EXISTS _stash_coach_profile_picks;
CREATE TABLE _stash_item_scope AS SELECT * FROM item_scope; -- noqa: AM04
CREATE TABLE _stash_coach_profile_picks AS SELECT * FROM coach_profile_picks; -- noqa: AM04

DROP TRIGGER item_scope_game_ins;
DROP TABLE item_scope;
DROP TABLE coach_profile_picks;

CREATE TABLE item_scope (
  goal_id      TEXT REFERENCES goals (id) ON DELETE CASCADE,
  cue_id       TEXT REFERENCES cues (id) ON DELETE CASCADE,
  slot         TEXT NOT NULL CHECK (length(slot) BETWEEN 1 AND 24),
  position     INTEGER NOT NULL DEFAULT 0,
  entity_id    TEXT REFERENCES entities (id),
  group_id     TEXT REFERENCES custom_hero_groups (id),
  map_group_id TEXT REFERENCES map_groups (id),
  ref_id       TEXT GENERATED ALWAYS AS (COALESCE(entity_id, group_id, map_group_id)) VIRTUAL,
  CHECK ((goal_id IS NULL) <> (cue_id IS NULL)),
  CHECK ((entity_id IS NOT NULL) + (group_id IS NOT NULL) + (map_group_id IS NOT NULL) = 1)
);
CREATE UNIQUE INDEX item_scope_goal ON item_scope (goal_id, ref_id) WHERE goal_id IS NOT NULL;
CREATE UNIQUE INDEX item_scope_cue ON item_scope (cue_id, slot, ref_id) WHERE cue_id IS NOT NULL;
CREATE INDEX item_scope_ref ON item_scope (ref_id);
-- A foreign key looks its children up by the typed column when a row it points at changes.
CREATE INDEX item_scope_entity ON item_scope (entity_id) WHERE entity_id IS NOT NULL;
CREATE INDEX item_scope_group ON item_scope (group_id) WHERE group_id IS NOT NULL;
CREATE INDEX item_scope_map_group ON item_scope (map_group_id) WHERE map_group_id IS NOT NULL;

-- A pick is of the item's game and of a kind its slot accepts. The foreign key
-- proves the row exists, not that it is the same game's.
CREATE TRIGGER item_scope_pick_ins BEFORE INSERT ON item_scope
FOR EACH ROW WHEN NOT EXISTS (
  SELECT 1 FROM game_slot_kinds AS k
  WHERE k.slot = NEW.slot
    AND k.game_id = COALESCE((SELECT g.game_id FROM goals AS g WHERE g.id = NEW.goal_id), (SELECT c.game_id FROM cues AS c WHERE c.id = NEW.cue_id))
    AND k.kind = COALESCE(
      (SELECT e.kind FROM entities AS e WHERE e.id = NEW.entity_id AND e.game_id = k.game_id),
      (SELECT 'hero_group' FROM custom_hero_groups AS x WHERE x.id = NEW.group_id AND x.game_id = k.game_id),
      (SELECT 'map_group' FROM map_groups AS x WHERE x.id = NEW.map_group_id AND x.game_id = k.game_id)))
BEGIN
  SELECT RAISE(ABORT, 'item_scope: the pick is not of the item''s game, or its kind is not allowed in that slot');
END;

-- A goal counts against the pick the player is (the focus-subject slot).
CREATE TRIGGER item_scope_goal_slot_ins BEFORE INSERT ON item_scope
FOR EACH ROW WHEN NEW.goal_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM game_slots AS gs INNER JOIN goals AS g ON g.game_id = gs.game_id
  WHERE g.id = NEW.goal_id AND gs.slot = NEW.slot AND gs.is_focus_subject = 1)
BEGIN
  SELECT RAISE(ABORT, 'item_scope: a goal can only be scoped in the focus-subject slot');
END;

INSERT INTO item_scope (goal_id, cue_id, slot, position, entity_id, group_id, map_group_id)
SELECT s.goal_id, s.cue_id, s.slot, s.position, COALESCE(s.hero_id, s.role_id, s.subrole_id, s.map_id), s.group_id, s.map_group_id
FROM _stash_item_scope AS s;

-- A coach's picks: heroes and roles, in the order they picked them. The pick
-- must be something a player of the game can be (an entity kind the focus slot
-- accepts), so a map can't be picked.
CREATE TABLE coach_profile_picks (
  user_id   TEXT NOT NULL REFERENCES coach_profiles (user_id) ON DELETE CASCADE,
  entity_id TEXT NOT NULL REFERENCES entities (id),
  position  INTEGER NOT NULL
);
CREATE UNIQUE INDEX coach_profile_picks_pick ON coach_profile_picks (user_id, entity_id);
CREATE INDEX coach_profile_picks_entity ON coach_profile_picks (entity_id);

CREATE TRIGGER coach_profile_picks_kind_ins BEFORE INSERT ON coach_profile_picks
FOR EACH ROW WHEN NOT EXISTS (
  SELECT 1 FROM entities AS e
  INNER JOIN game_slots AS gs ON gs.game_id = e.game_id AND gs.is_focus_subject = 1
  INNER JOIN game_slot_kinds AS k ON k.game_id = gs.game_id AND k.slot = gs.slot AND k.kind = e.kind
  WHERE e.id = NEW.entity_id)
BEGIN
  SELECT RAISE(ABORT, 'coach_profile_picks: the pick is not something a player of the game can be');
END;

INSERT INTO coach_profile_picks (user_id, entity_id, position)
SELECT p.user_id, COALESCE(p.hero_id, p.role_id), p.position FROM _stash_coach_profile_picks AS p;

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

DROP TABLE _stash_item_scope;
DROP TABLE _stash_coach_profile_picks;
