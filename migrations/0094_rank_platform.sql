-- Overwatch ranks each BattleTag, and PC and console within it, separately.
--
-- game_accounts.shown_platform: whose ranks the player shows. NULL until they
-- choose: PC if it has any ranks, else console.
-- rank_snapshots.platform and account_id: where the rank was earned, and on
-- which game_accounts row. NULL on rows saved before this, which recorded
-- neither. account_id is not a foreign key: removing a BattleTag keeps its
-- history, and the id keeps it apart from the player's other accounts.
--
-- Additive, so the Worker running during the deploy keeps working.

ALTER TABLE game_accounts ADD COLUMN shown_platform TEXT CHECK (shown_platform IN ('pc', 'console'));
ALTER TABLE rank_snapshots ADD COLUMN platform TEXT CHECK (platform IN ('pc', 'console'));
ALTER TABLE rank_snapshots ADD COLUMN account_id TEXT;
CREATE INDEX rank_snapshots_account_idx ON rank_snapshots (account_id, platform, queue, taken_at);
