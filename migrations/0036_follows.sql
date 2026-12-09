-- Players following players (Hayden, 2026-12-09). A follow shows the
-- followee's recent games in a small section on the signed-in home. A
-- student follows their coach automatically when they accept coaching
-- (source 'coach'); either kind can be removed with Unfollow. Existing
-- active coaching links are backfilled below.
CREATE TABLE follows (
  follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'self' CHECK (source IN ('self', 'coach')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (follower_id, followee_id),
  CHECK (follower_id <> followee_id)
);
CREATE INDEX follows_followee_idx ON follows (followee_id);
INSERT OR IGNORE INTO follows (follower_id, followee_id, source)
  SELECT student_id, coach_id, 'coach' FROM coach_students WHERE status = 'active' AND student_id IS NOT NULL;
