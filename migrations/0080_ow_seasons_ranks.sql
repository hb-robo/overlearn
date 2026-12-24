-- Overwatch seasons and the competitive rank ladder (Hayden, 2026-12-24).
--
-- ow_seasons: one row per Blizzard season, with the patches pointing at it
-- (ow_game_patches.season_id). Two eras (Hayden, 2026-12-24): era 'ow2' is the
-- numbered count, Season 1 (2022-10-04) to Season 20 (ended 2026-02-10); era
-- '2026' restarted the numbering as "2026 Season 1" to "2026 Season 6", and a
-- new year restarts it again. seq is the running count across eras (2026
-- Season 6 = 26), the number OverFast reports as competitive.pc.season, so
-- rank data can be joined to a season later. A season runs from its starts_at
-- until the next one starts, so there is no ends_at to keep in step.
-- Dates: seasons before 2026 and 2026 Seasons 1-3 are from press coverage
-- (dates only; the time is the usual 11:00 Pacific), 2026 Season 4 from the
-- 2026-08-11 patch notes, 2026 Seasons 5 and 6 are the patch rows already in
-- ow_game_patches (Season 6's patch is still unconfirmed). Names are the
-- season themes where known.
--
-- ow_ranks and ow_rank_divisions: the ladder. A rank (Bronze ... Champion) has
-- five divisions (5 lowest, 1 highest) and Blizzard draws two images: one per
-- rank, one per division number, so each is stored once (ow_ranks.icon_url,
-- ow_rank_divisions.icon_url). ow_rank_ladder lists all 40 steps with an
-- ordinal for sorting and range checks. rank_snapshots keeps its text
-- (rank_tier, rank_division) and joins on (game, slug, division); a generic
-- table gets no column for a game concept. ow_rank_emblems held the rank image
-- per (rank name, division number), the names being inverted
-- (division = rank, tier = division number); its images move into ow_ranks
-- and the table and its compatibility view are dropped.

CREATE TABLE ow_seasons (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games (id),
  era TEXT NOT NULL CHECK (length(era) BETWEEN 1 AND 12),
  number INTEGER NOT NULL CHECK (number >= 1),
  seq INTEGER NOT NULL CHECK (seq >= 1),
  name TEXT,
  starts_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (game_id, era, number),
  UNIQUE (game_id, seq)
);
CREATE INDEX ow_seasons_starts ON ow_seasons (game_id, starts_at);

INSERT INTO ow_seasons (id, game_id, era, number, name, starts_at, seq)
SELECT v.column1, g.id, v.column2, v.column3, v.column4, v.column5, v.column6
FROM (VALUES
  ('0000000000JJSRQ2M7WY1VYCQR', 'ow2', 1, NULL, '2022-10-04T18:00:00Z', 1),
  ('000000000064417MDC1BYBC6CA', 'ow2', 2, NULL, '2022-12-06T19:00:00Z', 2),
  ('00000000003YAZM22ZGPZ6QJQS', 'ow2', 3, NULL, '2023-02-07T19:00:00Z', 3),
  ('0000000000562PG9KD1JJW4RRS', 'ow2', 4, NULL, '2023-04-11T18:00:00Z', 4),
  ('0000000000XDKQ97THZ7KTNWJE', 'ow2', 5, NULL, '2023-06-13T18:00:00Z', 5),
  ('0000000000PA65MENYH6R2R243', 'ow2', 6, 'Invasion', '2023-08-10T18:00:00Z', 6),
  ('0000000000K5R0ATSDH0947E0T', 'ow2', 7, 'Rise of Darkness', '2023-10-10T18:00:00Z', 7),
  ('0000000000TA4TSKCNGNPTYB8Q', 'ow2', 8, 'Call of the Hunt', '2023-12-05T19:00:00Z', 8),
  ('0000000000Q8EXH5Z650KYD1Y4', 'ow2', 9, 'Champions', '2024-02-13T19:00:00Z', 9),
  ('000000000010B22S5C17XYJ6R2', 'ow2', 10, 'Venture Forth', '2024-04-16T18:00:00Z', 10),
  ('0000000000G2NFB9T1A7R75G7Y', 'ow2', 11, 'Super Mega Ultrawatch', '2024-06-20T18:00:00Z', 11),
  ('0000000000DHEF3RHY3DKZMG8D', 'ow2', 12, 'New Frontiers', '2024-08-20T18:00:00Z', 12),
  ('0000000000F1ZEQ0WCX8SSBJN3', 'ow2', 13, 'Spellbinder', '2024-10-15T18:00:00Z', 13),
  ('00000000004YWTVPW56YQ546VX', 'ow2', 14, 'Hazard', '2024-12-10T19:00:00Z', 14),
  ('0000000000KZ52H0XSVTSZ7F8Q', 'ow2', 15, 'Honor and Glory', '2025-02-18T19:00:00Z', 15),
  ('0000000000B2FAENZJW7YNQG5T', 'ow2', 16, 'Stadium', '2025-04-22T18:00:00Z', 16),
  ('0000000000V1SR9JRS40N2Y0K6', 'ow2', 17, 'Powered Up!', '2025-06-24T18:00:00Z', 17),
  ('00000000007WT5G3ZM2GH318BN', 'ow2', 18, 'Stadium Quick Play', '2025-08-26T18:00:00Z', 18),
  ('0000000000NH7TDWNVGJDV2H2N', 'ow2', 19, 'Haunted Masquerade', '2025-10-14T18:00:00Z', 19),
  ('00000000003F0HZAYQEDW9G02V', 'ow2', 20, 'Vendetta', '2025-12-09T19:00:00Z', 20),
  ('0000000000N2ZS2BDYM7XQB94J', '2026', 1, 'Reign of Talon', '2026-02-10T19:00:00Z', 21),
  ('00000000004JMKT4RT6A9YSZW7', '2026', 2, 'Summit', '2026-04-14T18:00:00Z', 22),
  ('0000000000PPAMBZHAFTGSA4PX', '2026', 3, 'Into the Tiger''s Den', '2026-06-16T18:00:00Z', 23),
  ('00000000002MX38F6ZJE6ATMF9', '2026', 4, 'Heroes of Busan', '2026-08-11T18:00:00Z', 24),
  ('00000000009WMTCX38FSJJRXXZ', '2026', 5, NULL, '2026-10-06T18:00:00Z', 25),
  ('0000000000YQ245FVN5ZAB8K56', '2026', 6, NULL, '2026-12-08T19:00:00Z', 26)
) v INNER JOIN games g ON g.slug = 'ow2';

ALTER TABLE ow_game_patches ADD COLUMN season_id TEXT REFERENCES ow_seasons (id);
CREATE INDEX ow_game_patches_season ON ow_game_patches (season_id);

UPDATE ow_game_patches SET season_id = (
  SELECT s.id FROM ow_seasons s
  WHERE s.game_id = ow_game_patches.game_id AND s.starts_at <= ow_game_patches.released_at
  ORDER BY s.starts_at DESC LIMIT 1
);

-- A patch's season must be of the patch's game.
CREATE TRIGGER ow_game_patches_season_ins BEFORE INSERT ON ow_game_patches
WHEN NEW.season_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'ow_game_patches: season is of another game')
  WHERE NOT EXISTS (SELECT 1 FROM ow_seasons WHERE id = NEW.season_id AND game_id = NEW.game_id);
