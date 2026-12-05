import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";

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

export async function goalsForPicking(db, userId, gameId) {
  const { results } = await db
    .prepare("SELECT * FROM goals WHERE user_id = ? AND game_id = ? AND archived_at IS NULL ORDER BY queue_pos, created_at")
    .bind(userId, gameId)
    .all();
  return results;
}
