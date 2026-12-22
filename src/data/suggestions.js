// Player-to-player suggestions (Hayden, 2026-12-10). A suggestion is a pending
// row until the recipient accepts (a goal at the back of their queue, or a cue
// in their Backlog, tagged "From @name") or dismisses it. Nothing here touches
// a plan before then. Coach assignment (coaching.js) is separate.
import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";
import { joinRefs, scopeKey, SLOTS, toScope } from "../lib/refs.js";
import { scopeJson, scopeStmts, withScopes } from "./cue-scope.js";
import { notifySuggested } from "./notifications.js";

// A suggestion row stores the scope as text; the app reads it as lists.
const withSuggestionScope = (s) => s && { ...s, scope: toScope({ me: s.me_ref, ally: s.ally_ref, enemy: s.enemy_ref, map: s.map_ref ?? s.map_id }) };

export const SUGGEST_MODES = ["following", "mutual", "any", "nobody"];
export const DAILY_LIMIT = 5; // per sender, all recipients
export const PENDING_LIMIT = 3; // per sender and recipient

// Can `from` suggest to `to`? Settings decide who; a mute always wins.
// Returns "" when yes, else a short reason for the sender.
export async function suggestBlock(db, fromId, toId) {
  if (fromId === toId) return "You can't suggest to yourself.";
  const r = await db
    .prepare(`SELECT u.suggest_from AS mode,
        EXISTS (SELECT 1 FROM follows WHERE follower_id = ?2 AND followee_id = ?1) AS they_follow_sender,
        EXISTS (SELECT 1 FROM follows WHERE follower_id = ?1 AND followee_id = ?2) AS sender_follows_them,
        EXISTS (SELECT 1 FROM suggestion_mutes WHERE user_id = ?2 AND muted_id = ?1) AS muted
      FROM users u WHERE u.id = ?2`)
    .bind(fromId, toId)
    .first();
  if (!r || r.muted || r.mode === "nobody") return "This player isn't taking suggestions.";
  if (r.mode === "following" && !r.they_follow_sender) return "This player only takes suggestions from players they follow.";
  if (r.mode === "mutual" && !(r.they_follow_sender && r.sender_follows_them)) return "This player only takes suggestions from players they follow back.";
  return "";
}

export async function limitBlock(db, fromId, toId, now = nowIso()) {
  const day = new Date(Date.parse(now) - 86400000).toISOString();
  const r = await db
    .prepare(`SELECT (SELECT COUNT(*) FROM suggestions WHERE from_id = ?1 AND created_at > ?3) AS today,
        (SELECT COUNT(*) FROM suggestions WHERE from_id = ?1 AND to_id = ?2 AND status = 'pending') AS pending`)
    .bind(fromId, toId, day)
    .first();
  if (r.today >= DAILY_LIMIT) return `You've sent ${DAILY_LIMIT} suggestions in the last day. Try again tomorrow.`;
  if (r.pending >= PENDING_LIMIT) return `You already have ${PENDING_LIMIT} suggestions waiting for this player. Wait for them to answer.`;
  return "";
}

