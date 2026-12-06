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
