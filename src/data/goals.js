import { refsOverlap } from "./ref.js";
import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";
import { FIRST_CHECK_DAYS, replayGoalChecks } from "./schedule.js";
import { refMatches } from "./ref.js";
import { goalTier } from "./matches.js";
import { filterSql } from "./summary.js";

// goal_results has one row per hero played, so a game with two heroes that
// share a goal has two rows for it. A game counts once: pool them per
// (goal, match). Use as a table: FROM ${GOAL_GAMES} r ... (r.id = a result id).
export const GOAL_GAMES = `(SELECT MIN(gr.id) AS id, gr.goal_id, SUM(gr.correct) AS correct, SUM(gr.total) AS total, MIN(gr.note) AS note,
    mh.match_id, MIN(mh.hero_id) AS hero_id, MIN(mh.id) AS match_hero_id
  FROM goal_results gr JOIN match_heroes mh ON mh.id = gr.match_hero_id GROUP BY gr.goal_id, mh.match_id)`;

// Goals with their all-time counts. Aggregates only; per-game rows are on
// the goal page.
export async function listGoals(db, userId, gameId, { archived = false } = {}) {
  const { results } = await db
    .prepare(
      `SELECT g.*, (SELECT u.username FROM users u WHERE u.id = COALESCE(g.assigned_by, g.suggested_by)) AS coach_name, (SELECT s.title FROM sources s WHERE s.id = g.source_id) AS source_title, COUNT(r.id) AS games, COALESCE(SUM(r.correct), 0) AS correct, COALESCE(SUM(r.total), 0) AS total
       FROM goals g LEFT JOIN ${GOAL_GAMES} r ON r.goal_id = g.id
       WHERE g.user_id = ? AND g.game_id = ? AND (g.archived_at IS NULL) = ? AND g.status <> 'library'
       GROUP BY g.id
       ORDER BY CASE g.status WHEN 'active' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END, g.queue_pos, g.created_at`,
    )
    .bind(userId, gameId, archived ? 0 : 1)
    .all();
  return results;
}

// Goals kept in the library: they exist but are in no queue, never count in a
// game and are never a focus. Add to plan joins the queue; Move to library
// takes one out of it.
export async function listLibraryGoals(db, userId, gameId) {
  const { results } = await db
    .prepare(
      `SELECT g.*, (SELECT u.username FROM users u WHERE u.id = COALESCE(g.assigned_by, g.suggested_by)) AS coach_name
       FROM goals g WHERE g.user_id = ? AND g.game_id = ? AND g.status = 'library' AND g.archived_at IS NULL ORDER BY g.created_at DESC, g.id`,
    )
    .bind(userId, gameId)
    .all();
  return results;
}

// A library goal joins the plan like a new goal: it takes its scope when
// nothing else is active there, otherwise it queues at the back. Returns the
// status it got, or null if there was nothing to add.
export async function addToPlan(db, userId, gameId, id, now = nowIso()) {
  const g = await db.prepare("SELECT * FROM goals WHERE id = ? AND user_id = ? AND game_id = ?").bind(id, userId, gameId).first();
  if (!g || g.status !== "library" || g.archived_at) return null;
  await db.prepare(`UPDATE goals SET status = 'queued', queue_pos = ${backPos}, updated_at = ? WHERE id = ?`).bind(userId, gameId, now, id).run();
  await settleGoal(db, id, now);
  return (await db.prepare("SELECT status FROM goals WHERE id = ?").bind(id).first()).status;
}

// Take a goal out of the plan without losing it. A coach's goal can't be taken
// out by the player, and a done goal has its own spot checks. If it was the
// active goal in its scope, the next one in line takes over.
export async function moveToLibrary(db, userId, gameId, id, now = nowIso()) {
  const g = await db.prepare("SELECT * FROM goals WHERE id = ? AND user_id = ? AND game_id = ?").bind(id, userId, gameId).first();
  if (!g || g.archived_at || g.assigned_by || !["active", "queued"].includes(g.status)) return false;
  await db.prepare("UPDATE goals SET status = 'library', queue_pos = NULL, pinned_at = NULL, rank_pos = NULL, updated_at = ? WHERE id = ?").bind(now, id).run();
  if (g.status === "active") await promoteScope(db, userId, gameId, g.scope_kind, g.scope_ref, now);
  return true;
}

