-- Check-ins tied to a game sit at its Played time (sessions follow game order).
UPDATE checkins SET created_at = (SELECT played_at FROM matches WHERE matches.id = checkins.match_id)
WHERE match_id IS NOT NULL AND EXISTS (SELECT 1 FROM matches WHERE matches.id = checkins.match_id);
