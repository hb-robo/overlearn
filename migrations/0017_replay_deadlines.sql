-- Replay deadlines (docs/plans/04-data-plan.md, "Replay deadlines").
--
-- version: the patch's key. Blizzard names Overwatch patches by date, so
-- it's the release date as YYYY-MM-DD; the patch-notes watcher matches on it.
-- title: what the patch was (Season 6, Hotfix, Bug fix update).
-- confirmed: 0 = expected (announced but not out) or found by the watcher
-- with wording it had to infer; an admin confirms it. Unconfirmed wipes
-- still count toward deadlines, so a review isn't left until too late.
-- replay_note: the patch notes' own words about replays, or why the row
-- says what it says.
ALTER TABLE game_patches ADD COLUMN title TEXT;
ALTER TABLE game_patches ADD COLUMN confirmed INTEGER NOT NULL DEFAULT 1 CHECK (confirmed IN (0, 1));
ALTER TABLE game_patches ADD COLUMN replay_note TEXT;
CREATE UNIQUE INDEX game_patches_version_idx ON game_patches (game_id, version);

-- Overwatch patches since September 2026, read off Blizzard's patch notes
-- (2026-12-06). Patch notes say "Replay codes have been wiped" or "Replay
-- codes from the <date> patch are still available"; full patches (season
-- and mid-season) say neither and start a new replay version. Times are
-- 11:00 Pacific, Blizzard's usual release time; the notes give dates only.
INSERT INTO game_patches (id, released_at, version, title, wipes_replays, confirmed, replay_note, source_url, game_id)
SELECT v.column1, v.column2, v.column3, v.column4, v.column5, v.column6, v.column7, v.column8, g.id
FROM (VALUES
  ('01M212TH80EQX4T5Y0GNXVYF11', '2026-09-08T18:00:00Z', '2026-09-08', 'Patch', 1, 1, 'No replay line. A full patch starts a new replay version; later hotfixes say codes "from the September 8 patch are still available".', 'https://overwatch.blizzard.com/en-us/news/patch-notes/live/2026/09/'),
  ('01M267KZ80MZ8YBYZHSYH6DJQ4', '2026-09-10T18:00:00Z', '2026-09-10', 'Hotfix', 0, 1, 'Replay codes from the September 8 patch are still available.', 'https://overwatch.blizzard.com/en-us/news/patch-notes/live/2026/09/'),
  ('01M2R8D080YEE09V97E9VZZ1AS', '2026-09-17T18:00:00Z', '2026-09-17', 'Hotfix', 0, 1, 'Replay codes from the September 8, 2026 patch are still available.', 'https://overwatch.blizzard.com/en-us/news/patch-notes/live/2026/09/'),
  ('01M354CK80QQWJ6KEM951SNJHP', '2026-09-22T18:00:00Z', '2026-09-22', 'Bug fix update', 1, 1, 'Replay codes have been wiped.', 'https://overwatch.blizzard.com/en-us/news/patch-notes/live/2026/09/'),
  ('01M495YN80B32RWR3KNJRZHTXX', '2026-10-06T18:00:00Z', '2026-10-06', 'Season 5', 1, 1, 'No replay line. A full patch starts a new replay version; a later hotfix says codes "from the October 6 patch are still available".', 'https://overwatch.blizzard.com/en-us/news/patch-notes/live/2026/10/'),
  ('01M4V6QP80R5K5Z9GKVTME3PZC', '2026-10-13T18:00:00Z', '2026-10-13', 'Hotfix', 0, 1, 'Replay codes from the October 6 patch are still available.', 'https://overwatch.blizzard.com/en-us/news/patch-notes/live/2026/10/'),
  ('01M5D7GQ80XPK4M7H8RMG6C50F', '2026-10-20T18:00:00Z', '2026-10-20', 'Bug fix update', 1, 1, 'Replay codes have been wiped.', 'https://overwatch.blizzard.com/en-us/news/patch-notes/live/2026/10/'),
  ('01M6HCGMW0EXSKACPFKJ07JQDA', '2026-11-03T19:00:00Z', '2026-11-03', 'Patch', 1, 1, 'No replay line. A full patch starts a new replay version; later hotfixes say codes "from the November 3 patch are still available".', 'https://overwatch.blizzard.com/en-us/news/patch-notes/live/2026/11/'),
  ('01M6PHA2W0YTS0EZY8B7TXK1AN', '2026-11-05T19:00:00Z', '2026-11-05', 'Hotfix', 0, 1, 'This is a hotfix update. Replay codes from the November 3 patch are still available.', 'https://overwatch.blizzard.com/en-us/news/patch-notes/live/2026/11/'),
  ('01M7JVNZW00JJ6291YPBXMT6TF', '2026-11-16T19:00:00Z', '2026-11-16', 'Hotfix', 0, 1, 'Replay codes from the November 3 patch are still available.', 'https://overwatch.blizzard.com/en-us/news/patch-notes/live/2026/11/'),
  ('01M8YME6W0ZJ9KQPXVJZV0CDRE', '2026-12-03T19:00:00Z', '2026-12-03', 'Hotfix', 0, 1, 'Replay codes from the November 3 patch are still available.', 'https://overwatch.blizzard.com/en-us/news/patch-notes/'),
  ('01M9BGDSW0BMHRHZ95H4DNP0NV', '2026-12-08T19:00:00Z', '2026-12-08', 'Season 6', 1, 0, 'Expected: season launches have wiped replays. Date from the in-game battle pass timer; time is a guess (11:00 Pacific).', 'https://www.dexerto.com/wikis/overwatch/overwatch-season-6-update/')
) v JOIN games g ON g.slug = 'ow2';

-- Matches logged before these rows existed point at no patch.
UPDATE matches SET patch_id = (
  SELECT p.id FROM game_patches p WHERE p.game_id = matches.game_id AND p.released_at <= matches.played_at
  ORDER BY p.released_at DESC LIMIT 1
);
