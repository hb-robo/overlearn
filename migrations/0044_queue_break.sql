-- "Queue break" settings (Hayden, 2026-12-12): interventions on Home that ask
-- the player to stop before queueing again. queue_break_reviews = how many
-- expected reviews can be waiting before the review banner shows (0 = off,
-- default 5). queue_break_tilt = the session-long drift (tilt) break banner.
ALTER TABLE users ADD COLUMN queue_break_reviews INTEGER NOT NULL DEFAULT 5 CHECK (queue_break_reviews BETWEEN 0 AND 50);
ALTER TABLE users ADD COLUMN queue_break_tilt INTEGER NOT NULL DEFAULT 1 CHECK (queue_break_tilt IN (0, 1));