// Every counted game of the player's goals (current or archived), oldest
// first, for the Goals tab's trend charts. Same shape as loadProgress results.
export async function goalCounts(db, userId, gameId, { archived = false, filter = null } = {}) {
  const w = filter ? filterSql(filter) : { sql: "", args: [] };
  const { results } = await db
    .prepare(
      `SELECT r.goal_id, r.correct, r.total, m.id AS match_id, m.played_at, mh.hero_id FROM ${GOAL_GAMES} r
       JOIN goals g ON g.id = r.goal_id JOIN match_heroes mh ON mh.id = r.match_hero_id JOIN matches m ON m.id = mh.match_id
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
  return db.prepare("SELECT g.*, (SELECT u.username FROM users u WHERE u.id = COALESCE(g.assigned_by, g.suggested_by)) AS coach_name, (SELECT s.title FROM sources s WHERE s.id = g.source_id) AS source_title FROM goals g WHERE g.id = ? AND g.user_id = ?").bind(id, userId).first();
}

export async function goalResults(db, goalId, limit = 100) {
  const { results } = await db
    .prepare(
      `SELECT r.correct, r.total, r.note, m.id AS match_id, m.played_at, m.map_id, mh.hero_id
       FROM ${GOAL_GAMES} r JOIN match_heroes mh ON mh.id = r.match_hero_id JOIN matches m ON m.id = mh.match_id
       WHERE r.goal_id = ? ORDER BY m.played_at DESC LIMIT ?`,
    )
    .bind(goalId, limit)
    .all();
  return results;
}

// ---- The queue (Hayden, 2026-12-10) ----
// One goal is active per scope (a hero, a group or Any hero); the rest of
// that scope wait in one line per player, ordered by queue_pos, and move up
// on their own. Coach goals sit ahead of the player's own (assignGoals).

const inScope = (g) => [g.user_id, g.game_id, g.scope_kind, g.scope_ref];
const ACTIVE_IN_SCOPE = "SELECT * FROM goals WHERE user_id = ? AND game_id = ? AND status = 'active' AND archived_at IS NULL AND scope_kind = ? AND scope_ref IS ?";

// Give every queued goal a distinct queue_pos, keeping the current order
// (NULLs, from goals made before the queue existed, go last by age).
export async function normalizeQueue(db, userId, gameId) {
  const { results } = await db
    .prepare("SELECT id, queue_pos FROM goals WHERE user_id = ? AND game_id = ? AND status = 'queued' AND archived_at IS NULL ORDER BY queue_pos IS NULL, queue_pos, created_at, id")
    .bind(userId, gameId)
    .all();
  const stmts = results.flatMap((g, i) => (g.queue_pos === i + 1 ? [] : [db.prepare("UPDATE goals SET queue_pos = ? WHERE id = ?").bind(i + 1, g.id)]));
  if (stmts.length) await db.batch(stmts);
}

// Nothing active in a scope: the first goal in its line takes over.
// Returns the promoted goal's id or null.
export async function promoteScope(db, userId, gameId, scopeKind, scopeRef, now = nowIso()) {
  const active = await db.prepare(`${ACTIVE_IN_SCOPE} LIMIT 1`).bind(userId, gameId, scopeKind, scopeRef).first();
  if (active) return null;
  const next = await db
    .prepare(
      `SELECT id FROM goals WHERE user_id = ? AND game_id = ? AND status = 'queued' AND archived_at IS NULL AND scope_kind = ? AND scope_ref IS ?
       ORDER BY queue_pos IS NULL, queue_pos, created_at LIMIT 1`,
    )
    .bind(userId, gameId, scopeKind, scopeRef)
    .first();
  if (!next) return null;
  await db.prepare("UPDATE goals SET status = 'active', updated_at = ? WHERE id = ?").bind(now, next.id).run();
  return next.id;
}

const frontPos = "(SELECT COALESCE(MIN(queue_pos), 1) - 1 FROM goals WHERE user_id = ? AND game_id = ?)";
const backPos = "(SELECT COALESCE(MAX(queue_pos), 0) + 1 FROM goals WHERE user_id = ? AND game_id = ?)";

// Put an active/queued goal in the state its scope calls for: queued behind
// the active one if its scope is taken, active if the scope is free.
async function settleGoal(db, id, now) {
  const g = await db.prepare("SELECT * FROM goals WHERE id = ?").bind(id).first();
  if (!g || g.archived_at || g.status === "done") return;
  const other = await db.prepare(`${ACTIVE_IN_SCOPE} AND id != ? LIMIT 1`).bind(...inScope(g), id).first();
  if (g.status === "active" && other) {
    await db.prepare(`UPDATE goals SET status = 'queued', queue_pos = ${backPos}, updated_at = ? WHERE id = ?`).bind(g.user_id, g.game_id, now, id).run();
  } else if (g.status === "queued" && !other) {
    await db.prepare("UPDATE goals SET status = 'active', updated_at = ? WHERE id = ?").bind(now, id).run();
  }
}

// Swap the active goal of a scope for this queued one; the one it replaces
// goes to the front of the line. A player can't replace a coach's goal.
// Returns false when it isn't allowed.
export async function activateGoal(db, userId, gameId, id, { coach = false, now = nowIso() } = {}) {
  const g = await db.prepare("SELECT * FROM goals WHERE id = ? AND user_id = ? AND game_id = ?").bind(id, userId, gameId).first();
  if (!g || g.status !== "queued" || g.archived_at) return false;
  const cur = await db.prepare(`${ACTIVE_IN_SCOPE} LIMIT 1`).bind(...inScope(g)).first();
  if (cur && cur.assigned_by && !coach) return false;
  const stmts = [];
  if (cur) stmts.push(db.prepare(`UPDATE goals SET status = 'queued', pinned_at = NULL, queue_pos = ${frontPos}, updated_at = ? WHERE id = ?`).bind(userId, gameId, now, cur.id));
  stmts.push(db.prepare("UPDATE goals SET status = 'active', updated_at = ? WHERE id = ?").bind(now, id));
  await db.batch(stmts);
  return true;
}

// Pin a goal as the focus for every hero it fits: it ranks above the
// unpinned goals (below the coach's), newest pin first. unpin clears it.
// A coach's own goals are already first and can't be pinned.
export async function pinGoal(db, userId, gameId, id, { unpin = false, now = new Date().toISOString() } = {}) {
  const g = await db.prepare("SELECT * FROM goals WHERE id = ? AND user_id = ? AND game_id = ?").bind(id, userId, gameId).first();
  if (!g || g.archived_at || g.status === "done" || g.assigned_by) return false;
  if (unpin) await db.prepare("UPDATE goals SET pinned_at = NULL, updated_at = ? WHERE id = ?").bind(now, id).run();
  else await db.prepare("UPDATE goals SET pinned_at = ?, rank_pos = NULL, updated_at = ? WHERE id = ?").bind(now, now, id).run();
  return true;
}

// Move a goal one place up or down in the ranked list a page shows
// (`visible`: goal ids in the order shown). It only trades places with a
// neighbour of its own kind (coach-assigned, pinned, or the rest), by
// rank_pos; goals never moved are numbered after the ones that were, in the
// order shown. A player can't move a coach's goals; a coach can.
export async function moveGoal(db, userId, gameId, id, dir, visible, { coach = false } = {}) {
  const { results } = await db
    .prepare("SELECT * FROM goals WHERE user_id = ? AND game_id = ? AND status IN ('active', 'queued') AND archived_at IS NULL")
    .bind(userId, gameId)
    .all();
  const by = new Map(results.map((g) => [g.id, g]));
  const me = by.get(id);
  if (!me || (goalTier(me) === 0 && !coach)) return false;
  const list = visible.map((v) => by.get(v)).filter((g) => g && goalTier(g) === goalTier(me));
  const i = list.findIndex((g) => g.id === id);
  const j = i + (dir === "up" ? -1 : 1);
  if (i < 0 || j < 0 || j >= list.length) return false;
  const top = await db.prepare("SELECT COALESCE(MAX(rank_pos), 0) AS n FROM goals WHERE user_id = ? AND game_id = ?").bind(userId, gameId).first();
  let next = top.n;
  const pos = new Map(list.map((g) => [g.id, g.rank_pos]));
  for (const g of list) if (pos.get(g.id) == null) pos.set(g.id, ++next);
  const a = list[i].id, b = list[j].id;
  const pa = pos.get(a);
  pos.set(a, pos.get(b));
  pos.set(b, pa);
  await db.batch(list.map((g) => db.prepare("UPDATE goals SET rank_pos = ? WHERE id = ?").bind(pos.get(g.id), g.id)));
  return true;
}

// goal.makeActive: on a new goal whose scope is taken, take it (the active
// goal goes to the front of the line) instead of joining the back.
export async function saveGoal(db, { userId, gameId, id, goal }) {
  const now = nowIso();
  const archived = goal.archived ? now : null;
  if (id) {
    const before = await getGoal(db, userId, id);
    await db
      .prepare(
        `UPDATE goals SET scope_kind = ?, scope_ref = ?, title = ?, success_text = ?, failure_text = ?, target_pct = ?, credit_text = ?, credit_url = ?,
           archived_at = CASE WHEN ? IS NULL THEN NULL ELSE COALESCE(archived_at, ?) END, updated_at = ?
         WHERE id = ? AND user_id = ?`,
      )
      .bind(goal.scope_kind, goal.scope_ref, goal.title, goal.success_text, goal.failure_text, goal.target_pct, goal.credit_text ?? null, goal.credit_url ?? null, archived, archived, now, id, userId)
      .run();
    // Archiving or moving an active goal to another scope frees its old
    // scope; a goal brought back or moved into a taken scope queues.
    if (before && before.status !== "done") {
      await settleGoal(db, id, now);
      if (before.status === "active" && (archived || before.scope_kind !== goal.scope_kind || before.scope_ref !== goal.scope_ref)) {
        await promoteScope(db, userId, gameId, before.scope_kind, before.scope_ref, now);
      }
    }
    return id;
  }
  const { id: newId, stmts } = await newGoal(db, { userId, gameId, ...goal, archived_at: archived }, { makeActive: goal.makeActive, now });
  await db.batch(stmts);
  return newId;
}

// The one way a goal joins a plan. It takes its scope when nothing else is
// active there, otherwise it joins the back of the queue; makeActive takes the
// scope anyway and sends the active goal to the front of the line; queue always
// joins the line (a goal adopted from a source or written as a lesson waits its
// turn, Hayden's rule); library keeps it out of the plan altogether (no queue,
// never a focus, nothing counted) until addToPlan. Returns the
// new id, the status it got and the statements to run (in a batch with
// whatever else the caller is saving). Active goals have no queue_pos.
// fields: userId, gameId, scope_kind, scope_ref, title, success_text,
// failure_text, target_pct, and optionally origin, assigned_by, suggested_by,
// source_id, credit_text, credit_url, archived_at.
export async function newGoal(db, g, { makeActive = false, queue = false, library = false, now = nowIso() } = {}) {
  const taken = await db.prepare(`${ACTIVE_IN_SCOPE} LIMIT 1`).bind(g.userId, g.gameId, g.scope_kind, g.scope_ref ?? null).first();
  const active = !library && (makeActive || (!taken && !queue));
  const status = library ? "library" : active ? "active" : "queued";
  const id = ulid();
  const stmts = [];
  if (taken && makeActive && !library) stmts.push(db.prepare(`UPDATE goals SET status = 'queued', pinned_at = NULL, queue_pos = ${frontPos}, updated_at = ? WHERE id = ?`).bind(g.userId, g.gameId, now, taken.id));
  stmts.push(
    db
      .prepare(
        `INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, success_text, failure_text, target_pct, status, queue_pos,
           archived_at, origin, assigned_by, suggested_by, source_id, credit_text, credit_url)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ${active || library ? "NULL" : "(SELECT COALESCE(MAX(queue_pos), 0) + 1 FROM goals WHERE user_id = ?2 AND game_id = ?3)"}, ?11, ?12, ?13, ?14, ?15, ?16, ?17)`,
      )
      .bind(id, g.userId, g.gameId, g.scope_kind, g.scope_ref ?? null, g.title, g.success_text ?? null, g.failure_text ?? null, g.target_pct ?? 80, status,
        g.archived_at ?? null, g.origin ?? null, g.assigned_by ?? null, g.suggested_by ?? null, g.source_id ?? null, g.credit_text ?? null, g.credit_url ?? null),
  );
  return { id, status, stmts };
}

// Goals with their counts over the last PREQUEUE_GAMES counted games
// (?1 user, ?2 game, ?3 games), for picking the one furthest along.
const COUNTED_GOALS = `SELECT g.*, (SELECT u.username FROM users u WHERE u.id = COALESCE(g.assigned_by, g.suggested_by)) AS coach_name, (SELECT s.title FROM sources s WHERE s.id = g.source_id) AS source_title, COUNT(r.id) AS games, COALESCE(SUM(r.correct), 0) AS correct, COALESCE(SUM(r.total), 0) AS total
         FROM goals g LEFT JOIN (
           SELECT r.id, r.goal_id, r.correct, r.total,
             ROW_NUMBER() OVER (PARTITION BY r.goal_id ORDER BY m.played_at DESC) AS n
           FROM ${GOAL_GAMES} r JOIN match_heroes mh ON mh.id = r.match_hero_id JOIN matches m ON m.id = mh.match_id
           WHERE r.total > 0
         ) r ON r.goal_id = g.id AND r.n <= ?3
         WHERE g.user_id = ?1 AND g.game_id = ?2 AND g.archived_at IS NULL AND g.status <> 'library'`;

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
        `${COUNTED_GOALS} AND g.status IN ('active', 'queued')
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
  return { goals: goals.results, recentHeroes: heroes.results.map((h) => h.hero_id) };
}

