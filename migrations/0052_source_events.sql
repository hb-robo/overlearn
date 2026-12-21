-- What changed on a source, as it happened (Hayden, 2026-12-21): the History
-- feed lists only the changes, not new totals. One row per change; the feed
-- groups changes made close together. label is the item's words at the time
-- (a goal title, a cue's Then, a note), so a removed item can still be named.
CREATE TABLE source_events (
  id         TEXT PRIMARY KEY,
  source_id  TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL CHECK (kind IN ('created', 'added', 'removed', 'renamed', 'relinked')),
  item_kind  TEXT CHECK (item_kind IN ('goal', 'cue', 'note')),
  item_id    TEXT,
  label      TEXT CHECK (label IS NULL OR length(label) <= 200),
  created_at TEXT NOT NULL
);
CREATE INDEX source_events_source ON source_events (source_id, created_at);
-- Sources that already exist: when they were made, and when each of the
-- owner's goals, cues and notes was added to them.
INSERT INTO source_events (id, source_id, kind, created_at) SELECT lower(hex(randomblob(12))), id, 'created', created_at FROM sources;
INSERT INTO source_events (id, source_id, kind, item_kind, item_id, label, created_at)
  SELECT lower(hex(randomblob(12))), s.id, 'added', 'goal', g.id, substr(g.title, 1, 200), g.created_at FROM goals g JOIN sources s ON s.id = g.source_id AND s.user_id = g.user_id WHERE g.archived_at IS NULL;
INSERT INTO source_events (id, source_id, kind, item_kind, item_id, label, created_at)
  SELECT lower(hex(randomblob(12))), s.id, 'added', 'cue', c.id, substr(c.then_text, 1, 200), c.created_at FROM cues c JOIN sources s ON s.id = c.source_id AND s.user_id = c.user_id WHERE c.archived_at IS NULL;
INSERT INTO source_events (id, source_id, kind, item_kind, item_id, label, created_at)
  SELECT lower(hex(randomblob(12))), source_id, 'added', 'note', id, substr(body, 1, 200), created_at FROM source_notes;
