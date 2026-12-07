-- What a coach shows students: on their profile's Coaching tab, the line
-- under the profile banner, and the invite page. Edited in Settings.
-- rank_low / rank_high: competitive rank names (the game module's
-- ranks.tiers) the coach takes students from and to.
-- languages: free text, e.g. "English, Spanish".
-- links: up to 3 https URLs, one per line.
-- how_json: up to 3 {"title", "detail"} items under "How I coach".
ALTER TABLE coach_profiles ADD COLUMN rank_low TEXT;
ALTER TABLE coach_profiles ADD COLUMN rank_high TEXT;
ALTER TABLE coach_profiles ADD COLUMN languages TEXT;
ALTER TABLE coach_profiles ADD COLUMN links TEXT;
ALTER TABLE coach_profiles ADD COLUMN how_json TEXT;

-- What the coach is known for, in the order they picked it (max 6,
-- checked in the app): role groups, curated hero groups or single heroes.
-- scope_ref is a heroes.id or a hero_groups.id, like goals.scope_ref.
-- Deleting the coach profile removes them.
CREATE TABLE coach_profile_picks (
  user_id TEXT NOT NULL REFERENCES coach_profiles (user_id) ON DELETE CASCADE,
  scope_ref TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (user_id, scope_ref)
);