// ---- Done goals and spot checks (migration 0030) ----

// Mark a goal done: it leaves the pre-queue panel, its spot-check schedule
// starts (first check FIRST_CHECK_DAYS out), and the next queued goal for
// the same hero, group or "any hero" moves up to active.
export async function markDone(db, userId, id, now = nowIso()) {
  const g = await getGoal(db, userId, id);
  if (!g) return null;
  const due = new Date(Date.parse(now) + FIRST_CHECK_DAYS * 864e5).toISOString().replace(/\.\d{3}Z$/, "Z");
  const next = await db
    .prepare(
      `SELECT id FROM goals WHERE user_id = ? AND game_id = ? AND status = 'queued' AND archived_at IS NULL
         AND scope_kind = ? AND scope_ref IS ? AND id != ?
       ORDER BY queue_pos IS NULL, queue_pos, created_at LIMIT 1`,
    )
    .bind(userId, g.game_id, g.scope_kind, g.scope_ref, id)
    .first();
  const stillActive = await db
    .prepare("SELECT 1 FROM goals WHERE user_id = ? AND game_id = ? AND status = 'active' AND archived_at IS NULL AND scope_kind = ? AND scope_ref IS ? AND id != ?")
    .bind(userId, g.game_id, g.scope_kind, g.scope_ref, id)
    .first();
  const stmts = [
    db
      .prepare("UPDATE goals SET status = 'done', pinned_at = NULL, done_at = ?, check_interval_days = ?, check_ease = 2.5, check_due_at = ?, updated_at = ? WHERE id = ?")
      .bind(now, FIRST_CHECK_DAYS, due, now, id),
  ];
  if (next && !stillActive) stmts.push(db.prepare("UPDATE goals SET status = 'active', updated_at = ? WHERE id = ?").bind(now, next.id));
  await db.batch(stmts);
  return next && !stillActive ? next.id : null;
}

