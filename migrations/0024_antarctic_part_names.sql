-- Blizzard renamed two Antarctic Peninsula sub-maps in the 2026 rework:
-- Labs is now Drilling Rig and Sublevel is now Anomaly (Weekly Recall
-- "Nice Ice, Baby"). Same areas, new names, so only label and slug change.
-- The ids stay, so games logged on those parts and cues scoped to them
-- keep pointing at the same rows. 0010 was regenerated with the new names
-- and the same ids, so a fresh database lands in the same state and these
-- updates do nothing there.
UPDATE map_parts SET slug = 'drilling-rig', label = 'Drilling Rig' WHERE id = '0000000000Q61TYYAZ30H016T6' AND slug = 'labs';
UPDATE map_parts SET slug = 'anomaly', label = 'Anomaly' WHERE id = '0000000000WVXZCX6P5F13XPJ6' AND slug = 'sublevel';

-- A picker-built If stores its scope phrase ("On Antarctic Peninsula
-- (Labs)"); rewrite it so the cue page still reads it as the picker's
-- phrase. Only the exact phrase is touched, never a free-text "labs".
UPDATE cues SET if_text = REPLACE(if_text, 'Antarctic Peninsula (Labs)', 'Antarctic Peninsula (Drilling Rig)') WHERE if_text LIKE '%Antarctic Peninsula (Labs)%';
UPDATE cues SET if_text = REPLACE(if_text, 'Antarctic Peninsula (Sublevel)', 'Antarctic Peninsula (Anomaly)') WHERE if_text LIKE '%Antarctic Peninsula (Sublevel)%';
UPDATE lessons SET before_if = REPLACE(before_if, 'Antarctic Peninsula (Labs)', 'Antarctic Peninsula (Drilling Rig)') WHERE before_if LIKE '%Antarctic Peninsula (Labs)%';
UPDATE lessons SET before_if = REPLACE(before_if, 'Antarctic Peninsula (Sublevel)', 'Antarctic Peninsula (Anomaly)') WHERE before_if LIKE '%Antarctic Peninsula (Sublevel)%';
