-- coming_in_skipped: 1 when the player ticked "Leave blank for this game"
-- on the quick log, so a later carry-over never fills that game's Coming in.
-- Games saved before this column existed read 0: that choice wasn't kept.
ALTER TABLE matches ADD COLUMN coming_in_skipped INTEGER NOT NULL DEFAULT 0 CHECK (coming_in_skipped IN (0, 1));

-- One-time backfill: games logged in the app with no Coming in check-in get
-- the carry-over the log form would offer at their Played time, i.e. the
-- latest check-in from 30 minutes before to 1 minute after it, from another
-- game. Only for players with check-ins on.
INSERT INTO checkins (id, user_id, match_id, game_id, phase, valence, arousal, created_at)
SELECT upper(hex(randomblob(13))), m.user_id, m.id, m.game_id, 'coming_in', c.valence, c.arousal, m.played_at
FROM matches m
JOIN users u ON u.id = m.user_id AND u.track_checkins = 1
JOIN checkins c ON c.id = (
  SELECT c2.id FROM checkins c2
  WHERE c2.user_id = m.user_id AND c2.game_id = m.game_id
    AND (c2.match_id IS NULL OR c2.match_id <> m.id)
    AND c2.created_at >= strftime('%Y-%m-%dT%H:%M:%SZ', m.played_at, '-30 minutes')
    AND c2.created_at <= strftime('%Y-%m-%dT%H:%M:%SZ', m.played_at, '+1 minutes')
  ORDER BY c2.created_at DESC, CASE c2.phase WHEN 'now' THEN 0 ELSE 1 END
  LIMIT 1
)
WHERE m.source = 'app'
  AND NOT EXISTS (SELECT 1 FROM checkins x WHERE x.match_id = m.id AND x.phase = 'coming_in');
