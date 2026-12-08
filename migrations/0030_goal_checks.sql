-- Spot checks on done goals (Hayden, 2026-12-08). An active goal is carried
-- into the match on purpose, so its counts are primed. Once a goal is done
-- it stops showing before you queue, and now and then a review asks for its
-- count anyway, unannounced. Holding target there is the test of automatic;
-- missing it puts the goal back in the queue.
--   done_at        when the goal was last marked done (NULL unless done)
--   check_*        the spot-check schedule, replayed from goal_checks the
--                  way cue schedules are replayed from cue_grades
ALTER TABLE goals ADD COLUMN done_at TEXT;
ALTER TABLE goals ADD COLUMN check_interval_days REAL;
ALTER TABLE goals ADD COLUMN check_ease REAL;
ALTER TABLE goals ADD COLUMN check_due_at TEXT;

-- One spot check per goal per game. total = 0 means it didn't come up,
-- which never moves the schedule.
CREATE TABLE goal_checks (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  goal_id TEXT NOT NULL REFERENCES goals (id) ON DELETE CASCADE,
  correct INTEGER NOT NULL CHECK (correct >= 0),
  total INTEGER NOT NULL CHECK (total >= 0),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (match_id, goal_id),
  CHECK (correct <= total)
);
CREATE INDEX goal_checks_goal_idx ON goal_checks (goal_id);

CREATE TRIGGER goal_checks_game_ins BEFORE INSERT ON goal_checks
WHEN (SELECT game_id FROM goals WHERE id = NEW.goal_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'goal_checks: goal and match are from different games');
END;

-- Goals already done start their schedule now: first check in 3 days.
UPDATE goals SET done_at = updated_at, check_interval_days = 3, check_ease = 2.5,
  check_due_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '+3 days')
WHERE status = 'done';
