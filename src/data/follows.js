// Following other players. The home feed shows followed players' recent
// games, and only what their public profile already shows: no check-ins,
// win/loss or review notes. Hidden profiles drop out unless the viewer is
// the player's active coach (same rule as mayView).
export const isFollowing = async (db, followerId, followeeId) =>
  !!(await db.prepare("SELECT 1 AS y FROM follows WHERE follower_id = ? AND followee_id = ?").bind(followerId, followeeId).first());

export const follow = (db, followerId, followeeId, source = "self") =>
  followerId === followeeId ? null
    : db.prepare("INSERT OR IGNORE INTO follows (follower_id, followee_id, source) VALUES (?, ?, ?)").bind(followerId, followeeId, source).run();

export const unfollow = (db, followerId, followeeId) =>
  db.prepare("DELETE FROM follows WHERE follower_id = ? AND followee_id = ?").bind(followerId, followeeId).run();

export const followCounts = async (db, userId) => {
  const r = await db.prepare(`SELECT (SELECT COUNT(*) FROM follows WHERE followee_id = ?1) AS followers,
    (SELECT COUNT(*) FROM follows WHERE follower_id = ?1) AS following`).bind(userId).first();
  return r;
};

// The newest games across everyone the viewer follows, one entry per game.
export async function followedGames(db, viewerId, gameId, limit = 6) {
  const { results } = await db.prepare(`SELECT m.id, m.played_at, m.map_id, u.username, u.display_name,
      (SELECT a.handle FROM game_accounts a WHERE a.user_id = u.id AND a.game_id = ?2 AND a.shown = 1) AS battletag
    FROM follows f
    JOIN users u ON u.id = f.followee_id
    JOIN matches m ON m.user_id = u.id AND m.game_id = ?2
    WHERE f.follower_id = ?1 AND u.username IS NOT NULL AND u.setup_at IS NOT NULL
      AND (u.profile_public = 1 OR EXISTS (SELECT 1 FROM coach_students cs WHERE cs.coach_id = ?1 AND cs.student_id = u.id AND cs.game_id = ?2 AND cs.status = 'active'))
    ORDER BY m.played_at DESC LIMIT ?3`).bind(viewerId, gameId, limit).all();
  if (!results.length) return results;
  const marks = results.map(() => "?").join(",");
  const { results: heroes } = await db.prepare(`SELECT match_id, hero_id FROM match_heroes WHERE match_id IN (${marks}) ORDER BY ordinal`).bind(...results.map((r) => r.id)).all();
  for (const r of results) r.heroes = heroes.filter((h) => h.match_id === r.id).map((h) => h.hero_id);
  return results;
}
