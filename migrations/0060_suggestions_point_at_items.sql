-- A suggestion is an interaction between two players that points at a goal or
-- cue (Hayden, 2026-12-22). It used to carry its own copy of the item (title,
-- if/then, scope as text). Now the item lives once, in goals or cues, owned
-- by the sender; the recipient sees the live version and accepting copies it.
--
-- Pending suggestions keep working: each becomes a goal or cue of the sender
-- (same id as the suggestion), and the new row points at it. Answered ones
-- keep their status and dates but point at nothing (the accepted copy is the
-- recipient's own goal or cue, tagged suggested_by).

-- A goal is active when its scope is free (nothing else active there, and no
-- earlier migrated goal took it), else it queues at the back.
INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, success_text, failure_text, target_pct, status, queue_pos)
WITH pending (id, user_id, game_id, scope_kind, scope_ref, title, success_text, failure_text, target_pct, rn, scope_rn) AS (
  SELECT
    s.id, s.from_id, s.game_id, s.scope_kind, s.scope_ref, s.title, s.success_text, s.failure_text, COALESCE(s.target_pct, 80),
    ROW_NUMBER() OVER (PARTITION BY s.from_id, s.game_id ORDER BY s.created_at, s.id),
    ROW_NUMBER() OVER (PARTITION BY s.from_id, s.game_id, s.scope_kind, s.scope_ref ORDER BY s.created_at, s.id)
  FROM suggestions AS s WHERE s.kind = 'goal' AND s.status = 'pending'
),
placed (id, user_id, game_id, scope_kind, scope_ref, title, success_text, failure_text, target_pct, rn, scope_rn, active) AS (
  SELECT
    p.*,
    p.scope_rn = 1 AND NOT EXISTS (
      SELECT 1 FROM goals AS g
      WHERE g.user_id = p.user_id AND g.game_id = p.game_id AND g.status = 'active' AND g.archived_at IS NULL
        AND g.scope_kind = p.scope_kind AND g.scope_ref IS p.scope_ref
    )
  FROM pending AS p
)
SELECT
  id, user_id, game_id, scope_kind, scope_ref, title, success_text, failure_text, target_pct,
  CASE WHEN active THEN 'active' ELSE 'queued' END,
  CASE WHEN active THEN NULL ELSE (SELECT COALESCE(MAX(g.queue_pos), 0) FROM goals AS g WHERE g.user_id = placed.user_id AND g.game_id = placed.game_id) + rn END
FROM placed;

INSERT INTO cues (id, user_id, author_id, game_id, if_text, then_text, part_id, state)
SELECT s.id, s.from_id, s.from_id, s.game_id, s.if_text, s.then_text, s.part_id, 'suggested'
FROM suggestions AS s WHERE s.kind = 'cue' AND s.status = 'pending';

-- Their scope, split the same way as in 0059 (the map is map_ref when set, else map_id).
INSERT INTO cue_scope (cue_id, slot, ref_id, position)
WITH RECURSIVE lists (cue_id, slot, rest, item, position) AS (
  SELECT id, 'me', me_ref || ',', '', -1 FROM suggestions WHERE kind = 'cue' AND status = 'pending' AND me_ref IS NOT NULL AND me_ref <> ''
  UNION ALL
  SELECT id, 'ally', ally_ref || ',', '', -1 FROM suggestions WHERE kind = 'cue' AND status = 'pending' AND ally_ref IS NOT NULL AND ally_ref <> ''
  UNION ALL
  SELECT id, 'enemy', enemy_ref || ',', '', -1 FROM suggestions WHERE kind = 'cue' AND status = 'pending' AND enemy_ref IS NOT NULL AND enemy_ref <> ''
  UNION ALL
  SELECT id, 'map', COALESCE(NULLIF(map_ref, ''), map_id) || ',', '', -1 FROM suggestions WHERE kind = 'cue' AND status = 'pending' AND COALESCE(NULLIF(map_ref, ''), map_id) IS NOT NULL
  UNION ALL
  SELECT cue_id, slot, substr(rest, instr(rest, ',') + 1), trim(substr(rest, 1, instr(rest, ',') - 1)), position + 1
  FROM lists WHERE rest <> ''
)
SELECT cue_id, slot, item, position FROM lists WHERE item <> '';

CREATE TABLE suggestions_new (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL REFERENCES games (id),
  from_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- What is suggested: the sender's goal or cue. Exactly one while pending.
  goal_id TEXT REFERENCES goals (id) ON DELETE CASCADE,
  cue_id TEXT REFERENCES cues (id) ON DELETE CASCADE,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'dismissed')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  resolved_at TEXT,
  CHECK (status <> 'pending' OR (goal_id IS NULL) <> (cue_id IS NULL))
);

INSERT INTO suggestions_new (id, game_id, from_id, to_id, goal_id, cue_id, note, status, created_at, resolved_at)
SELECT
  id, game_id, from_id, to_id,
  CASE WHEN kind = 'goal' AND status = 'pending' THEN id END,
  CASE WHEN kind = 'cue' AND status = 'pending' THEN id END,
  note, status, created_at, resolved_at
FROM suggestions;

DROP TABLE suggestions;
ALTER TABLE suggestions_new RENAME TO suggestions;
CREATE INDEX suggestions_to_idx ON suggestions (to_id, game_id, status);
CREATE INDEX suggestions_from_idx ON suggestions (from_id, created_at);
