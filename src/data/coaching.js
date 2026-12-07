// Coaching links: who coaches whom, in which game (coach_students). A row
// starts as an unused invite (status 'invited', no student), becomes the
// active link when a student accepts, and ends when either side ends it.
// Ended rows are kept, so later features can credit past assignments; they
// grant nothing.
//
// Coaching itself is admin-granted during the pilot: having a
// coach_profiles row is what makes an account a coach.
import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";

export const INVITE_DAYS = 7;
// No 0/O, 1/I/L: codes get read aloud and typed from screenshots.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export function newInviteCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const c = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("");
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}
export const normalCode = (s) => String(s ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^(.{4})(.{4})$/, "$1-$2");

export const isCoach = async (db, userId) => !!(await db.prepare("SELECT 1 AS y FROM coach_profiles WHERE user_id = ?").bind(userId).first());

export async function grantCoach(db, userId) {
  await db.prepare("INSERT INTO coach_profiles (id, user_id) VALUES (?, ?) ON CONFLICT (user_id) DO NOTHING").bind(ulid(), userId).run();
}

// Taking coaching away also ends the coach's links and voids open invites.
export async function revokeCoach(db, userId) {
  const now = nowIso();
  await db.batch([
    db.prepare("UPDATE coach_students SET status = 'ended', ended_at = ? WHERE coach_id = ? AND status = 'active'").bind(now, userId),
    db.prepare("DELETE FROM coach_students WHERE coach_id = ? AND status = 'invited'").bind(userId),
    db.prepare("DELETE FROM coach_profiles WHERE user_id = ?").bind(userId),
  ]);
}

export async function createInvite(db, coachId, gameId, nowMs = Date.now()) {
  const code = newInviteCode();
  const expires = nowIso(nowMs + INVITE_DAYS * 86400000);
  await db.prepare("INSERT INTO coach_students (id, coach_id, game_id, status, invite_code, expires_at, created_at) VALUES (?, ?, ?, 'invited', ?, ?, ?)")
    .bind(ulid(nowMs), coachId, gameId, code, expires, nowIso(nowMs)).run();
  return code;
}

// Unused invites that still work, newest first.
export async function listInvites(db, coachId, gameId) {
  const { results } = await db.prepare(`SELECT id, invite_code, created_at, expires_at FROM coach_students
    WHERE coach_id = ? AND game_id = ? AND status = 'invited' AND expires_at > ? ORDER BY created_at DESC`).bind(coachId, gameId, nowIso()).all();
  return results;
}

export const cancelInvite = (db, coachId, id) =>
  db.prepare("DELETE FROM coach_students WHERE id = ? AND coach_id = ? AND status = 'invited'").bind(id, coachId).run();

const PERSON = (alias) => `${alias}.username AS username, ${alias}.display_name AS display_name,
  (SELECT a.handle FROM game_accounts a WHERE a.user_id = ${alias}.id AND a.game_id = cs.game_id AND a.shown = 1) AS battletag`;

// An invite by its code, with the coach's name, bio and active student
// count for the consent page. Null if the code is unknown, used or expired.
export async function findInvite(db, code) {
  const row = await db.prepare(`SELECT cs.id, cs.coach_id, cs.game_id, cs.expires_at, ${PERSON("u")}, cp.bio,
      (SELECT COUNT(*) FROM coach_students x WHERE x.coach_id = cs.coach_id AND x.status = 'active') AS students
    FROM coach_students cs JOIN users u ON u.id = cs.coach_id JOIN coach_profiles cp ON cp.user_id = cs.coach_id
    WHERE cs.invite_code = ? AND cs.status = 'invited'`).bind(normalCode(code)).first();
  if (!row || row.expires_at <= nowIso()) return null;
  return row;
}

export const activeLink = (db, coachId, studentId, gameId) =>
  db.prepare("SELECT id FROM coach_students WHERE coach_id = ? AND student_id = ? AND game_id = ? AND status = 'active'").bind(coachId, studentId, gameId).first();

// Accepting turns the invite row into the active link, so the code can't
// be used again. Returns false when the invite is gone or already used.
export async function acceptInvite(db, invite, studentId, { checkins = false, results = false } = {}) {
  const r = await db.prepare(`UPDATE coach_students SET status = 'active', student_id = ?, started_at = ?, invite_code = NULL,
      share_checkins = ?, share_results = ? WHERE id = ? AND status = 'invited' AND expires_at > ?`)
    .bind(studentId, nowIso(), checkins ? 1 : 0, results ? 1 : 0, invite.id, nowIso()).run();
  return r.meta.changes === 1;
}

export async function listStudents(db, coachId, gameId) {
  const { results } = await db.prepare(`SELECT cs.id, cs.student_id, cs.started_at, ${PERSON("u")}
    FROM coach_students cs JOIN users u ON u.id = cs.student_id
    WHERE cs.coach_id = ? AND cs.game_id = ? AND cs.status = 'active' ORDER BY cs.started_at`).bind(coachId, gameId).all();
  return results;
}

export async function listCoaches(db, studentId, gameId) {
  const { results } = await db.prepare(`SELECT cs.id, cs.coach_id, cs.started_at, cs.share_checkins, cs.share_results, ${PERSON("u")}
    FROM coach_students cs JOIN users u ON u.id = cs.coach_id
    WHERE cs.student_id = ? AND cs.game_id = ? AND cs.status = 'active' ORDER BY cs.started_at`).bind(studentId, gameId).all();
  return results;
}

// Only the student sets what a coach may see as summaries.
export const setSharing = (db, linkId, studentId, { checkins, results }) =>
  db.prepare("UPDATE coach_students SET share_checkins = ?, share_results = ? WHERE id = ? AND student_id = ? AND status = 'active'")
    .bind(checkins ? 1 : 0, results ? 1 : 0, linkId, studentId).run();

// Either side can end a link. Returns false if it isn't theirs or already ended.
export async function endLink(db, linkId, userId) {
  const r = await db.prepare("UPDATE coach_students SET status = 'ended', ended_at = ? WHERE id = ? AND status = 'active' AND (coach_id = ? OR student_id = ?)")
    .bind(nowIso(), linkId, userId, userId).run();
  return r.meta.changes === 1;
}
