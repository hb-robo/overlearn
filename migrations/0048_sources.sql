-- Sources (Hayden, 2026-12-20): a player links an outside resource (a VOD
-- review, a guide, a video) and lists what they took from it: goals, cues and
-- plain context notes. Every linked goal and cue carries a tag back to the
-- source. Notes are context only: never graded, scheduled or counted.
-- Deleting a source unlinks its goals and cues; it never deletes them.
CREATE TABLE sources (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id    TEXT NOT NULL,
  title      TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  url        TEXT CHECK (url IS NULL OR length(url) <= 500),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX sources_user ON sources (user_id, game_id, created_at DESC);
CREATE TABLE source_notes (
  id         TEXT PRIMARY KEY,
  source_id  TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  body       TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
  created_at TEXT NOT NULL
);
CREATE INDEX source_notes_source ON source_notes (source_id, created_at);
ALTER TABLE goals ADD COLUMN source_id TEXT REFERENCES sources(id) ON DELETE SET NULL;
ALTER TABLE cues ADD COLUMN source_id TEXT REFERENCES sources(id) ON DELETE SET NULL;
CREATE INDEX goals_source ON goals (source_id) WHERE source_id IS NOT NULL;
CREATE INDEX cues_source ON cues (source_id) WHERE source_id IS NOT NULL;
