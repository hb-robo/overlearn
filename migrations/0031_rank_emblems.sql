-- Rank emblems, kept per tier (Hayden, 2026-12-08). OverFast only gives a
-- division's emblem inside a player's own career data, so every refresh
-- saves the emblems it sees here and the coach line can draw any tier a
-- player has been in. Served from /media/ranks/<tier>, never fetched
-- except from a stored URL.
--   division  the tier name ("gold"); tier the division number (0 = unknown)
CREATE TABLE rank_emblems (
  game_id TEXT NOT NULL REFERENCES games (id),
  division TEXT NOT NULL,
  tier INTEGER NOT NULL DEFAULT 0,
  icon_url TEXT NOT NULL,
  seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  PRIMARY KEY (game_id, division, tier)
);

-- Everything already fetched.
INSERT OR IGNORE INTO rank_emblems (game_id, division, tier, icon_url)
SELECT a.game_id, json_extract(j.value, '$.division'), COALESCE(json_extract(j.value, '$.tier'), 0), json_extract(j.value, '$.icon')
FROM game_accounts a, json_each(a.profile_json, '$.ranks') j
WHERE a.profile_json IS NOT NULL AND json_extract(j.value, '$.icon') LIKE 'https://%' AND json_extract(j.value, '$.division') IS NOT NULL;
