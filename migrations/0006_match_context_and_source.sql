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
-- source = 'owdb' matches; DELETE ... WHERE source = 'owdb' undoes the import.
ALTER TABLE matches ADD COLUMN source TEXT NOT NULL DEFAULT 'app'
  CHECK (source IN ('app', 'owdb'));
ALTER TABLE goals ADD COLUMN source TEXT NOT NULL DEFAULT 'app'
  CHECK (source IN ('app', 'owdb'));
ALTER TABLE cues ADD COLUMN source TEXT NOT NULL DEFAULT 'app'
  CHECK (source IN ('app', 'owdb'));
