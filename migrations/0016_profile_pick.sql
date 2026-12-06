-- Some BattleTags 404 on Blizzard's career page even when the profile is
-- public (seen with ROBO#11428, Dec 2026), so OverFast can't find them by
-- tag. Its name search still lists the public profiles with that name, by
-- Blizzard ID, but can't tell which one has the #number. The player picks
-- theirs from that list.
--
-- blizzard_id: the picked profile's Blizzard ID (as OverFast gives it,
-- "hex%7Chex"); when set, refreshes fetch by it instead of the tag.
-- candidates_json: the name search's public profiles while the player
-- hasn't picked: [{ blizzard_id, title, avatar, last_updated_at }].
ALTER TABLE game_accounts ADD COLUMN blizzard_id TEXT;
ALTER TABLE game_accounts ADD COLUMN candidates_json TEXT;
