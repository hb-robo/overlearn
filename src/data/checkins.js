import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";

// Self-reports only. Nothing here joins goal results or grades: stats never
// sit beside a check-in. tilt_flag (set when a game's after-check-in drops two
// or more steps from coming in) marks a tilt game; that is the one case where
// "in control" applies.
export async function listCheckins(db, userId, gameId, limit = 100) {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.match_id, c.phase, c.valence, c.arousal, c.in_control, c.tilt_flag, c.created_at, m.played_at, m.map_id
       FROM checkins c LEFT JOIN matches m ON m.id = c.match_id
       WHERE c.user_id = ? AND c.game_id = ? ORDER BY c.created_at DESC LIMIT ?`,
    )
    .bind(userId, gameId, limit)
    .all();
  return results;
}

export async function getCheckin(db, userId, id) {
  return db
    .prepare("SELECT id, match_id, phase, valence, arousal, in_control, created_at FROM checkins WHERE id = ? AND user_id = ?")
    .bind(id, userId)
    .first();
}

export async function saveCheckin(db, { userId, gameId, id, c }) {
  const now = nowIso();
  if (id) {
    await db
      .prepare(
        `UPDATE checkins SET match_id = ?, phase = ?, valence = ?, arousal = ?, in_control = ?, created_at = ?, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .bind(c.match_id, c.phase, c.valence, c.arousal, c.in_control, c.created_at, now, id, userId)
      .run();
    return id;
  }
  const newId = ulid();
  await db
    .prepare(
      `INSERT INTO checkins (id, user_id, match_id, game_id, phase, valence, arousal, in_control, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(newId, userId, c.match_id, gameId, c.phase, c.valence, c.arousal, c.in_control, c.created_at)
    .run();
  return newId;
}

export async function deleteCheckin(db, userId, id) {
  await db.prepare("DELETE FROM checkins WHERE id = ? AND user_id = ?").bind(id, userId).run();
}