// Replay each done goal's spot checks. A check below target sends the goal
// back: active if nothing else covers its scope, otherwise first in line.
export async function rescheduleGoals(db, goalIds) {
  const now = nowIso();
  for (const id of new Set(goalIds)) {
    const g = await db.prepare("SELECT * FROM goals WHERE id = ?").bind(id).first();
    if (!g || g.status !== "done" || !g.done_at) continue;
    const { results } = await db
      .prepare("SELECT k.correct, k.total, m.played_at FROM goal_checks k JOIN matches m ON m.id = k.match_id WHERE k.goal_id = ?")
      .bind(id)
      .all();
    const s = replayGoalChecks(g.done_at, results, g.target_pct);
    if (!s.lapsed_at) {
      await db
        .prepare("UPDATE goals SET check_interval_days = ?, check_ease = ?, check_due_at = ?, updated_at = ? WHERE id = ?")
        .bind(s.interval_days, s.ease, s.due_at, now, id)
        .run();
      continue;
    }
    const covered = await db
      .prepare("SELECT 1 FROM goals WHERE user_id = ? AND game_id = ? AND status = 'active' AND archived_at IS NULL AND scope_kind = ? AND scope_ref IS ? AND id != ?")
      .bind(g.user_id, g.game_id, g.scope_kind, g.scope_ref, id)
      .first();
    await db
      .prepare(
        `UPDATE goals SET status = ?, done_at = NULL, check_interval_days = NULL, check_ease = NULL, check_due_at = NULL, updated_at = ?,
           queue_pos = CASE WHEN ? THEN (SELECT COALESCE(MIN(queue_pos), 1) - 1 FROM goals WHERE user_id = ? AND game_id = ?) ELSE queue_pos END
         WHERE id = ?`,
      )
      .bind(covered ? "queued" : "active", now, covered ? 1 : 0, g.user_id, g.game_id, id)
      .run();
  }
}

