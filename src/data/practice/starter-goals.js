// The starter goal library (migrations 0034, 0090).
import { hasGoal, createGoalStmts } from "./goals.js";
import { STARTER_USER } from "../../lib/system.js";
import { goalScopeSql, withGoalScopes } from "./scope.js";

// The starter goals: library-status goals owned by a system account that never
// signs in (migration 0090). They are ordinary goals with a scope; adding one
// copies it to the player, tagged "starter". Oldest first.
export async function listStarterGoals(db, gameId) {
  const { results } = await db
    .prepare(`SELECT g.*, ${goalScopeSql("g")} FROM goals g WHERE g.user_id = ? AND g.game_id = ? AND g.status = 'library' AND g.archived_at IS NULL ORDER BY g.created_at, g.id`)
    .bind(STARTER_USER, gameId)
    .all();
  return withGoalScopes(results);
}

// Add starter goals to a player's own list, tagged origin 'starter'. A goal
// they already have (same scope and title) is skipped. It joins the plan in the place its scope calls for.
// goals: [{ scope (list or comma text), title, success_text, failure_text }].
// Returns { added, skipped }.
export async function addStarterGoals(db, { userId, gameId, goals }) {
  let added = 0;
  let skipped = 0;
  for (const g of goals) {
    if (await hasGoal(db, userId, gameId, g)) {
      skipped++;
      continue;
    }
    const { stmts } = await createGoalStmts(db, { userId, gameId, ...g, target_pct: 80, prov: { kind: "starter" } });
    await db.batch(stmts);
    added++;
  }
  return { added, skipped };
}
