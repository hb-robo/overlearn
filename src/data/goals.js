import { refsOverlap } from "./ref.js";
import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";
import { goalTier, isLive, KIND_RANK } from "./goal-rank.js";
import { goalScopeKey, goalScopeSql, goalScopeStmts, scopeIds, withGoalScope, withGoalScopes } from "./scope.js";
import { filterSql } from "./summary.js";
import { provJoin, provSelect, provenanceStmts, setCredit } from "./provenance.js";
import { MAP_ID } from "./match-sql.js";

// goal_counts (kind 'focus') has one row per hero played, so a game with two heroes that
// share a goal has two rows for it. A game counts once: pool them per
// (goal, match). Use as a table: FROM ${GOAL_GAMES} r ... (r.id = a result id).
export const GOAL_GAMES = `(SELECT MIN(gr.id) AS id, gr.goal_id, SUM(gr.correct) AS correct, SUM(gr.total) AS total, MIN(gr.note) AS note,
    mh.match_id, MIN(mh.entity_id) AS hero_id, MIN(mh.id) AS pick_id
  FROM goal_counts gr JOIN match_picks mh ON mh.id = gr.pick_id AND mh.slot = 'me' WHERE gr.kind = 'focus' GROUP BY gr.goal_id, mh.match_id)`;

// Goals with their all-time counts. Aggregates only; per-game rows are on
// the goal page.
export async function listGoals(db, userId, gameId, { archived = false } = {}) {
  const { results } = await db
    .prepare(
      `SELECT g.*, ${goalScopeSql("g")}, ${provSelect}, COUNT(r.id) AS games, COALESCE(SUM(r.correct), 0) AS correct, COALESCE(SUM(r.total), 0) AS total
       FROM goals g ${provJoin("goal", "g")} LEFT JOIN ${GOAL_GAMES} r ON r.goal_id = g.id
       WHERE g.user_id = ? AND g.game_id = ? AND (g.archived_at IS NULL) = ? AND g.status <> 'library'
       GROUP BY g.id
       ORDER BY CASE g.status WHEN 'done' THEN 1 ELSE 0 END, g.position IS NULL, g.position, g.created_at`,
    )
    .bind(userId, gameId, archived ? 0 : 1)
    .all();
  return withGoalScopes(results);
}

// Goals kept in the library: they exist but are in no queue, never count in a
// game and are never a focus. Add to plan joins the queue; Move to library
// takes one out of it.
export async function listLibraryGoals(db, userId, gameId) {
  const { results } = await db
    .prepare(
      `SELECT g.*, ${goalScopeSql("g")}, ${provSelect}
       FROM goals g ${provJoin("goal", "g")} WHERE g.user_id = ? AND g.game_id = ? AND g.status = 'library' AND g.archived_at IS NULL ORDER BY g.created_at DESC, g.id`,
    )
    .bind(userId, gameId)
    .all();
  return withGoalScopes(results);
}

