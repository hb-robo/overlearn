-- A review can now leave several lessons: new cues, sharpened cues and
-- hero-only goals, any mix. lessons.match_id loses its UNIQUE (SQLite can't
-- drop a constraint in place, so the table is rebuilt; nothing references
-- it). A cue is a game's lesson at most once: sharpening the same cue twice
-- in one review keeps the first "before" wording.

PRAGMA defer_foreign_keys = true;

CREATE TABLE lessons_new (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  cue_id TEXT REFERENCES cues (id) ON DELETE CASCADE,
  goal_id TEXT REFERENCES goals (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('new', 'sharpen', 'goal')),
  before_if TEXT,
  before_then TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  CHECK ((kind = 'goal') = (goal_id IS NOT NULL)),
  CHECK ((cue_id IS NULL) = (goal_id IS NOT NULL))
);
INSERT INTO lessons_new (id, match_id, cue_id, goal_id, kind, before_if, before_then, created_at)
  SELECT id, match_id, cue_id, goal_id, kind, before_if, before_then, created_at FROM lessons;
DROP TABLE lessons;
ALTER TABLE lessons_new RENAME TO lessons;

CREATE INDEX lessons_match ON lessons (match_id, created_at);
CREATE UNIQUE INDEX lessons_match_cue ON lessons (match_id, cue_id);

CREATE TRIGGER lessons_game_ins BEFORE INSERT ON lessons
FOR EACH ROW WHEN (NEW.cue_id IS NOT NULL AND (SELECT game_id FROM cues WHERE id = NEW.cue_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.goal_id IS NOT NULL AND (SELECT game_id FROM goals WHERE id = NEW.goal_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'lessons: cue or goal is from another game than the match');
END;
CREATE TRIGGER lessons_game_upd BEFORE UPDATE OF cue_id, goal_id, match_id ON lessons
FOR EACH ROW WHEN (NEW.cue_id IS NOT NULL AND (SELECT game_id FROM cues WHERE id = NEW.cue_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
    OR (NEW.goal_id IS NOT NULL AND (SELECT game_id FROM goals WHERE id = NEW.goal_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id))
BEGIN
  SELECT RAISE(ABORT, 'lessons: cue or goal is from another game than the match');
END;
