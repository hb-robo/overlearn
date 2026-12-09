// Counts for the profile tabs: one quiet stat line per tab, and a badge
// only where something needs the player (games to review or owing grades).
import { FILTERS } from "./matches.js";

export async function profileCounts(db, userId, gameId) {
  const q = (sql) => db.prepare(sql).bind(userId, gameId);
  const [games, review, goals, cues, checkins] = await db.batch([
    q("SELECT COUNT(*) AS n FROM matches m WHERE m.user_id = ? AND m.game_id = ?"),
    q(`SELECT COUNT(*) AS n FROM matches m WHERE m.user_id = ? AND m.game_id = ? AND ${FILTERS.to_review}`),
    q("SELECT status, COUNT(*) AS n FROM goals WHERE user_id = ? AND game_id = ? AND archived_at IS NULL GROUP BY status"),
    q("SELECT state, COUNT(*) AS n FROM cues WHERE user_id = ? AND game_id = ? AND archived_at IS NULL GROUP BY state"),
    q("SELECT COUNT(*) AS n FROM checkins WHERE user_id = ? AND game_id = ?"),
  ]);
  const by = (res, key) => Object.fromEntries(res.results.map((r) => [r[key], r.n]));
  return {
    games: games.results[0].n,
    toReview: review.results[0].n,
    goals: by(goals, "status"),
    cues: by(cues, "state"),
    checkins: checkins.results[0].n,
  };
}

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
      (SELECT a.handle FROM game_accounts a WHERE a.user_id = u.id AND a.game_id = ? AND a.shown = 1) AS battletag,
      EXISTS (SELECT 1 FROM coach_profiles c WHERE c.user_id = u.id) AS is_coach
    FROM users u
    WHERE u.id <> ? AND u.username IS NOT NULL AND u.setup_at IS NOT NULL AND u.profile_public = 1
      AND (u.username LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM game_accounts a WHERE a.user_id = u.id AND a.game_id = ? AND a.shown = 1 AND a.handle LIKE ? ESCAPE '\\'))
    ORDER BY u.username LIMIT ?`).bind(gameId, selfId, like, gameId, like, limit).all();
  return results;
}

export const playerById = (db, id) => db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();

// The newest players who finished setup and left Public profile on, for the
// home page's "New players" feed. Never includes the viewer.
export async function newestPlayers(db, gameId, selfId, limit = 8) {
  const { results } = await db.prepare(`SELECT u.id, u.username, u.display_name, u.created_at,
      (SELECT a.handle FROM game_accounts a WHERE a.user_id = u.id AND a.game_id = ? AND a.shown = 1) AS battletag,
      EXISTS (SELECT 1 FROM coach_profiles c WHERE c.user_id = u.id) AS is_coach
    FROM users u
    WHERE u.id <> ? AND u.username IS NOT NULL AND u.setup_at IS NOT NULL AND u.profile_public = 1
    ORDER BY u.created_at DESC, u.id DESC LIMIT ?`).bind(gameId, selfId, limit).all();
  return results;
}