// item: a goal { scope_kind, scope_ref, title, success_text, failure_text, target_pct }
// or a cue { if_text, then_text, part_id, scope: { me, ally, enemy, map } }. The suggestions
// table still stores the scope as text (me_ref, ally_ref, enemy_ref, map_ref).
export async function createSuggestion(db, { fromId, toId, gameId, kind, item, note }) {
  const id = ulid();
  const g = kind === "goal" ? item : {};
  const c = kind === "cue" ? item : {};
  const sc = toScope(c.scope);
  const text = Object.fromEntries(SLOTS.map((k) => [k, joinRefs(sc[k]) || null]));
  await db
    .prepare(`INSERT INTO suggestions (id, game_id, from_id, to_id, kind, scope_kind, scope_ref, title, success_text, failure_text, target_pct,
        if_text, then_text, me_ref, map_id, map_ref, part_id, ally_ref, enemy_ref, note)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, gameId, fromId, toId, kind, g.scope_kind ?? null, g.scope_ref ?? null, g.title ?? null, g.success_text ?? null, g.failure_text ?? null, g.target_pct ?? null,
      c.if_text ?? null, c.then_text ?? null, text.me, null, text.map, c.part_id ?? null, text.ally, text.enemy, note || null)
    .run();
  await notifySuggested(db, { toId, fromId, gameId, kind });
  return id;
}

export async function pendingFor(db, userId, gameId) {
  const { results } = await db
    .prepare(`SELECT s.*, u.username AS from_name FROM suggestions s JOIN users u ON u.id = s.from_id
      WHERE s.to_id = ? AND s.game_id = ? AND s.status = 'pending' ORDER BY s.created_at DESC, s.id DESC`)
    .bind(userId, gameId)
    .all();
  return results.map(withSuggestionScope);
}

async function mine(db, userId, id) {
  return withSuggestionScope(await db.prepare("SELECT * FROM suggestions WHERE id = ? AND to_id = ? AND status = 'pending'").bind(id, userId).first());
}

// A goal joins the back of the queue (never ahead of the active goal in its
// scope; if the scope is free it becomes that scope's goal). A cue goes to the
// Backlog as 'suggested'; Start there makes it live. Duplicates of something
// the player already has are skipped. Returns "goal" | "cue" | null (gone) |
// "duplicate".
export async function acceptSuggestion(db, userId, id, now = nowIso()) {
  const s = await mine(db, userId, id);
  if (!s) return null;
  let result = s.kind;
  if (s.kind === "goal") {
    const has = await db
      .prepare("SELECT 1 AS y FROM goals WHERE user_id = ? AND game_id = ? AND archived_at IS NULL AND scope_kind = ? AND scope_ref IS ? AND lower(title) = lower(?)")
      .bind(userId, s.game_id, s.scope_kind, s.scope_ref, s.title)
      .first();
    if (has) result = "duplicate";
    else {
      const covered = await db
        .prepare("SELECT 1 AS y FROM goals WHERE user_id = ? AND game_id = ? AND archived_at IS NULL AND status = 'active' AND scope_kind = ? AND scope_ref IS ?")
        .bind(userId, s.game_id, s.scope_kind, s.scope_ref)
        .first();
      await db
        .prepare(`INSERT INTO goals (id, user_id, game_id, scope_kind, scope_ref, title, success_text, failure_text, target_pct, status, queue_pos, suggested_by)
          VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, (SELECT COALESCE(MAX(queue_pos), 0) + 1 FROM goals WHERE user_id = ?2 AND game_id = ?3), ?11)`)
        .bind(ulid(), userId, s.game_id, s.scope_kind, s.scope_ref, s.title, s.success_text, s.failure_text, s.target_pct ?? 80, covered ? "queued" : "active", s.from_id)
        .run();
    }
  } else {
    const { results: twins } = await db
      .prepare(`SELECT c.part_id, ${scopeJson("c")} FROM cues c WHERE user_id = ? AND game_id = ? AND archived_at IS NULL AND lower(then_text) = lower(?)`)
      .bind(userId, s.game_id, s.then_text)
      .all();
    if (withScopes(twins).some((t) => t.part_id === (s.part_id ?? null) && scopeKey(t.scope) === scopeKey(s.scope))) result = "duplicate";
    else {
      const cueId = ulid();
      await db.batch([
        db
          .prepare(`INSERT INTO cues (id, user_id, author_id, suggested_by, game_id, if_text, then_text, part_id, state)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'suggested')`)
          .bind(cueId, userId, userId, s.from_id, s.game_id, s.if_text, s.then_text, s.part_id),
        ...scopeStmts(db, cueId, s.scope),
      ]);
    }
  }
  await db.prepare("UPDATE suggestions SET status = 'accepted', resolved_at = ? WHERE id = ?").bind(now, id).run();
  return result;
}

// Silent to the sender. mute: also stop this sender suggesting again.
export async function dismissSuggestion(db, userId, id, { mute = false, now = nowIso() } = {}) {
  const s = await mine(db, userId, id);
  if (!s) return false;
  const stmts = [db.prepare("UPDATE suggestions SET status = 'dismissed', resolved_at = ? WHERE id = ?").bind(now, id)];
  if (mute) {
    stmts.push(db.prepare("INSERT OR IGNORE INTO suggestion_mutes (user_id, muted_id) VALUES (?, ?)").bind(userId, s.from_id));
    stmts.push(db.prepare("UPDATE suggestions SET status = 'dismissed', resolved_at = ?3 WHERE to_id = ?1 AND from_id = ?2 AND status = 'pending'").bind(userId, s.from_id, now));
  }
  await db.batch(stmts);
  return true;
}
