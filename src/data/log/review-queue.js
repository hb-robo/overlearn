// The reviews a player still owes.
import { MATCH_FROM } from "./match-sql.js";
import { FILTERS, getMatches } from "./matches.js";
import { cueCandidates, surfaceFrom } from "./review.js";

// Unreviewed games logged in the app, newest first, with what each review
// still needs. Imported games stay out (they're reviewed in the games list).
export async function reviewQueue(db, ref, userId, gameId, limit = 12) {
  // COUNT(*) OVER () is computed before LIMIT, so each row carries the full total.
  const { results } = await db
    .prepare(`SELECT m.id, COUNT(*) OVER () AS total FROM ${MATCH_FROM} WHERE m.user_id = ? AND m.game_id = ? AND ${FILTERS.to_review} ORDER BY m.played_at DESC LIMIT ?`)
    .bind(userId, gameId, limit)
    .all();
  if (!results.length) return { items: [], total: 0 };
  // Three round trips whatever the queue length: the games (one lookup + one
  // batch), then the user's cues once, filtered per game in JS.
  const [matches, cues] = await Promise.all([getMatches(db, userId, results.map((r) => r.id)), cueCandidates(db, userId, gameId)]);
  const items = matches.map((m) => {
    const surfaced = surfaceFrom(ref, cues, m);
    const graded = new Set(m.grades.map((g) => g.cue_id));
    return {
      m,
      goalsDone: m.heroes.every((h) => !h.goal_id || h.total > 0),
      cuesDone: surfaced.every((c) => graded.has(c.id)) && m.gaps.every((g) => g.closed),
      lessonDone: m.lessons.length > 0,
    };
  });
  return { items, total: results[0].total };
}

// The oldest game still owing a review: where the review banner sends you.
export async function oldestToReviewId(db, userId, gameId) {
  const row = await db.prepare(`SELECT m.id FROM ${MATCH_FROM} WHERE m.user_id = ? AND m.game_id = ? AND ${FILTERS.to_review} ORDER BY m.played_at ASC LIMIT 1`).bind(userId, gameId).first();
  return row?.id ?? null;
}
