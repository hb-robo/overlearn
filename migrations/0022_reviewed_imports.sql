-- Imported games came in with reviewed_at null, so every one sat in the
-- review queue, even those that already meet Overlearn's rules. Mark an
-- imported game reviewed when it has a lesson and counts for every goal it
-- was played under, at the time its lesson cue was written. Games that still
-- owe a cue grade (cue_grade_gaps) stay in the queue through that rule.
-- scripts/import-owdb.mjs now sets this on import.
UPDATE matches
SET reviewed_at = (
    SELECT COALESCE(c.created_at, g.created_at, l.created_at) FROM lessons l
    LEFT JOIN cues c ON c.id = l.cue_id LEFT JOIN goals g ON g.id = l.goal_id
    WHERE l.match_id = matches.id
  ),
  updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
WHERE source = 'owdb'
  AND reviewed_at IS NULL
  AND EXISTS (SELECT 1 FROM lessons l WHERE l.match_id = matches.id)
  AND NOT EXISTS (
    SELECT 1 FROM match_heroes mh LEFT JOIN goal_results r ON r.match_hero_id = mh.id
    WHERE mh.match_id = matches.id AND mh.goal_id IS NOT NULL AND COALESCE(r.total, 0) <= 0
  );
