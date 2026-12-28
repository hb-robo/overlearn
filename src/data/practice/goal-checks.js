// Done goals and their spot checks (migration 0030).
import { getGoal, slot } from "./goals.js";
import { nowIso } from "../../lib/time.js";
import { FIRST_CHECK_DAYS, replayGoalChecks } from "./schedule.js";
import { refMatches } from "../ref.js";
import { goalScopeSql, withGoalScope, withGoalScopes } from "./scope.js";
import { MAP_ID } from "../log/match-sql.js";

// Mark a goal done: it leaves the pre-queue panel and the order (the goals
// behind it simply move up), and its spot-check schedule starts (first check
// FIRST_CHECK_DAYS out). Returns null; kept so callers read the same.
export async function markDone(db, userId, id, now = nowIso()) {
  const g = await getGoal(db, userId, id);
  if (!g) return null;
  const due = new Date(Date.parse(now) + FIRST_CHECK_DAYS * 864e5).toISOString().replace(/\.\d{3}Z$/, "Z");
  await db
    .prepare("UPDATE goals SET status = 'done', pinned_at = NULL, position = NULL, done_at = ?, check_interval_days = ?, check_ease = 2.5, check_due_at = ?, updated_at = ? WHERE id = ? AND user_id = ?")
    .bind(now, FIRST_CHECK_DAYS, due, now, id, userId)
    .run();
  return null;
}

// Replay each done goal's spot checks. A game counts once however many heroes
// were asked (their counts are pooled, as for a shared focus goal), so two heroes
// never move the schedule twice or lapse it on one after a pass on the other.
// A check below target sends the goal
// back into the order, at the front of the goals as wide as it is.
export async function rescheduleGoals(db, goalIds) {
  const now = nowIso();
  for (const id of new Set(goalIds)) {
    const g = await db.prepare("SELECT * FROM goals WHERE id = ?").bind(id).first();
    if (!g || g.status !== "done" || !g.done_at) continue;
    const { results } = await db
      .prepare("SELECT SUM(k.correct) AS correct, SUM(k.total) AS total, m.played_at FROM goal_counts k JOIN matches m ON m.id = k.match_id WHERE k.kind = 'check' AND k.goal_id = ? GROUP BY k.match_id")
      .bind(id)
      .all();
    const s = replayGoalChecks(g.done_at, results, g.target_pct);
    if (!s.lapsed_at) {
      await db
        .prepare("UPDATE goals SET check_interval_days = ?, check_ease = ?, check_due_at = ?, updated_at = ? WHERE id = ? AND user_id = ?")
        .bind(s.interval_days, s.ease, s.due_at, now, id, g.user_id)
        .run();
      continue;
    }
    const { pos, shift } = await slot(db, g.user_id, g.game_id, { where: "classFront", kind: (await getGoal(db, g.user_id, id)).scope_kind, exclude: id });
    await db.batch([
      ...shift,
      db.prepare("UPDATE goals SET status = 'live', position = ?, done_at = NULL, check_interval_days = NULL, check_ease = NULL, check_due_at = NULL, updated_at = ? WHERE id = ? AND user_id = ?").bind(pos, now, id, g.user_id),
    ]);
  }
}

// Does a goal's scope fit a match? Any hero always; a hero if played; a
// group if a hero played is a full member (partial members never count, as
// with pickGoal).
function goalFits(ref, g, m) {
  if (g.scope_kind === "all" || !g.scope_ref) return true;
  return refMatches(ref, g.scope_ref, m.heroes.map((h) => h.hero_id), m.played_at, { full: true });
}

// The spot checks a review asks for: any this game already has, plus, when
// it has none, the most overdue done goal that fits the game (was done before
// it was played, and was due by then), asked once for each hero played that
// fits it. Each is its own count, so a hero the goal didn't come up for can be
// skipped. Goals carried in this game are never spot-checked in it. A row's
// id is goal + hero: that is its form field and what the review saves under.
const checkKey = (goalId, heroId) => `${goalId}_${heroId ?? ""}`;
export async function checksFor(db, ref, m) {
  const [done, saved] = await db.batch([
    db
      .prepare(`SELECT g.*, ${goalScopeSql("g")} FROM goals g WHERE g.user_id = ? AND g.game_id = ? AND g.status = 'done' AND g.archived_at IS NULL AND g.done_at IS NOT NULL ORDER BY g.check_due_at`)
      .bind(m.user_id, m.game_id),
    db
      .prepare(`SELECT k.entity_id AS hero_id, k.correct, k.total, k.goal_id, g.title, ${goalScopeSql("g")}, g.target_pct, g.success_text, g.failure_text, g.done_at FROM goal_counts k JOIN goals g ON g.id = k.goal_id WHERE k.kind = 'check' AND k.match_id = ? ORDER BY k.created_at`)
      .bind(m.id),
  ]);
  const carried = new Set(m.heroes.map((h) => h.goal_id).filter(Boolean));
  const out = saved.results.map((k) => ({ ...withGoalScope(k), id: checkKey(k.goal_id, k.hero_id), saved: true }));
  if (!out.length) {
    const heroesFor = (g) => [...new Set(m.heroes.map((h) => h.hero_id))].filter((heroId) => goalFits(ref, g, { ...m, heroes: [{ hero_id: heroId }] }));
    for (const g of withGoalScopes(done.results)) {
      if (carried.has(g.id) || !(g.done_at < m.played_at && g.check_due_at <= m.played_at)) continue;
      const fits = heroesFor(g);
      if (!fits.length) continue;
      out.push(...fits.map((heroId) => ({ ...g, goal_id: g.id, hero_id: heroId, id: checkKey(g.id, heroId), saved: false })));
      break;
    }
  }
  return out;
}

// A goal's spot checks, newest first, for its page.
export async function goalCheckHistory(db, goalId) {
  const { results } = await db
    .prepare(
      `SELECT k.correct, k.total, k.entity_id AS hero_id, m.id AS match_id, m.played_at, ${MAP_ID} AS map_id FROM goal_counts k JOIN matches m ON m.id = k.match_id
       WHERE k.kind = 'check' AND k.goal_id = ? ORDER BY m.played_at DESC`,
    )
    .bind(goalId)
    .all();
  return results;
}
