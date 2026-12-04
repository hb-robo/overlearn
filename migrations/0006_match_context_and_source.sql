-- Match context the quick log can record for every player, plus provenance
-- for the player-zero import (docs/plans/05-player-zero-import.md).
--
-- format / competitive / stack_size come from the old tracker, where they
-- drove the queue and stack splits. Nullable, so the quick log may skip them.
-- Formats are per game (game_formats); the game module caps stack_size.
ALTER TABLE matches ADD COLUMN format_id TEXT REFERENCES game_formats (id);
ALTER TABLE matches ADD COLUMN competitive INTEGER CHECK (competitive IN (0, 1));
ALTER TABLE matches ADD COLUMN stack_size INTEGER CHECK (stack_size >= 1);

-- The old free-text "play differently" note, kept verbatim. Only imported
-- matches have one; new matches put their words in goal_results.note.
ALTER TABLE matches ADD COLUMN legacy_note TEXT;

-- Where a row came from. Child rows (match_heroes, goal_results,
-- match_others, cue_grades, lessons) follow their parent, so only the three
-- parents carry it. The review queue and completeness stats skip
-- source = 'owdb' matches, except for open cue_grade_gaps (below);
-- DELETE ... WHERE source = 'owdb' undoes the import.
ALTER TABLE matches ADD COLUMN source TEXT NOT NULL DEFAULT 'app'
  CHECK (source IN ('app', 'owdb'));
ALTER TABLE goals ADD COLUMN source TEXT NOT NULL DEFAULT 'app'
  CHECK (source IN ('app', 'owdb'));
ALTER TABLE cues ADD COLUMN source TEXT NOT NULL DEFAULT 'app'
  CHECK (source IN ('app', 'owdb'));

-- Imported games that owe a cue a grade. The old tracker graduated a card
-- after two days of "applied" and then only offered "again" until it was
-- due, so games played while it was graduated (or where a grade was left
-- blank) have none. Under Overlearn's rules the cue was still learning and
-- would have surfaced. old_status is the old card's state in that game:
-- 'scheduled' = graduated early, 'learning' or 'due' = left blank.
-- A gap is open while no cue_grades row exists for the same (cue, match);
-- grading the cue in that game closes it. An imported game with an open
-- gap counts as incomplete.
CREATE TABLE cue_grade_gaps (
  cue_id TEXT NOT NULL REFERENCES cues (id) ON DELETE CASCADE,
  match_id TEXT NOT NULL REFERENCES matches (id) ON DELETE CASCADE,
  old_status TEXT NOT NULL CHECK (old_status IN ('learning', 'scheduled', 'due')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (cue_id, match_id)
);
CREATE INDEX cue_grade_gaps_match_idx ON cue_grade_gaps (match_id);
