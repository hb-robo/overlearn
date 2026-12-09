-- "How you got it" (Hayden, 2026-12-09): a goal or cue that isn't self-made
-- says where it came from wherever it shows. NULL = made by its owner.
--   'starter'  added from the starter library (/goals/library)
--   'coach'    assigned by a coach (assigned_by names them)
-- It is a label, not a claim of ownership over the idea.
ALTER TABLE goals ADD COLUMN origin TEXT CHECK (origin IN ('starter', 'coach'));
ALTER TABLE cues ADD COLUMN origin TEXT CHECK (origin IN ('starter', 'coach'));
