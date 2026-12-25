import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";
import { MAP_ID } from "./match-sql.js";

// Self-reports only. Nothing here joins goal results or grades: stats never
// sit beside a check-in. tilt_flag (set when a game's after-check-in drops two
// or more steps from coming in) marks a tilt game; that is the one case where
// "in control" applies.
export async function listCheckins(db, userId, gameId, limit = 100) {
  const { results } = await db
    .prepare(
      `SELECT c.id, c.match_id, c.phase, c.valence, c.arousal, c.in_control, c.tilt_flag, c.created_at, m.played_at, ${MAP_ID} AS map_id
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
  // A check-in tied to a game takes that game's Played time, so sessions
  // follow the game's place in the day however late it was logged or edited.
  if (c.match_id) {
    const m = await db.prepare("SELECT played_at FROM matches WHERE id = ? AND user_id = ?").bind(c.match_id, userId).first();
    if (m) c = { ...c, created_at: m.played_at };
  }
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

export const BREAK_MIN = 30; // the recommended break after a drifting session
const SESSION_GAP_MIN = 90; // a longer gap between check-ins starts a new session

// Session-long drift toward tilt, from self-reports only. A session is the
// run of check-ins with no gap over 90 minutes; it counts only while its
// latest check-in is under 30 minutes old (the break window, so once the
// break has passed the banner goes). Drifting = two or more games with an
// after check-in and either feeling 2+ steps below the session's first
// coming-in reading, or two tilt-flagged games. Returns { until } or null.
export async function tiltDrift(db, userId, gameId, now = new Date()) {
  const since = new Date(now.getTime() - 12 * 3600_000).toISOString();
  const { results } = await db
    .prepare("SELECT phase, valence, arousal, tilt_flag, created_at FROM checkins WHERE user_id = ? AND game_id = ? AND created_at >= ? ORDER BY created_at ASC, CASE phase WHEN 'coming_in' THEN 0 ELSE 1 END")
    .bind(userId, gameId, since)
    .all();
  if (!results.length) return null;
  let start = results.length - 1;
  while (start > 0 && Date.parse(results[start].created_at) - Date.parse(results[start - 1].created_at) <= SESSION_GAP_MIN * 60_000) start--;
  const session = results.slice(start);
  const afters = session.filter((c) => c.phase === "now");
  if (afters.length < 2) return null;
  const last = session[session.length - 1];
  const until = new Date(Date.parse(last.created_at) + BREAK_MIN * 60_000);
  if (until <= now) return null;
  const first = session.find((c) => c.phase === "coming_in") ?? session[0];
  const dropped = first.valence - afters[afters.length - 1].valence >= 2;
  const tilted = afters.filter((c) => c.tilt_flag).length >= 2;
  return dropped || tilted ? { until: until.toISOString(), games: afters.length } : null;
}