// Does a goal's scope fit a match? Any hero always; a hero if played; a
// group if a hero played is a full member (partial members never count, as
// with pickGoal).
export function goalFits(ref, g, m) {
  if (g.scope_kind === "all") return true;
  const played = m.heroes.map((h) => h.hero_id);
  if (g.scope_kind === "hero") return played.includes(g.scope_ref);
  return refMatches(ref, g.scope_ref, played, m.played_at, { full: true });
}

// The spot checks a review asks for: any this game already has, plus at
// most one more, the most overdue done goal that fits the game, was done
// before it was played, and was due by then. Goals carried in this game
// are never spot-checked in it.
export async function checksFor(db, ref, m) {
  const [done, saved] = await db.batch([
    db
      .prepare("SELECT * FROM goals WHERE user_id = ? AND game_id = ? AND status = 'done' AND archived_at IS NULL AND done_at IS NOT NULL ORDER BY check_due_at")
      .bind(m.user_id, m.game_id),
    db
      .prepare("SELECT k.*, g.title, g.scope_kind, g.scope_ref, g.target_pct, g.success_text, g.failure_text, g.done_at FROM goal_checks k JOIN goals g ON g.id = k.goal_id WHERE k.match_id = ? ORDER BY k.created_at")
      .bind(m.id),
  ]);
  const carried = new Set(m.heroes.map((h) => h.goal_id).filter(Boolean));
  const out = saved.results.map((k) => ({ ...k, id: k.goal_id, saved: true }));
  if (!out.length) {
    const due = done.results.find((g) => !carried.has(g.id) && g.done_at < m.played_at && g.check_due_at <= m.played_at && goalFits(ref, g, m));
    if (due) out.push({ ...due, saved: false });
  }
  return out;
}

