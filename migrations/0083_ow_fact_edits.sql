-- Hand edits to Overwatch facts (admin screens, Hayden 2026-12-24).
--
-- Some fact columns are refreshed automatically: the OverFast kit sync writes
-- ability and perk descriptions, tiers and icons; the rank image refresh writes
-- rank and division icons; a "Season N" patch moves the season's start. An admin
-- who corrects one of those by hand must not have it overwritten on the next
-- refresh. ow_fact_edits remembers which field of which row was set by hand; the
-- refreshes skip those fields, and "use the synced value again" deletes the row.

CREATE TABLE ow_fact_edits (
  table_name TEXT NOT NULL CHECK (table_name IN ('ow_abilities', 'ow_perks', 'ow_ranks', 'ow_rank_divisions', 'ow_seasons')),
  row_id TEXT NOT NULL,
  field TEXT NOT NULL,
  edited_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  edited_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (table_name, row_id, field)
) WITHOUT ROWID;
