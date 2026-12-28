// On-site notifications. Written by the action that causes them (today:
// a coach assigning goals/cues); read on /notifications, which marks them read.
import { nowIso } from "../../lib/time.js";
import { ulid } from "../../lib/ulid.js";

// Assigning is one goal or cue at a time, so a coach handing over several in a
// row would ring the bell and send mail for each. Within an hour, an unread
// notice from the same coach just counts up. Returns true when it made a new
// notice (the caller sends the email only then).
export async function notifyAssigned(db, { studentId, coachId, gameId, goals, cues }) {
  const since = new Date(Date.now() - 3600000).toISOString();
  const merged = await db
    .prepare(`UPDATE notifications SET goals_n = goals_n + ?, cues_n = cues_n + ?
      WHERE user_id = ? AND actor_id = ? AND game_id = ? AND kind = 'assigned' AND read_at IS NULL AND created_at > ?`)
    .bind(goals, cues, studentId, coachId, gameId, since)
    .run();
  if (merged.meta?.changes > 0) return false;
  await db
    .prepare("INSERT INTO notifications (id, user_id, kind, actor_id, game_id, goals_n, cues_n, created_at) VALUES (?, ?, 'assigned', ?, ?, ?, ?, ?)")
    .bind(ulid(), studentId, coachId, gameId, goals, cues, nowIso())
    .run();
  return true;
}

// A player suggested one goal or cue. One notification per suggestion.
export async function notifySuggested(db, { toId, fromId, gameId, kind }) {
  await db
    .prepare("INSERT INTO notifications (id, user_id, kind, actor_id, game_id, goals_n, cues_n, created_at) VALUES (?, ?, 'suggested', ?, ?, ?, ?, ?)")
    .bind(ulid(), toId, fromId, gameId, kind === "goal" ? 1 : 0, kind === "cue" ? 1 : 0, nowIso())
    .run();
}

export async function unreadCount(db, userId) {
  return (await db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL").bind(userId).first()).n;
}

export async function listNotifications(db, userId, limit = 50) {
  const { results } = await db
    .prepare(`SELECT n.*, u.username, u.display_name, u.id AS uid FROM notifications n LEFT JOIN users u ON u.id = n.actor_id
      WHERE n.user_id = ? ORDER BY n.created_at DESC, n.id DESC LIMIT ?`)
    .bind(userId, limit)
    .all();
  return results;
}

export const markAllRead = (db, userId) =>
  db.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL").bind(nowIso(), userId).run();

// "2 goals and 1 cue", "1 goal", "3 cues".
export function assignedWhat({ goals_n: g, cues_n: c }) {
  const part = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  return [g && part(g, "goal"), c && part(c, "cue")].filter(Boolean).join(" and ");
}
