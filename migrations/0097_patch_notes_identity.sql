-- Two bugs in ow_game_patches. A patch an admin deleted came back at the next
-- patch sync, while Blizzard's notes for that month were still being read. And
-- changing a patch's release date also changed its version (its date in the
-- notes), so the sync didn't recognise it and added the patch a second time.
--
-- from_notes = 1 means the sync has seen the patch in Blizzard's notes, so its
-- version must not change. The first sync after this sets it on the patches in
-- this month's and last month's notes; older notes are not read again.
--
-- Additive, so the Worker running during the deploy still works.
ALTER TABLE ow_game_patches ADD COLUMN from_notes INTEGER NOT NULL DEFAULT 0 CHECK (from_notes IN (0, 1));

-- Patches from the notes that an admin deleted. The sync skips these versions.
CREATE TABLE ow_ignored_patches (
  version TEXT PRIMARY KEY,
  ignored_by TEXT REFERENCES users (id) ON DELETE SET NULL,
  ignored_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
) WITHOUT ROWID;
