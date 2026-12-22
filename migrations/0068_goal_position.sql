-- Goals get one ordering and stop being "active" or "queued" per scope
-- (Hayden, 2026-12-22). Which goal a hero plays under was already worked out
-- when it is needed (compareGoals): coach goals first, then pinned ones, then
-- the player's own order, widest scope first by default. The stored
-- active/queued flag, queue_pos and rank_pos were bookkeeping around that, so
-- a goal can now fit any combination of heroes and groups (item_scope) without
-- a "scope" that has to be unique.
--
-- position is the one ordering of a player's live goals (lower = earlier). The
-- backfill sorts them exactly as compareGoals does today, so every hero sees
-- the same list as before: tier (coach, pinned, rest), then the manual
-- rank_pos, then newest pin / widest scope, then active before queued, then
-- queue_pos, then age. Done, library and archived goals have no position.
--
-- Expand step only. status keeps its values (the code now treats active and
-- queued alike), queue_pos, rank_pos, scope_kind and scope_ref stay in place,
-- unused or kept in step for a revert. A later migration rebuilds goals
-- without them.

ALTER TABLE goals ADD COLUMN position INTEGER;

UPDATE goals SET position = (
  SELECT r.n FROM (
    SELECT g.id AS id, ROW_NUMBER() OVER (
      PARTITION BY g.user_id, g.game_id
      ORDER BY
        CASE WHEN p.kind = 'coach' THEN 0 WHEN g.pinned_at IS NOT NULL THEN 1 ELSE 2 END ASC,
        g.rank_pos IS NULL ASC, g.rank_pos ASC,
        CASE WHEN p.kind <> 'coach' OR p.kind IS NULL THEN g.pinned_at END DESC,
        CASE WHEN (p.kind IS NULL OR p.kind <> 'coach') AND g.pinned_at IS NULL THEN CASE g.scope_kind WHEN 'all' THEN 0 WHEN 'group' THEN 1 ELSE 2 END ELSE 0 END ASC,
        CASE g.status WHEN 'active' THEN 0 ELSE 1 END ASC,
        g.queue_pos IS NULL ASC, g.queue_pos ASC, g.created_at ASC, g.id ASC
    ) AS n
    FROM goals AS g LEFT JOIN item_provenance AS p ON p.goal_id = g.id
    WHERE g.status IN ('active', 'queued') AND g.archived_at IS NULL
  ) AS r WHERE r.id = goals.id
);

CREATE INDEX goals_position ON goals (user_id, game_id, position) WHERE position IS NOT NULL;

-- Two goals in one scope are fine now.
DROP INDEX goals_one_active_per_scope;

-- Every live goal has a position, and nobody shares one.
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok) SELECT
  CASE WHEN
    (SELECT COUNT(*) FROM goals WHERE status IN ('active', 'queued') AND archived_at IS NULL AND position IS NULL) = 0
    AND (SELECT COUNT(*) FROM (SELECT user_id, game_id, position FROM goals WHERE position IS NOT NULL GROUP BY user_id, game_id, position HAVING COUNT(*) > 1)) = 0
  THEN 1 END;
DROP TABLE _check;
