-- How a goal or cue reached its owner, in one place (Hayden, 2026-12-22).
-- Goals and cues each carried five overlapping columns (origin, assigned_by /
-- author_id, suggested_by, credit_text + credit_url, source_id), so a row
-- could say contradictory things. Now every item has at most one
-- item_provenance row: no row means self-made.
--   kind         starter | coach | player | source
--   from_user_id who handed it over (coach and player only)
--   source_id    the source it came from (source only)
-- A credit ("From Tale's VOD review") is a source nobody can browse:
-- sources.listed = 0 keeps it out of the follow feed, the History feed and
-- other players' view, while the tag renders from the same row.
-- Goals also gain author_id, who wrote the item. It travels with copies;
-- from_user_id is only the person who gave it to you.
--
-- This is the expand and the contract in one step: the old columns are
-- dropped at the end, after a check that every item that had provenance has
-- a row. Overlap is resolved coach, then source, then credit, then player,
-- then starter (the coach rules decide goal order, so coach must survive).
-- DROP COLUMN only touches goals and cues themselves, so no child rows move.

ALTER TABLE sources ADD COLUMN listed INTEGER NOT NULL DEFAULT 1 CHECK (listed IN (0, 1));

CREATE TABLE item_provenance (
  goal_id TEXT UNIQUE REFERENCES goals (id) ON DELETE CASCADE,
  cue_id TEXT UNIQUE REFERENCES cues (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('starter', 'coach', 'player', 'source')),
  from_user_id TEXT REFERENCES users (id) ON DELETE SET NULL,
  source_id TEXT REFERENCES sources (id) ON DELETE CASCADE,
  CHECK ((goal_id IS NULL) <> (cue_id IS NULL)),
  CHECK ((kind = 'source') = (source_id IS NOT NULL)),
  CHECK (kind IN ('coach', 'player') OR from_user_id IS NULL)
);
CREATE INDEX item_provenance_source ON item_provenance (source_id) WHERE source_id IS NOT NULL;
CREATE INDEX item_provenance_from ON item_provenance (from_user_id) WHERE from_user_id IS NOT NULL;

ALTER TABLE goals ADD COLUMN author_id TEXT REFERENCES users (id) ON DELETE SET NULL;
UPDATE goals SET author_id = COALESCE(assigned_by, suggested_by, user_id);
UPDATE cues SET author_id = COALESCE(suggested_by, author_id, user_id);

-- Credits become sources with no page: one per person, game and credit.
CREATE TABLE _credit_src (user_id TEXT NOT NULL, game_id TEXT NOT NULL, title TEXT NOT NULL, url TEXT, source_id TEXT NOT NULL);
INSERT INTO _credit_src (user_id, game_id, title, url, source_id)
  SELECT user_id, game_id, title, url, lower(hex(randomblob(16))) FROM (
    SELECT user_id, game_id, substr(trim(credit_text), 1, 120) AS title, substr(credit_url, 1, 500) AS url
    FROM goals WHERE source_id IS NULL AND origin IS NOT 'coach' AND assigned_by IS NULL AND trim(COALESCE(credit_text, '')) <> ''
    UNION
    SELECT user_id, game_id, substr(trim(credit_text), 1, 120), substr(credit_url, 1, 500)
    FROM cues WHERE source_id IS NULL AND origin IS NOT 'coach' AND trim(COALESCE(credit_text, '')) <> ''
  );
INSERT INTO sources (id, user_id, game_id, title, url, created_at, updated_at, listed)
  SELECT source_id, user_id, game_id, title, url, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), strftime('%Y-%m-%dT%H:%M:%SZ', 'now'), 0 FROM _credit_src;

