-- When a player grades cues: "log" (in the log form, while the game is
-- fresh), "review" (only on the review page) or "both".
ALTER TABLE users ADD COLUMN cue_grading TEXT NOT NULL DEFAULT 'both' CHECK (cue_grading IN ('log', 'review', 'both'));
