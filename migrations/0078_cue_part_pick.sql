-- cues.part_id was an Overwatch map segment stored in a generic table (the last
-- typed game column on cues). It is now a scope pick like the cue's hero or map:
-- one item_scope row in slot 'part', whose entity is of kind 'part' (0073; its
-- map is its entity_parent). A new game names its own slot and kind
-- (a lane, a phase) with rows in game_slots and game_slot_kinds, not a column.
--
--   game_slots       + (ow2, 'part'), not the focus subject
--   game_slot_kinds  + (ow2, 'part', 'part'): only a cue may pick one, because
--                    a goal can only be scoped in the focus-subject slot.
--   cues.part_id     copied to item_scope, then dropped.
--
-- Nothing is rebuilt: ALTER TABLE ... DROP COLUMN touches only cues, so the
-- tables that point at cues (cue_grades, cue_grade_gaps, cue_revisions,
-- item_scope, item_provenance, ...) keep every row. The old game check on the
-- column (cues_game_ins / cues_game_upd) is replaced by item_scope_pick_ins,
-- which already requires a pick to be of the cue's game and of an allowed kind.
-- Whether the part sits on the cue's map is still checked by the forms, as
-- before; no trigger, so no existing cue can fail to come across.
--
-- Rolling back: code-only revert breaks (the column is gone). Either use D1
-- Time Travel, or run the reverse SQL in the PR description: add the column,
-- copy the 'part' rows back, recreate the two triggers.

INSERT INTO game_slots (game_id, slot, is_focus_subject)
SELECT id, 'part', 0 FROM games WHERE slug = 'ow2';
INSERT INTO game_slot_kinds (game_id, slot, kind)
SELECT id, 'part', 'part' FROM games WHERE slug = 'ow2';

-- Stop before copying if a cue's part has no entity (0073 made one per part).
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok)
SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM cues c WHERE c.part_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM entities e WHERE e.id = c.part_id AND e.kind = 'part')) THEN 1 END;
DROP TABLE _check;

INSERT INTO item_scope (cue_id, slot, position, entity_id)
SELECT id, 'part', 0, part_id FROM cues WHERE part_id IS NOT NULL;

CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok)
SELECT CASE WHEN
      (SELECT COUNT(*) FROM item_scope WHERE slot = 'part') = (SELECT COUNT(*) FROM cues WHERE part_id IS NOT NULL)
  AND NOT EXISTS (
      SELECT 1 FROM cues c WHERE c.part_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM item_scope s WHERE s.cue_id = c.id AND s.slot = 'part' AND s.entity_id = c.part_id))
  THEN 1 END;
DROP TABLE _check;

DROP TRIGGER cues_game_ins;
DROP TRIGGER cues_game_upd;
ALTER TABLE cues DROP COLUMN part_id;
