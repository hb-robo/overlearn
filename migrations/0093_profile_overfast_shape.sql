-- game_accounts.profile_json now holds OverFast's player summary as sent
-- (OverfastPlayerSummary in src/data/ow/overfast/api.ts), not our own trimmed
-- shape. It is a cache, so the old rows are cleared and count as never fetched:
-- the next visit fetches them again. rank_snapshots keeps the rank history.
-- candidates_json keeps its rows: OverFast's field names were already used there.

UPDATE game_accounts
SET profile_json = NULL, fetched_at = NULL
WHERE profile_json IS NOT NULL;
