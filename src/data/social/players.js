// --- Viewing someone else's profile (/u/<username>, /players) ---
// A profile can be opened by another signed-in player when its owner has
// left Public profile on, and by a coach the player is linked to even when
// it's off. Check-ins and win/loss never come through here.
const escapeLike = (s) => s.replace(/[\\%_]/g, "\\$&");

export async function playerByUsername(db, username) {
  return db.prepare(`SELECT u.*, EXISTS (SELECT 1 FROM coach_profiles c WHERE c.user_id = u.id) AS is_coach
    FROM users u WHERE u.username = ? COLLATE NOCASE AND u.setup_at IS NOT NULL`).bind(username).first();
}

export async function mayView(db, viewerId, subject, gameId) {
  if (subject.id === viewerId || subject.profile_public) return true;
  return !!(await db.prepare("SELECT 1 AS y FROM coach_students WHERE coach_id = ? AND student_id = ? AND game_id = ? AND status = 'active'")
    .bind(viewerId, subject.id, gameId).first());
}

// Public players whose @username or shown BattleTag starts with q.
export async function searchPlayers(db, q, gameId, selfId, limit = 20) {
  const like = `${escapeLike(q)}%`;
  const { results } = await db.prepare(`SELECT u.id, u.username, u.display_name,
      (SELECT a.account_name FROM game_accounts a WHERE a.user_id = u.id AND a.game_id = ? AND a.shown = 1) AS battletag,
      EXISTS (SELECT 1 FROM coach_profiles c WHERE c.user_id = u.id) AS is_coach
    FROM users u
    WHERE u.id <> ? AND u.username IS NOT NULL AND u.setup_at IS NOT NULL AND u.profile_public = 1
      AND (u.username LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM game_accounts a WHERE a.user_id = u.id AND a.game_id = ? AND a.shown = 1 AND a.account_name LIKE ? ESCAPE '\\'))
    ORDER BY u.username LIMIT ?`).bind(gameId, selfId, like, gameId, like, limit).all();
  return results;
}

export const playerById = (db, id) => db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();

// The newest players who finished setup and left Public profile on, for the
// home page's "New players" feed. Never includes the viewer.
export async function newestPlayers(db, gameId, selfId, limit = 8) {
  const { results } = await db.prepare(`SELECT u.id, u.username, u.display_name, u.created_at,
      (SELECT a.account_name FROM game_accounts a WHERE a.user_id = u.id AND a.game_id = ? AND a.shown = 1) AS battletag,
      EXISTS (SELECT 1 FROM coach_profiles c WHERE c.user_id = u.id) AS is_coach
    FROM users u
    WHERE u.id <> ? AND u.username IS NOT NULL AND u.setup_at IS NOT NULL AND u.profile_public = 1
    ORDER BY u.created_at DESC, u.id DESC LIMIT ?`).bind(gameId, selfId, limit).all();
  return results;
}
