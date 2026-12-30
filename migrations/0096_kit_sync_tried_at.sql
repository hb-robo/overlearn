-- ow_kit_sync.synced_at meant the latest try, failed or not. In the other sync
-- tables it means the last success, and an ability whose last_seen_at is behind
-- it counts as dropped by OverFast, so a failed read made a hero's whole kit look
-- dropped. The latest try is now tried_at, and synced_at the last success, as in
-- ow_hero_stats_sync.
--
-- A row whose latest try failed doesn't say when it last worked, so its synced_at
-- starts out NULL until the next good read (failures are retried after 6 hours).
--
-- A rebuild, because synced_at was NOT NULL. Only the cron writes this table: a
-- kit sync that runs before the new Worker is deployed fails, and the next one
-- picks up the same heroes.

CREATE TABLE ow_kit_sync_new (
  hero_id TEXT PRIMARY KEY REFERENCES ow_heroes (id),
  tried_at TEXT NOT NULL,
  synced_at TEXT,
  error TEXT
);
INSERT INTO ow_kit_sync_new (hero_id, tried_at, synced_at, error)
SELECT
  hero_id,
  synced_at,
  CASE WHEN error IS NULL THEN synced_at END,
  error
FROM ow_kit_sync;
DROP TABLE ow_kit_sync;
ALTER TABLE ow_kit_sync_new RENAME TO ow_kit_sync;
