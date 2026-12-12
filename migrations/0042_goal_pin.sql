-- Manual focus (Hayden, 2026-12-12): a player or coach can pin a goal as the
-- focus. A pinned active goal that fits the hero beats the widest-first rule
-- (like coaching, a manual pick supersedes the natural order). The most
-- recent pin wins. NULL = not pinned.
ALTER TABLE goals ADD COLUMN pinned_at TEXT;
