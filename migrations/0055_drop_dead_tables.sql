-- Remove tables and columns nothing reads or writes (schema evaluation
-- 2026-12-22). Billing scaffold (pricing removed 2026-12-11), unused API
-- tokens, OAuth identities (Battle.net login tabled), the aim importer
-- (rebuild when the feature returns), and two columns with no reader.
DROP TABLE webhook_events;
DROP TABLE entitlements;
DROP TABLE upload_tokens;
DROP TABLE linked_accounts;
DROP TABLE aim_runs;
ALTER TABLE cues DROP COLUMN source_cue_id;
ALTER TABLE matches DROP COLUMN ext;
