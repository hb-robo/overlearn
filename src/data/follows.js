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
  const { results } = await db.prepare(`SELECT m.id, m.played_at, m.map_id, m.mode_id, m.format_id, m.competitive, m.stack_size, u.username, u.display_name,
      (SELECT a.handle FROM game_accounts a WHERE a.user_id = u.id AND a.game_id = ?2 AND a.shown = 1) AS battletag
    FROM follows f
    JOIN users u ON u.id = f.followee_id
    JOIN ow_match_log m ON m.user_id = u.id AND m.game_id = ?2
    WHERE f.follower_id = ?1 AND u.username IS NOT NULL AND u.setup_at IS NOT NULL
      AND (u.profile_public = 1 OR EXISTS (SELECT 1 FROM coach_students cs WHERE cs.coach_id = ?1 AND cs.student_id = u.id AND cs.game_id = ?2 AND cs.status = 'active'))
    ORDER BY m.played_at DESC LIMIT ?3`).bind(viewerId, gameId, limit).all();
  if (!results.length) return results;
  const marks = results.map(() => "?").join(",");
  const { results: heroes } = await db.prepare(`SELECT mh.match_id, mh.hero_id,
      (SELECT json_group_array(part_id) FROM (SELECT hp.part_id FROM match_hero_parts hp JOIN ow_part_order p ON p.id = hp.part_id
         WHERE hp.match_hero_id = mh.id ORDER BY p.ordinal)) AS parts
    FROM match_heroes mh WHERE mh.match_id IN (${marks}) ORDER BY mh.ordinal`).bind(...results.map((r) => r.id)).all();
  for (const r of results) r.heroes = heroes.filter((h) => h.match_id === r.id).map((h) => ({ hero_id: h.hero_id, parts: JSON.parse(h.parts ?? "[]") }));
  return results;
}

const VISIBLE = `u.username IS NOT NULL AND u.setup_at IS NOT NULL AND (u.profile_public = 1
  OR EXISTS (SELECT 1 FROM coach_students cs WHERE cs.coach_id = ?1 AND cs.student_id = u.id AND cs.game_id = ?2 AND cs.status = 'active'))`;
const PERSON = `u.id, u.username, u.display_name,
  (SELECT a.handle FROM game_accounts a WHERE a.user_id = u.id AND a.game_id = ?2 AND a.shown = 1) AS battletag,
  EXISTS (SELECT 1 FROM coach_profiles c WHERE c.user_id = u.id) AS is_coach,
  EXISTS (SELECT 1 FROM follows x WHERE x.follower_id = ?1 AND x.followee_id = u.id) AS i_follow`;

// Who follows `userId` ("followers") or whom they follow ("following"),
// limited to profiles the viewer may open.
export async function followList(db, viewerId, gameId, userId, dir, limit = 100) {
  const [self, other] = dir === "followers" ? ["followee_id", "follower_id"] : ["follower_id", "followee_id"];
  const { results } = await db.prepare(`SELECT ${PERSON} FROM follows f JOIN users u ON u.id = f.${other}
    WHERE f.${self} = ?3 AND ${VISIBLE} ORDER BY f.created_at DESC LIMIT ?4`).bind(viewerId, gameId, userId, limit).all();
  return results;
}

// People followed by the people you follow, most shared first. Never you,
// anyone you already follow, or a hidden profile.
export async function suggestions(db, viewerId, gameId, limit = 8) {
  const { results } = await db.prepare(`SELECT ${PERSON}, COUNT(*) AS shared FROM follows mine
    JOIN follows f ON f.follower_id = mine.followee_id JOIN users u ON u.id = f.followee_id
    WHERE mine.follower_id = ?1 AND u.id <> ?1 AND ${VISIBLE}
      AND NOT EXISTS (SELECT 1 FROM follows x WHERE x.follower_id = ?1 AND x.followee_id = u.id)
    GROUP BY u.id ORDER BY shared DESC, u.username LIMIT ?3`).bind(viewerId, gameId, limit).all();
  return results;
}
