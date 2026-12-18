-- Changelog (Hayden, 2026-12-18): short notes about what changed, written by
-- admins. published_at NULL = draft. Published notes and the Atom feed are
-- public; only admins write them (/admin/changelog).
CREATE TABLE changelog_entries (
  id           TEXT PRIMARY KEY,
  title        TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  body         TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 8000),
  published_at TEXT,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX changelog_published ON changelog_entries (published_at DESC);