END;
CREATE TRIGGER ow_game_patches_season_upd BEFORE UPDATE OF season_id, game_id ON ow_game_patches
WHEN NEW.season_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'ow_game_patches: season is of another game')
  WHERE NOT EXISTS (SELECT 1 FROM ow_seasons WHERE id = NEW.season_id AND game_id = NEW.game_id);
END;

CREATE TABLE ow_ranks (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games (id),
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  ordinal INTEGER NOT NULL CHECK (ordinal >= 1),
  icon_url TEXT,
  icon_seen_at TEXT,
  UNIQUE (game_id, slug),
  UNIQUE (game_id, ordinal)
);

INSERT INTO ow_ranks (id, game_id, slug, name, ordinal)
SELECT v.column1, g.id, v.column2, v.column3, v.column4
FROM (VALUES
  ('0000000000VTZ7DYS8451Y2B92', 'bronze', 'Bronze', 1),
  ('0000000000CPAG1K5EWMMRPK78', 'silver', 'Silver', 2),
  ('0000000000808B6TGRFXZHXQ36', 'gold', 'Gold', 3),
  ('000000000038MWE1ZB4XD5RNP1', 'platinum', 'Platinum', 4),
  ('00000000000J8TDGS7RJCBDB8R', 'diamond', 'Diamond', 5),
  ('00000000007CWC6BWS8R3J31B3', 'master', 'Master', 6),
  ('000000000040T9MFTXZDCCYB96', 'grandmaster', 'Grandmaster', 7),
  ('0000000000JD1PREADGFGF343V', 'champion', 'Champion', 8)
) v INNER JOIN games g ON g.slug = 'ow2';

CREATE TABLE ow_rank_divisions (
  game_id TEXT NOT NULL REFERENCES games (id),
  division INTEGER NOT NULL CHECK (division BETWEEN 1 AND 9),
  icon_url TEXT,
  icon_seen_at TEXT,
  PRIMARY KEY (game_id, division)
);

INSERT INTO ow_rank_divisions (game_id, division)
SELECT g.id, v.column1
FROM (VALUES (5), (4), (3), (2), (1)) v INNER JOIN games g ON g.slug = 'ow2';

-- Bring the saved rank images across: the best-numbered division's image per rank.
UPDATE ow_ranks SET
  icon_url = (
    SELECT e.icon_url FROM ow_rank_emblems e WHERE e.game_id = ow_ranks.game_id AND e.division = ow_ranks.slug
    ORDER BY CASE e.tier WHEN 0 THEN 9 ELSE e.tier END LIMIT 1),
  icon_seen_at = (
    SELECT e.seen_at FROM ow_rank_emblems e WHERE e.game_id = ow_ranks.game_id AND e.division = ow_ranks.slug
    ORDER BY CASE e.tier WHEN 0 THEN 9 ELSE e.tier END LIMIT 1);

DROP VIEW rank_emblems;
DROP TABLE ow_rank_emblems;

-- Every step of the ladder, lowest first: Bronze 5 is 1, Champion 1 is 40.
CREATE VIEW ow_rank_ladder AS
SELECT
  r.game_id,
  r.slug AS rank_slug,
  r.name AS rank_name,
  d.division,
  r.icon_url AS rank_icon_url,
  d.icon_url AS division_icon_url,
  (r.ordinal - 1) * (SELECT max(x.division) FROM ow_rank_divisions x WHERE x.game_id = r.game_id)
    + (SELECT max(x.division) FROM ow_rank_divisions x WHERE x.game_id = r.game_id) - d.division + 1 AS ordinal
FROM ow_ranks r INNER JOIN ow_rank_divisions d ON d.game_id = r.game_id;