INSERT INTO item_provenance (goal_id, kind, from_user_id, source_id)
  SELECT g.id,
    CASE WHEN g.assigned_by IS NOT NULL OR g.origin = 'coach' THEN 'coach'
         WHEN g.source_id IS NOT NULL OR cs.source_id IS NOT NULL THEN 'source'
         WHEN g.suggested_by IS NOT NULL THEN 'player'
         ELSE 'starter' END,
    CASE WHEN g.assigned_by IS NOT NULL OR g.origin = 'coach' THEN g.assigned_by
         WHEN g.source_id IS NOT NULL OR cs.source_id IS NOT NULL THEN NULL
         WHEN g.suggested_by IS NOT NULL THEN g.suggested_by END,
    CASE WHEN g.assigned_by IS NOT NULL OR g.origin = 'coach' THEN NULL ELSE COALESCE(g.source_id, cs.source_id) END
  FROM goals g
  LEFT JOIN _credit_src cs ON cs.user_id = g.user_id AND cs.game_id = g.game_id AND cs.title = substr(trim(g.credit_text), 1, 120) AND cs.url IS substr(g.credit_url, 1, 500)
  WHERE g.assigned_by IS NOT NULL OR g.origin IS NOT NULL OR g.source_id IS NOT NULL OR g.suggested_by IS NOT NULL OR cs.source_id IS NOT NULL;

INSERT INTO item_provenance (cue_id, kind, from_user_id, source_id)
  SELECT c.id,
    CASE WHEN c.origin = 'coach' THEN 'coach'
         WHEN c.source_id IS NOT NULL OR cs.source_id IS NOT NULL THEN 'source'
         WHEN c.suggested_by IS NOT NULL THEN 'player'
         ELSE 'starter' END,
    CASE WHEN c.origin = 'coach' THEN c.author_id
         WHEN c.source_id IS NOT NULL OR cs.source_id IS NOT NULL THEN NULL
         WHEN c.suggested_by IS NOT NULL THEN c.suggested_by END,
    CASE WHEN c.origin = 'coach' THEN NULL ELSE COALESCE(c.source_id, cs.source_id) END
  FROM cues c
  LEFT JOIN _credit_src cs ON cs.user_id = c.user_id AND cs.game_id = c.game_id AND cs.title = substr(trim(c.credit_text), 1, 120) AND cs.url IS substr(c.credit_url, 1, 500)
  WHERE c.origin IS NOT NULL OR c.source_id IS NOT NULL OR c.suggested_by IS NOT NULL OR cs.source_id IS NOT NULL;
DROP TABLE _credit_src;

-- Stop here if any item with an old tag lost it.
CREATE TABLE _check (ok INTEGER NOT NULL);
INSERT INTO _check (ok) SELECT CASE WHEN
  (SELECT COUNT(*) FROM goals WHERE assigned_by IS NOT NULL OR origin IS NOT NULL OR source_id IS NOT NULL OR suggested_by IS NOT NULL OR trim(COALESCE(credit_text, '')) <> '')
  = (SELECT COUNT(*) FROM item_provenance WHERE goal_id IS NOT NULL) THEN 1 END;
INSERT INTO _check (ok) SELECT CASE WHEN
  (SELECT COUNT(*) FROM cues WHERE origin IS NOT NULL OR source_id IS NOT NULL OR suggested_by IS NOT NULL OR trim(COALESCE(credit_text, '')) <> '')
  = (SELECT COUNT(*) FROM item_provenance WHERE cue_id IS NOT NULL) THEN 1 END;
DROP TABLE _check;

DROP INDEX goals_source;
DROP INDEX cues_source;
ALTER TABLE goals DROP COLUMN assigned_by;
ALTER TABLE goals DROP COLUMN suggested_by;
ALTER TABLE goals DROP COLUMN origin;
ALTER TABLE goals DROP COLUMN credit_text;
ALTER TABLE goals DROP COLUMN credit_url;
ALTER TABLE goals DROP COLUMN source_id;
ALTER TABLE cues DROP COLUMN suggested_by;
ALTER TABLE cues DROP COLUMN origin;
ALTER TABLE cues DROP COLUMN credit_text;
ALTER TABLE cues DROP COLUMN credit_url;
ALTER TABLE cues DROP COLUMN source_id;
