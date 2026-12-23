-- The contract step of 0063. Provenance lives in item_provenance (delivery
-- and source) and goals.author_id / cues.author_id (who wrote it). The old
-- columns have been frozen and unread since 0063 and are dropped now:
--   goals: assigned_by, suggested_by, origin, credit_text, credit_url, source_id
--   cues:  suggested_by, origin, credit_text, credit_url, source_id
-- DROP COLUMN only touches goals and cues themselves, so no child rows move.
-- The partial indexes on source_id go first.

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
