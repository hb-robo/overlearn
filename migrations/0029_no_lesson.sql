-- no_lesson: 1 when the player finished a review with "Nothing new this
-- game" instead of a lesson. Lessons are optional but expected (Hayden,
-- 2026-12-08): the review still asks for one, and never ticks this for you.
ALTER TABLE matches ADD COLUMN no_lesson INTEGER NOT NULL DEFAULT 0 CHECK (no_lesson IN (0, 1));
