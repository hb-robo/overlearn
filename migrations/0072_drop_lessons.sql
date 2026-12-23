-- lessons is gone. It was a link table from a game to the cue or goal its
-- review made (kind new / goal) or to a cue its review rewrote (kind sharpen,
-- the only kind with data of its own: the old wording).
--   made here   -> cues.made_in_match_id / goals.made_in_match_id
--   rewritten   -> cue_revisions (the old wording). A rewrite made in a review
--                  has its match_id (one row per game and cue); an edit made
--                  outside a review has none, so it is history but no lesson.
-- A deleted game clears made_in_match_id and drops its revisions, as it
-- dropped its lessons; the cue or goal stays.

ALTER TABLE cues ADD COLUMN made_in_match_id TEXT REFERENCES matches (id) ON DELETE SET NULL;
ALTER TABLE goals ADD COLUMN made_in_match_id TEXT REFERENCES matches (id) ON DELETE SET NULL;
CREATE INDEX cues_made_in ON cues (made_in_match_id) WHERE made_in_match_id IS NOT NULL;
CREATE INDEX goals_made_in ON goals (made_in_match_id) WHERE made_in_match_id IS NOT NULL;

CREATE TABLE cue_revisions (
  id TEXT PRIMARY KEY,
  cue_id TEXT NOT NULL REFERENCES cues (id) ON DELETE CASCADE,
  match_id TEXT REFERENCES matches (id) ON DELETE CASCADE,
  before_if TEXT,
  before_then TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (match_id, cue_id)
);
CREATE INDEX cue_revisions_cue ON cue_revisions (cue_id, created_at);

UPDATE cues SET made_in_match_id = (
  SELECT MIN(l.match_id) FROM lessons AS l WHERE l.cue_id = cues.id AND l.kind = 'new'
)
WHERE id IN (SELECT cue_id FROM lessons WHERE kind = 'new');

UPDATE goals SET made_in_match_id = (
  SELECT MIN(l.match_id) FROM lessons AS l WHERE l.goal_id = goals.id AND l.kind = 'goal'
)
WHERE id IN (SELECT goal_id FROM lessons WHERE kind = 'goal');

INSERT INTO cue_revisions (id, cue_id, match_id, before_if, before_then, created_at)
SELECT id, cue_id, match_id, before_if, before_then, created_at FROM lessons WHERE kind = 'sharpen';

CREATE TRIGGER cues_made_in_ins BEFORE INSERT ON cues
FOR EACH ROW WHEN NEW.made_in_match_id IS NOT NULL
    AND (SELECT game_id FROM matches WHERE id = NEW.made_in_match_id) IS NOT NEW.game_id
BEGIN
  SELECT RAISE(ABORT, 'cues: made in a match of another game');
END;
CREATE TRIGGER cues_made_in_upd BEFORE UPDATE OF made_in_match_id ON cues
FOR EACH ROW WHEN NEW.made_in_match_id IS NOT NULL
    AND (SELECT game_id FROM matches WHERE id = NEW.made_in_match_id) IS NOT NEW.game_id
BEGIN
  SELECT RAISE(ABORT, 'cues: made in a match of another game');
END;
CREATE TRIGGER goals_made_in_ins BEFORE INSERT ON goals
FOR EACH ROW WHEN NEW.made_in_match_id IS NOT NULL
    AND (SELECT game_id FROM matches WHERE id = NEW.made_in_match_id) IS NOT NEW.game_id
BEGIN
  SELECT RAISE(ABORT, 'goals: made in a match of another game');
END;
CREATE TRIGGER goals_made_in_upd BEFORE UPDATE OF made_in_match_id ON goals
FOR EACH ROW WHEN NEW.made_in_match_id IS NOT NULL
    AND (SELECT game_id FROM matches WHERE id = NEW.made_in_match_id) IS NOT NEW.game_id
BEGIN
  SELECT RAISE(ABORT, 'goals: made in a match of another game');
END;
CREATE TRIGGER cue_revisions_game_ins BEFORE INSERT ON cue_revisions
FOR EACH ROW WHEN NEW.match_id IS NOT NULL
    AND (SELECT game_id FROM cues WHERE id = NEW.cue_id) IS NOT (SELECT game_id FROM matches WHERE id = NEW.match_id)
BEGIN
  SELECT RAISE(ABORT, 'cue_revisions: cue is from another game than the match');
END;

DROP TABLE lessons;