// A library goal joins the plan like a new goal, in the place its scope calls
// for by default (widest first). Returns the status it got, or null if there
// was nothing to add.
export async function addToPlan(db, userId, gameId, id, now = nowIso()) {
  const g = await getOwn(db, userId, gameId, id);
  if (!g || g.status !== "library" || g.archived_at) return null;
  const { shift, pos } = await slot(db, userId, gameId, { where: "default", kind: g.scope_kind });
  await db.batch([...shift, db.prepare("UPDATE goals SET status = 'live', position = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(pos, now, id, userId)]);
  return "live";
}

// Take a goal out of the plan without losing it. A coach's goal can't be taken
// out by the player, and a done goal has its own spot checks.
export async function moveToLibrary(db, userId, gameId, id, now = nowIso()) {
  const g = await getOwn(db, userId, gameId, id);
  if (!g || g.archived_at || g.origin === "coach" || !isLive(g)) return false;
  await db.prepare("UPDATE goals SET status = 'library', position = NULL, pinned_at = NULL, updated_at = ? WHERE id = ? AND user_id = ?").bind(now, id, userId).run();
  return true;
}

// Every counted game of the player's goals (current or archived), oldest
// first, for the Goals tab's trend charts. Same shape as loadProgress results.
export async function goalCounts(db, userId, gameId, { archived = false, filter = null } = {}) {
  const w = filter ? filterSql(filter) : { sql: "", args: [] };
  const { results } = await db
    .prepare(
      `SELECT r.goal_id, r.correct, r.total, m.id AS match_id, m.played_at, mh.entity_id AS hero_id FROM ${GOAL_GAMES} r
       JOIN goals g ON g.id = r.goal_id JOIN match_picks mh ON mh.id = r.pick_id JOIN matches m ON m.id = mh.match_id JOIN ow_matches o ON o.match_id = m.id
       WHERE g.user_id = ? AND g.game_id = ? AND (g.archived_at IS NULL) = ? AND r.total > 0${w.sql}
       ORDER BY m.played_at`,
    )
    .bind(userId, gameId, archived ? 0 : 1, ...w.args)
    .all();
  return results;
}

// Does the goal's scope share a hero with a hero or group filter? An
// "any hero" goal overlaps everything.
export function goalOverlaps(ref, goal, scope) {
  if (!scope || goal.scope_kind === "all" || !goal.scope_ref) return true;
  return refsOverlap(ref, scope, goal.scope_ref);
}

export async function getGoal(db, userId, id) {
  return withGoalScope(await db.prepare(`SELECT g.*, ${goalScopeSql("g")}, ${provSelect} FROM goals g ${provJoin("goal", "g")} WHERE g.id = ? AND g.user_id = ?`).bind(id, userId).first());
}

export async function goalResults(db, goalId, limit = 100) {
  const { results } = await db
    .prepare(
      `SELECT r.correct, r.total, r.note, m.id AS match_id, m.played_at, ${MAP_ID} AS map_id, mh.entity_id AS hero_id
       FROM ${GOAL_GAMES} r JOIN match_picks mh ON mh.id = r.pick_id JOIN matches m ON m.id = mh.match_id
       WHERE r.goal_id = ? ORDER BY m.played_at DESC LIMIT ?`,
    )
    .bind(goalId, limit)
    .all();
  return results;
}

// ---- The plan's order (Hayden, 2026-12-22) ----
// A player's live goals (status live, not archived) have one
// ordering, goals.position. Which goal a hero plays under is worked out from
// it when needed (rankGoals in goal-rank.js): coach goals, then pinned goals,
// then the rest, and inside each by position. A new goal goes to the place its
// scope calls for by default: after the coach's and pinned goals and after
// every goal as wide or wider (Any hero, then groups, then heroes).
// Position is only ever compared inside one tier, so a goal can be placed with
// no regard for the tiers above it.

const WITH_ORIGIN = `SELECT g.*, ${goalScopeSql("g")}, p.kind AS origin FROM goals g LEFT JOIN item_provenance p ON p.goal_id = g.id`;

async function getOwn(db, userId, gameId, id) {
  return withGoalScope(await db.prepare(`${WITH_ORIGIN} WHERE g.id = ? AND g.user_id = ? AND g.game_id = ?`).bind(id, userId, gameId).first());
}

// The position a goal takes, and the statements that make room for it.
//   where: "default" (by scope kind, see above), "front" (before everything),
//   "top" (first of the player's own, behind coach and pinned goals), "back",
//   "coach" (behind the other coach goals), or "classFront" (first among the
//   goals as wide as `kind`, behind the wider ones).
export async function slot(db, userId, gameId, { where, kind = "all", exclude = null }) {
  const { results } = await db
    .prepare(`${WITH_ORIGIN} WHERE g.user_id = ? AND g.game_id = ? AND g.status = 'live' AND g.archived_at IS NULL AND g.position IS NOT NULL AND g.id IS NOT ? ORDER BY g.position`)
    .bind(userId, gameId, exclude)
    .all();
  const live = withGoalScopes(results);
  let pos = 1;
  if (where === "back") pos = live.length ? live[live.length - 1].position + 1 : 1;
  else if (where === "coach") {
    const last = live.filter((g) => goalTier(g) === 0).pop();
    pos = last ? last.position + 1 : 1;
  } else if (where === "top") {
    const first = live.find((g) => goalTier(g) === 2);
    pos = first ? first.position : live.length ? live[live.length - 1].position + 1 : 1;
  } else if (where === "classFront") {
    const last = live.filter((g) => goalTier(g) < 2 || (KIND_RANK[g.scope_kind] ?? 2) < (KIND_RANK[kind] ?? 2)).pop();
    pos = last ? last.position + 1 : 1;
  } else if (where === "default") {
    const last = live.filter((g) => goalTier(g) < 2 || (KIND_RANK[g.scope_kind] ?? 2) <= (KIND_RANK[kind] ?? 2)).pop();
    pos = last ? last.position + 1 : 1;
  }
  const shift = [db.prepare("UPDATE goals SET position = position + 1 WHERE user_id = ? AND game_id = ? AND status = 'live' AND archived_at IS NULL AND position >= ? AND id IS NOT ?").bind(userId, gameId, pos, exclude)];
  return { pos, shift };
}

// Does the scope the goal is being saved with (hero, group or any hero) fall
// under "any" of the groups? Only the widest kind matters for ordering.
async function scopeKind(db, ids) {
  if (!ids.length) return "all";
  const { results } = await db.prepare(`SELECT id FROM entity_groups WHERE id IN (${ids.map(() => "?").join(",")}) LIMIT 1`).bind(...ids).all();
  return results.length ? "group" : "hero";
}

// A goal the player already has with the same scope and title (any case).
export async function hasGoal(db, userId, gameId, g) {
  const { results } = await db
    .prepare(`SELECT g.id, g.title, ${goalScopeSql("g")} FROM goals g WHERE g.user_id = ? AND g.game_id = ? AND g.archived_at IS NULL AND lower(g.title) = lower(?)`)
    .bind(userId, gameId, g.title)
    .all();
  const key = goalScopeKey(g);
  return withGoalScopes(results).some((r) => goalScopeKey(r) === key);
}

// Pin a goal as the focus for every hero it fits: it ranks above the
// unpinned goals (below the coach's), newest pin first. unpin clears it and
// puts the goal back in the place its scope calls for.
// A coach's own goals are already first and can't be pinned.
export async function pinGoal(db, userId, gameId, id, { unpin = false, now = new Date().toISOString() } = {}) {
  const g = await getOwn(db, userId, gameId, id);
  if (!g || g.archived_at || !isLive(g) || g.origin === "coach") return false;
  const { pos, shift } = await slot(db, userId, gameId, { where: unpin ? "default" : "front", kind: g.scope_kind, exclude: id });
  await db.batch([...shift, db.prepare("UPDATE goals SET pinned_at = ?, position = ?, updated_at = ? WHERE id = ? AND user_id = ?").bind(unpin ? null : now, pos, now, id, userId)]);
  return true;
}

// Move a goal one place up or down in the ranked list a page shows
// (`visible`: goal ids in the order shown). It only trades places with a
// neighbour of its own kind (coach-assigned, pinned, or the rest), by
// position. A player can't move a coach's goals; a coach can.
export async function moveGoal(db, userId, gameId, id, dir, visible, { coach = false } = {}) {
  const { results } = await db
    .prepare(`${WITH_ORIGIN} WHERE g.user_id = ? AND g.game_id = ? AND g.status = 'live' AND g.archived_at IS NULL`)
    .bind(userId, gameId)
    .all();
  const by = new Map(withGoalScopes(results).map((g) => [g.id, g]));
  const me = by.get(id);
  if (!me || (goalTier(me) === 0 && !coach)) return false;
  const list = visible.map((v) => by.get(v)).filter((g) => g && goalTier(g) === goalTier(me));
  const i = list.findIndex((g) => g.id === id);
  const j = i + (dir === "up" ? -1 : 1);
  if (i < 0 || j < 0 || j >= list.length) return false;
  const top = await db.prepare("SELECT COALESCE(MAX(position), 0) AS n FROM goals WHERE user_id = ? AND game_id = ?").bind(userId, gameId).first();
  let next = top.n;
  const pos = new Map(list.map((g) => [g.id, g.position]));
  for (const g of list) if (pos.get(g.id) == null) pos.set(g.id, ++next);
  const a = list[i].id, b = list[j].id;
  const pa = pos.get(a);
  pos.set(a, pos.get(b));
  pos.set(b, pa);
  await db.batch(list.map((g) => db.prepare("UPDATE goals SET position = ? WHERE id = ? AND user_id = ?").bind(pos.get(g.id), g.id, userId)));
  return true;
}

// Edit a goal, or save a new one (see newGoal). goal.scope (a list or comma
// text; none = any hero). goal.makeActive on a new goal
// puts it first of the player's own goals.
export async function saveGoal(db, { userId, gameId, id, goal }) {
  const now = nowIso();
  const archived = goal.archived ? now : null;
  const ids = scopeIds(goal);
  if (id) {
    const before = await getGoal(db, userId, id);
    const stmts = [
      db
        .prepare(
          `UPDATE goals SET title = ?1, success_text = ?2, failure_text = ?3, target_pct = ?4,
             archived_at = CASE WHEN ?5 IS NULL THEN NULL ELSE COALESCE(archived_at, ?5) END, updated_at = ?6
           WHERE id = ?7 AND user_id = ?8`,
        )
        .bind(goal.title, goal.success_text, goal.failure_text, goal.target_pct, archived, now, id, userId),
      ...goalScopeStmts(db, id, ids),
    ];
    // Archiving takes a goal out of the order; bringing it back puts it in the
    // place its scope calls for.
    if (before && isLive({ ...before, archived_at: null })) {
      if (archived) stmts.push(db.prepare("UPDATE goals SET position = NULL, pinned_at = NULL WHERE id = ? AND user_id = ?").bind(id, userId));
      else if (before.archived_at) {
        const { pos, shift } = await slot(db, userId, gameId, { where: "default", kind: await scopeKind(db, ids), exclude: id });
        stmts.push(...shift, db.prepare("UPDATE goals SET position = ? WHERE id = ? AND user_id = ?").bind(pos, id, userId));
      }
    }
    await db.batch(stmts);
    if (goal.credit_text !== undefined) await setCredit(db, { itemKind: "goal", itemId: id, userId, gameId, credit: { text: goal.credit_text, url: goal.credit_url } });
    return id;
  }
  const prov = goal.source_id ? { kind: "source", sourceId: goal.source_id } : goal.credit_text ? { credit: { text: goal.credit_text, url: goal.credit_url } } : null;
  const { id: newId, stmts } = await newGoal(db, { userId, gameId, ...goal, prov, archived_at: archived }, { makeActive: goal.makeActive, now });
  await db.batch(stmts);
  return newId;
}

// The one way a goal joins a plan. It goes in the place its scope calls for
// (see slot); makeActive puts it first of the player's own goals; queue puts it
// at the very back (a goal adopted from a source or written as a lesson waits
// its turn, Hayden's rule); library keeps it out of the plan altogether (no
// position, never a focus, nothing counted) until addToPlan. Returns the new
// id, the status it got and the statements to run (in a batch with whatever
// else the caller is saving).
// fields: userId, gameId, scope (list or comma text; none = any hero),
// title, success_text, failure_text, target_pct, and optionally
// archived_at, authorId (who wrote it, default the owner) and prov (how it got
// here, see provenanceStmts).
export async function newGoal(db, g, { makeActive = false, queue = false, library = false } = {}) {
  const ids = scopeIds(g);
  const status = library ? "library" : "live";
  const placed = !library && !g.archived_at;
  const kind = await scopeKind(db, ids);
  const { pos, shift } = placed ? await slot(db, g.userId, g.gameId, { where: queue ? "back" : makeActive ? "top" : "default", kind }) : { pos: null, shift: [] };
  const id = ulid();
  const stmts = [
    ...shift,
    db
      .prepare(
        `INSERT INTO goals (id, user_id, game_id, title, success_text, failure_text, target_pct, status, position, archived_at, author_id, made_in_match_id)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`,
      )
      .bind(id, g.userId, g.gameId, g.title, g.success_text ?? null, g.failure_text ?? null, g.target_pct ?? 80, status, pos,
        g.archived_at ?? null, g.authorId ?? g.userId, g.madeInMatchId ?? null),
    ...goalScopeStmts(db, id, ids),
    ...provenanceStmts(db, { itemKind: "goal", itemId: id, userId: g.userId, gameId: g.gameId, prov: g.prov }),
  ];
  return { id, status, stmts };
}

// Goals with their counts over the last PREQUEUE_GAMES counted games
// (?1 user, ?2 game, ?3 games), for picking the one furthest along.
const COUNTED_GOALS = `SELECT g.*, ${goalScopeSql("g")}, ${provSelect}, COUNT(r.id) AS games, COALESCE(SUM(r.correct), 0) AS correct, COALESCE(SUM(r.total), 0) AS total
         FROM goals g ${provJoin("goal", "g")} LEFT JOIN (
           SELECT r.id, r.goal_id, r.correct, r.total,
             ROW_NUMBER() OVER (PARTITION BY r.goal_id ORDER BY m.played_at DESC) AS n
           FROM ${GOAL_GAMES} r JOIN match_picks mh ON mh.id = r.pick_id JOIN matches m ON m.id = mh.match_id
           WHERE r.total > 0
         ) r ON r.goal_id = g.id AND r.n <= ?3
         WHERE g.user_id = ?1 AND g.game_id = ?2 AND g.archived_at IS NULL AND g.status <> 'library'`;

export async function goalsForPicking(db, userId, gameId) {
  const { results } = await db
    .prepare(`${COUNTED_GOALS} GROUP BY g.id ORDER BY g.position IS NULL, g.position, g.created_at`)
    .bind(userId, gameId, PREQUEUE_GAMES)
    .all();
  return withGoalScopes(results);
}

// What the pre-queue panel on /log needs: live goals with their counts
// over the last few counted games, and the heroes played most recently
// in the last RECENT_DAYS days for the "Playing" picker, most recent first,
// at most PLAYING_HEROES of them (Hayden: more than that is too busy).
const PREQUEUE_GAMES = 5;
const RECENT_DAYS = 30;
const PLAYING_HEROES = 5;
export async function preQueue(db, userId, gameId) {
  const [goals, heroes] = await db.batch([
    db
      .prepare(
        `${COUNTED_GOALS} AND g.status = 'live'
         GROUP BY g.id
         ORDER BY g.position IS NULL, g.position, g.created_at`,
      )
      .bind(userId, gameId, PREQUEUE_GAMES),
    db
      .prepare(
        `SELECT mh.entity_id AS hero_id, MAX(m.played_at) AS last
         FROM match_picks mh JOIN matches m ON m.id = mh.match_id
         WHERE mh.slot = 'me' AND m.user_id = ? AND m.game_id = ? AND m.played_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', ?)
         GROUP BY mh.entity_id ORDER BY last DESC LIMIT ?`,
      )
      .bind(userId, gameId, `-${RECENT_DAYS} days`, PLAYING_HEROES),
  ]);
  return { goals: withGoalScopes(goals.results), recentHeroes: heroes.results.map((h) => h.hero_id) };
}
