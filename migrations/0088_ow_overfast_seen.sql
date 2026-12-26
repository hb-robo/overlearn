-- What OverFast last said about each hero and map (the catalog sync,
-- src/data/ow-catalog.js). The sync acts only when OverFast's answer differs
-- from what it said last time, so a role or sub-role an admin set by hand is
-- not reverted every three hours; it changes only when Blizzard changes it.
-- Collect-only: rows are never deleted.
CREATE TABLE ow_overfast_seen (
  kind TEXT NOT NULL CHECK (kind IN ('hero', 'map')),
  key TEXT NOT NULL,
  role TEXT,
  subrole TEXT,
  modes TEXT,
  seen_at TEXT NOT NULL,
  PRIMARY KEY (kind, key)
);
