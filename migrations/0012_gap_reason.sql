-- Owed grades now come from two places: the player-zero import (games the
-- old tracker never graded) and widening a cue's scope (games with a live
-- replay that fit the new scope). The review says which.
ALTER TABLE cue_grade_gaps ADD COLUMN reason TEXT NOT NULL DEFAULT 'import' CHECK (reason IN ('import', 'widened'));
