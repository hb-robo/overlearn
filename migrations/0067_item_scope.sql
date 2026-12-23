-- One scope table for goals and cues (Hayden, 2026-12-22). A cue's scope was
-- rows in cue_scope; a goal's was one (scope_kind, scope_ref) pair, so a goal
-- could only be Any hero, one hero or one group. Now both use item_scope: one
-- row per picked hero or group, and no rows means "any hero".
--   goal_id | cue_id  exactly one is set, both are real foreign keys
--   slot              me | ally | enemy | map; goals only have me
--   ref_id            hero or hero group (me, ally, enemy), map or map group
--                     (map). Not a foreign key (several tables, and
--                     hero_groups is a view), so a trigger checks the game.
-- Same copy-check pattern as item_provenance (0063).
--
-- Expand step only:
--   * cue_scope stays as it was, frozen and unused after this migration. A
--     later migration drops it.
--   * goals keeps scope_kind and scope_ref. The code still reads them for now,
--     and triggers below copy every goal insert or scope change into
--     item_scope, so the two never disagree. A later change moves the goal code
--     onto item_scope, and the triggers and old columns go with it.

CREATE TABLE item_scope (
  goal_id TEXT REFERENCES goals (id) ON DELETE CASCADE,
  cue_id TEXT REFERENCES cues (id) ON DELETE CASCADE,
  slot TEXT NOT NULL CHECK (slot IN ('me', 'ally', 'enemy', 'map')),
  ref_id TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  CHECK ((goal_id IS NULL) <> (cue_id IS NULL)),
  CHECK (goal_id IS NULL OR slot = 'me')
);
CREATE UNIQUE INDEX item_scope_goal ON item_scope (goal_id, ref_id) WHERE goal_id IS NOT NULL;
CREATE UNIQUE INDEX item_scope_cue ON item_scope (cue_id, slot, ref_id) WHERE cue_id IS NOT NULL;
CREATE INDEX item_scope_ref ON item_scope (ref_id);

INSERT INTO item_scope (cue_id, slot, ref_id, position)
SELECT cue_id, slot, ref_id, position FROM cue_scope;

INSERT INTO item_scope (goal_id, slot, ref_id, position)
SELECT id, 'me', scope_ref, 0 FROM goals WHERE scope_kind <> 'all' AND scope_ref IS NOT NULL;

-- Every row must have arrived, or the next statement fails and the migration stops.
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok) SELECT
  CASE WHEN
    (SELECT COUNT(*) FROM item_scope WHERE cue_id IS NOT NULL) = (SELECT COUNT(*) FROM cue_scope)
    AND (SELECT COUNT(*) FROM item_scope WHERE goal_id IS NOT NULL) = (SELECT COUNT(*) FROM goals WHERE scope_kind <> 'all')
  THEN 1 END;
DROP TABLE _check;

-- Every pick must belong to its owner's game: heroes and groups for me, ally
-- and enemy, maps and map groups for map.
CREATE TRIGGER item_scope_game_ins BEFORE INSERT ON item_scope
FOR EACH ROW WHEN
  (NEW.slot <> 'map' AND (SELECT game_id FROM scope_refs WHERE id = NEW.ref_id) IS NOT COALESCE((SELECT game_id FROM goals WHERE id = NEW.goal_id), (SELECT game_id FROM cues WHERE id = NEW.cue_id)))
  OR (NEW.slot = 'map' AND COALESCE((SELECT game_id FROM ow_maps WHERE id = NEW.ref_id), (SELECT game_id FROM map_groups WHERE id = NEW.ref_id)) IS NOT (SELECT game_id FROM cues WHERE id = NEW.cue_id))
BEGIN
  SELECT RAISE(ABORT, 'item_scope: the pick is not a hero, group or map of the item''s game');
END;

-- Keep a goal's rows in step with its scope columns until the goal code uses
-- item_scope directly.
CREATE TRIGGER goals_scope_ins AFTER INSERT ON goals
FOR EACH ROW WHEN NEW.scope_kind <> 'all'
BEGIN
  INSERT INTO item_scope (goal_id, slot, ref_id, position) VALUES (NEW.id, 'me', NEW.scope_ref, 0);
END;
CREATE TRIGGER goals_scope_upd AFTER UPDATE OF scope_kind, scope_ref ON goals
FOR EACH ROW WHEN NEW.scope_kind IS NOT OLD.scope_kind OR NEW.scope_ref IS NOT OLD.scope_ref
BEGIN
  DELETE FROM item_scope WHERE goal_id = NEW.id;
  INSERT INTO item_scope (goal_id, slot, ref_id, position) SELECT NEW.id, 'me', NEW.scope_ref, 0 WHERE NEW.scope_kind <> 'all';
END;
