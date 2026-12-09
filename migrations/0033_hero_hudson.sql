-- Hudson, a Damage hero. Ids come from scripts/lib/ref.mjs (heroId("Hudson"),
-- roleGroupId("Damage")). The portrait needs no row: /media reads it from
-- OverFast by slug. Not in any curated group yet.
INSERT INTO heroes (id, game_id, slug, name) VALUES
  ('0000000000CW2V2ANCA8AZ2VKV', '00000000004MTB4NJ1M6YDJ9M9', 'hudson', 'Hudson');
INSERT INTO hero_group_members (group_id, hero_id) VALUES
  ('0000000000WPPA2Z85XQGJAT60', '0000000000CW2V2ANCA8AZ2VKV');