// A goal's spot checks, newest first, for its page.
export async function goalCheckHistory(db, goalId) {
  const { results } = await db
    .prepare(
      `SELECT k.correct, k.total, m.id AS match_id, m.played_at, m.map_id FROM goal_checks k JOIN matches m ON m.id = k.match_id
       WHERE k.goal_id = ? ORDER BY m.played_at DESC`,
    )
    .bind(goalId)
    .all();
  return results;
}

// ---- Starter library (migration 0034) ----

// Add starter goals to a player's own list, tagged origin 'starter'. A goal
// they already have (same scope and title) is skipped. It starts active when
// nothing else of theirs covers that scope, else it queues at the back.
// goals: [{ scope_kind, scope_ref, title, success_text, failure_text }].
// Returns { added, skipped }.
export async function addStarterGoals(db, { userId, gameId, goals }) {
  let added = 0;
  let skipped = 0;
  for (const g of goals) {
    const has = await db
      .prepare("SELECT 1 AS y FROM goals WHERE user_id = ? AND game_id = ? AND archived_at IS NULL AND scope_kind = ? AND scope_ref IS ? AND lower(title) = lower(?)")
      .bind(userId, gameId, g.scope_kind, g.scope_ref, g.title)
      .first();
    if (has) {
      skipped++;
      continue;
    }
    const { stmts } = await newGoal(db, { userId, gameId, ...g, target_pct: 80, origin: "starter" });
    await db.batch(stmts);
    added++;
  }
  return { added, skipped };
}
