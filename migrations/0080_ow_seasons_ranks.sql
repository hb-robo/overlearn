-- Overwatch seasons and the competitive rank ladder (Hayden, 2026-12-24).
--
-- ow_seasons: one row per Blizzard season, with the patches pointing at it
-- (ow_game_patches.season_id). A season runs from its starts_at until the
-- next season's starts_at, so there is no ends_at to keep in step. Numbers are
-- the 2026 "Reign of Talon" numbering (Season 1 = 2026-02-10; Season 20 was
-- the last of the old count). Dates: Seasons 1-3 from press coverage (dates
-- only, time of day is the usual 11:00 Pacific), Season 4 from the 2026-08-11
-- patch notes, Seasons 5 and 6 are the patch rows already in ow_game_patches.
-- Season 6's row follows its patch, which is still unconfirmed. Names are the
-- season themes where known; 5 and 6 are unnamed so far.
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
  number INTEGER NOT NULL CHECK (number >= 1),
  name TEXT,
  starts_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (game_id, number)
);
CREATE INDEX ow_seasons_starts ON ow_seasons (game_id, starts_at);

INSERT INTO ow_seasons (id, game_id, number, name, starts_at)
SELECT v.column1, g.id, v.column2, v.column3, v.column4
FROM (VALUES
  ('0000000000YQ8EJ6CWMC9YBA74', 1, 'Reign of Talon', '2026-02-10T19:00:00Z'),
  ('0000000000AX33BNBZGABE14A5', 2, 'Summit', '2026-04-14T18:00:00Z'),
  ('0000000000PXV0E5XGF2XTFR7P', 3, 'Into the Tiger''s Den', '2026-06-16T18:00:00Z'),
  ('0000000000CYGXYFA396YZ6BTR', 4, 'Heroes of Busan', '2026-08-11T18:00:00Z'),
  ('0000000000PJFCK1HASNP226M2', 5, NULL, '2026-10-06T18:00:00Z'),
  ('0000000000C0DT4YQE2SS4H1S3', 6, NULL, '2026-12-08T19:00:00Z')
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
