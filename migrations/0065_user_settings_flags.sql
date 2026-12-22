-- users had 29 columns: identity, eight settings and five onboarding
-- timestamps beside them (Hayden, 2026-12-22). Settings and one-time flags
-- move out; the old columns stay frozen and unread until the users rebuild
-- (the next migration) drops them together with the fake email.
--   user_settings  one row per user, typed columns with the same defaults and
--                  checks. A trigger gives every new user a row, so no insert
--                  site has to remember.
--   user_flags     one row per one-time thing a user has seen or answered
--                  (start_seen, results_asked, first_loop,
--                  private_notice_dismissed): a new nag is a new key, not a
--                  new column. setup_at stays on users: it gates the app.

CREATE TABLE user_settings (
  user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  track_results INTEGER NOT NULL DEFAULT 0 CHECK (track_results IN (0, 1)),
  track_checkins INTEGER NOT NULL DEFAULT 1 CHECK (track_checkins IN (0, 1)),
  cue_grading TEXT NOT NULL DEFAULT 'both' CHECK (cue_grading IN ('log', 'review', 'both')),
  notify_email INTEGER NOT NULL DEFAULT 1 CHECK (notify_email IN (0, 1)),
  suggest_from TEXT NOT NULL DEFAULT 'following' CHECK (suggest_from IN ('following', 'mutual', 'any', 'nobody')),
  queue_break_reviews INTEGER NOT NULL DEFAULT 5 CHECK (queue_break_reviews BETWEEN 0 AND 50),
  queue_break_tilt INTEGER NOT NULL DEFAULT 1 CHECK (queue_break_tilt IN (0, 1)),
  log_hints_left INTEGER NOT NULL DEFAULT 3 CHECK (log_hints_left >= 0)
);

INSERT INTO user_settings (user_id, track_results, track_checkins, cue_grading, notify_email, suggest_from, queue_break_reviews, queue_break_tilt, log_hints_left)
  SELECT id, track_results, track_checkins, cue_grading, notify_email, suggest_from, queue_break_reviews, queue_break_tilt, log_hints_left FROM users;

CREATE TRIGGER users_default_settings AFTER INSERT ON users
BEGIN
  INSERT INTO user_settings (user_id) VALUES (NEW.id);
END;

CREATE TABLE user_flags (
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  key TEXT NOT NULL CHECK (key IN ('start_seen', 'results_asked', 'first_loop', 'private_notice_dismissed')),
  at TEXT NOT NULL,
  PRIMARY KEY (user_id, key)
) WITHOUT ROWID;

INSERT INTO user_flags (user_id, key, at) SELECT id, 'start_seen', start_seen_at FROM users WHERE start_seen_at IS NOT NULL;
INSERT INTO user_flags (user_id, key, at) SELECT id, 'results_asked', results_asked_at FROM users WHERE results_asked_at IS NOT NULL;
INSERT INTO user_flags (user_id, key, at) SELECT id, 'first_loop', first_loop_at FROM users WHERE first_loop_at IS NOT NULL;
INSERT INTO user_flags (user_id, key, at) SELECT id, 'private_notice_dismissed', private_notice_dismissed_at FROM users WHERE private_notice_dismissed_at IS NOT NULL;
