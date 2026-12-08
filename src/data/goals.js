import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";
import { onePerScope } from "./matches.js";

// Goals with their all-time counts. Aggregates only; per-game rows are on
// the goal page.
export async function listGoals(db, userId, gameId, { archived = false } = {}) {
  const { results } = await db
    .prepare(
      `SELECT g.*, COUNT(r.id) AS games, COALESCE(SUM(r.correct), 0) AS correct, COALESCE(SUM(r.total), 0) AS total
       FROM goals g LEFT JOIN goal_results r ON r.goal_id = g.id
       WHERE g.user_id = ? AND g.game_id = ? AND (g.archived_at IS NULL) = ?
       GROUP BY g.id
       ORDER BY CASE g.status WHEN 'active' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END, g.queue_pos, g.created_at`,
    )
    .bind(userId, gameId, archived ? 0 : 1)
    .all();
  return results;
}

export async function getGoal(db, userId, id) {
  return db.prepare("SELECT * FROM goals WHERE id = ? AND user_id = ?").bind(id, userId).first();
}

export async function goalResults(db, goalId, limit = 100) {
  const { results } = await db
    .prepare(
      `SELECT r.correct, r.total, r.note, m.id AS match_id, m.played_at, m.map_id, mh.hero_id
       FROM goal_results r JOIN match_heroes mh ON mh.id = r.match_hero_id JOIN matches m ON m.id = mh.match_id
       WHERE r.goal_id = ? ORDER BY m.played_at DESC LIMIT ?`,
    )
    .bind(goalId, limit)
    .all();
  return results;
}

export async function activeGoals(db, userId, gameId) {
  const { results } = await db
    .prepare("SELECT id, title, status FROM goals WHERE user_id = ? AND game_id = ? AND archived_at IS NULL ORDER BY status, title")
    .bind(userId, gameId)
    .all();
  return results;
}

export async function saveGoal(db, { userId, gameId, id, goal }) {
  const now = nowIso();
  const archived = goal.archived ? now : null;
  if (id) {
    await db
      .prepare(
        `UPDATE goals SET scope_kind = ?, scope_ref = ?, title = ?, success_text = ?, failure_text = ?, target_pct = ?,
           status = ?, archived_at = CASE WHEN ? IS NULL THEN NULL ELSE COALESCE(archived_at, ?) END, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .bind(goal.scope_kind, goal.scope_ref, goal.title, goal.success_text, goal.failure_text, goal.target_pct, goal.status, archived, archived, now, id, userId)
      .run();
    return id;
  }
  const newId = ulid();
  await db
    .prepare(
      `INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, success_text, failure_text, target_pct, status, archived_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(newId, userId, gameId, goal.scope_kind, goal.scope_ref, goal.title, goal.success_text, goal.failure_text, goal.target_pct, goal.status, archived)
    .run();
  return newId;
}

// Goals with their counts over the last PREQUEUE_GAMES counted games
// (?1 user, ?2 game, ?3 games), for picking the one furthest along.
const COUNTED_GOALS = `SELECT g.*, COUNT(r.id) AS games, COALESCE(SUM(r.correct), 0) AS correct, COALESCE(SUM(r.total), 0) AS total
         FROM goals g LEFT JOIN (
           SELECT r.id, r.goal_id, r.correct, r.total,
             ROW_NUMBER() OVER (PARTITION BY r.goal_id ORDER BY m.played_at DESC) AS n
           FROM goal_results r JOIN match_heroes mh ON mh.id = r.match_hero_id JOIN matches m ON m.id = mh.match_id
           WHERE r.total > 0
         ) r ON r.goal_id = g.id AND r.n <= ?3
         WHERE g.user_id = ?1 AND g.game_id = ?2 AND g.archived_at IS NULL`;

export async function goalsForPicking(db, userId, gameId) {
  const { results } = await db
    .prepare(`${COUNTED_GOALS} GROUP BY g.id ORDER BY g.queue_pos, g.created_at`)
    .bind(userId, gameId, PREQUEUE_GAMES)
    .all();
  return results;
}

// What the pre-queue panel on /log needs: active goals with their counts
// over the last few counted games, and the heroes played most recently
// in the last RECENT_DAYS days for the "Playing" picker, most recent first,
// at most PLAYING_HEROES of them (Hayden: more than that is too busy).
export const PREQUEUE_GAMES = 5;
export const RECENT_DAYS = 30;
export const PLAYING_HEROES = 5;
export async function preQueue(db, userId, gameId) {
  const [goals, heroes] = await db.batch([
    db
      .prepare(
        `${COUNTED_GOALS} AND g.status = 'active'
         GROUP BY g.id
         ORDER BY CASE g.scope_kind WHEN 'all' THEN 0 WHEN 'group' THEN 1 ELSE 2 END, g.queue_pos, g.created_at`,
      )
      .bind(userId, gameId, PREQUEUE_GAMES),
    db
      .prepare(
        `SELECT mh.hero_id, MAX(m.played_at) AS last
         FROM match_heroes mh JOIN matches m ON m.id = mh.match_id
         WHERE m.user_id = ? AND m.game_id = ? AND m.played_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?)
         GROUP BY mh.hero_id ORDER BY last DESC LIMIT ?`,
      )
      .bind(userId, gameId, `-${RECENT_DAYS} days`, PLAYING_HEROES),
  ]);
  return { goals: onePerScope(goals.results, { more: true }), recentHeroes: heroes.results.map((h) => h.hero_id) };
}
