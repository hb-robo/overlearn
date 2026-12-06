-- Multi-user accounts, step 3: the first run for a new player (mock in the
-- accounts and first-run plan). Accounts from before this have done it.
-- start_seen_at: the first-goal page was used or skipped.
-- results_asked_at: the first log asked whether to track win/loss.
-- log_hints_left: first logs that still show the side notes.
-- first_loop_at: the "one full loop" page after the first review was shown.
ALTER TABLE users ADD COLUMN start_seen_at TEXT;
ALTER TABLE users ADD COLUMN results_asked_at TEXT;
ALTER TABLE users ADD COLUMN log_hints_left INTEGER NOT NULL DEFAULT 3 CHECK (log_hints_left >= 0);
ALTER TABLE users ADD COLUMN first_loop_at TEXT;
UPDATE users SET start_seen_at = created_at, results_asked_at = created_at, log_hints_left = 0, first_loop_at = created_at;
