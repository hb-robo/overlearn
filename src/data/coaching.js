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
import { scopeJson, withScopes } from "./cue-scope.js";
import { hasTwinCue, newCue } from "./cues.js";
import { originOf, provenanceStmts } from "./provenance.js";

export const INVITE_DAYS = 7;
// No 0/O, 1/I/L: codes get read aloud and typed from screenshots.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export function newInviteCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const c = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("");
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}
export const normalCode = (s) => String(s ?? "").toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/^(.{4})(.{4})$/, "$1-$2");


export async function grantCoach(db, userId) {
  await db.prepare("INSERT INTO coach_profiles (id, user_id) VALUES (?, ?) ON CONFLICT (user_id) DO NOTHING").bind(ulid(), userId).run();
}

// Taking coaching away also ends the coach's links and voids open invites.
export async function revokeCoach(db, userId) {
  const now = nowIso();
  await db.batch([
    db.prepare("UPDATE coach_students SET status = 'ended', ended_at = ? WHERE coach_id = ? AND status = 'active'").bind(now, userId),
    db.prepare("DELETE FROM coach_students WHERE coach_id = ? AND status = 'invited'").bind(userId),
    db.prepare("DELETE FROM coach_profile_picks WHERE user_id = ?").bind(userId),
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
  if (r.meta.changes !== 1) return false;
  // The student follows their coach from here on (they can unfollow).
  await db.prepare("INSERT OR IGNORE INTO follows (follower_id, followee_id, source) VALUES (?, ?, 'coach')").bind(studentId, invite.coach_id).run();
  return true;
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

// --- The coach profile students see (Coaching tab, invite page) ---

export const BIO_MAX = 600;
export const PICK_MAX = 6;
export const LINK_MAX = 3;
export const HOW_MAX = 3;
export const LANG_MAX = 60;
const HOW_TITLE_MAX = 40;
const HOW_DETAIL_MAX = 160;

const parseJson = (s, fallback) => {
  try {
    return s ? JSON.parse(s) : fallback;
  } catch {
    return fallback;
  }
};

// The profile, its picks (heroes and hero groups, picked order) and
// active student count in this game. Null if the user isn't a coach.
// picks: [{ id, name, kind }] with kind 'hero' or 'role'.
export async function coachProfile(db, userId, gameId) {
  const [p, heroes, n] = await db.batch([
    db.prepare("SELECT bio, accepting_students, rank_low, rank_high, languages, links, how_json FROM coach_profiles WHERE user_id = ?").bind(userId),
    db.prepare(`SELECT p.scope_ref AS id, COALESCE(h.name, g.name) AS name, COALESCE(g.kind, 'hero') AS kind
      FROM coach_profile_picks p LEFT JOIN heroes h ON h.id = p.scope_ref LEFT JOIN hero_groups g ON g.id = p.scope_ref AND g.kind = 'role'
      WHERE p.user_id = ? AND COALESCE(h.game_id, g.game_id) = ? ORDER BY p.position`).bind(userId, gameId),
    db.prepare("SELECT COUNT(*) AS n FROM coach_students WHERE coach_id = ? AND game_id = ? AND status = 'active'").bind(userId, gameId),
  ]);
  const row = p.results[0];
  if (!row) return null;
  return {
    ...row,
    links: (row.links ?? "").split("\n").filter(Boolean),
    how: parseJson(row.how_json, []),
    picks: heroes.results,
    students: n.results[0]?.n ?? 0,
  };
}

const httpsUrl = (s) => {
  try {
    const u = new URL(s);
    return u.protocol === "https:" && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
};
// "https://www.twitch.tv/wren/" -> "twitch.tv/wren"
export const linkLabel = (href) => {
  const u = new URL(href);
  return (u.host.replace(/^www\./, "") + u.pathname + u.search).replace(/\/$/, "");
};

// Checks a Settings form. tiers: the game's rank names, lowest first.
// heroIds: the game's hero ids. roleIds: its role group ids; "All roles"
// (all_roles=1) picks every one of them. Returns { errors, value } where value is
// ready for saveCoachProfile.
export function checkCoachProfile(f, { tiers, heroIds, roleIds }) {
  const errors = [];
  const str = (k) => String(f.get(k) ?? "").trim();
  const bio = str("bio");
  if (bio.length > BIO_MAX) errors.push(`Keep the bio under ${BIO_MAX} characters.`);
  const languages = str("languages");
  if (languages.length > LANG_MAX) errors.push(`Keep languages under ${LANG_MAX} characters.`);
  let rank_low = str("rank_low") || null;
  let rank_high = str("rank_high") || null;
  if ((rank_low && !tiers.includes(rank_low)) || (rank_high && !tiers.includes(rank_high))) errors.push("Unknown rank.");
  else if (rank_low && rank_high && tiers.indexOf(rank_low) > tiers.indexOf(rank_high)) [rank_low, rank_high] = [rank_high, rank_low];
  const picked = new Set(f.getAll("pick"));
  const roles = f.get("all_roles") === "1" ? roleIds : roleIds.filter((id) => picked.has(id));
  const heroes = heroIds.filter((id) => picked.has(id));
  if (heroes.length > PICK_MAX) errors.push(`Pick up to ${PICK_MAX} heroes to specialize in.`);
  const order = f.getAll("pick");
  heroes.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const picks = [...roles, ...heroes];
  const links = [];
  for (let i = 0; i < LINK_MAX; i++) {
    const raw = str(`link${i}`);
    if (!raw) continue;
    const href = httpsUrl(/^https?:\/\//i.test(raw) ? raw.replace(/^http:/i, "https:") : `https://${raw}`);
    if (href) links.push(href);
    else errors.push(`"${raw.slice(0, 60)}" isn't a link.`);
  }
  const how = [];
  for (let i = 0; i < HOW_MAX; i++) {
    const title = str(`how_title${i}`), detail = str(`how_detail${i}`);
    if (!title && !detail) continue;
    if (!title) errors.push("Each \"How I coach\" item needs a title.");
    else if (title.length > HOW_TITLE_MAX || detail.length > HOW_DETAIL_MAX) errors.push(`Keep "How I coach" titles under ${HOW_TITLE_MAX} characters and details under ${HOW_DETAIL_MAX}.`);
    else how.push({ title, detail });
  }
  return {
    errors,
    value: { bio: bio || null, accepting_students: f.get("accepting_students") === "1" ? 1 : 0, rank_low, rank_high, languages: languages || null, links, how, picks },
  };
}

export async function saveCoachProfile(db, userId, v) {
  await db.batch([
    db.prepare(`UPDATE coach_profiles SET bio = ?, accepting_students = ?, rank_low = ?, rank_high = ?, languages = ?, links = ?, how_json = ?,
      updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE user_id = ?`)
      .bind(v.bio, v.accepting_students, v.rank_low, v.rank_high, v.languages, v.links.join("\n") || null, v.how.length ? JSON.stringify(v.how) : null, userId),
    db.prepare("DELETE FROM coach_profile_picks WHERE user_id = ?").bind(userId),
    ...v.picks.map((id, i) => db.prepare("INSERT INTO coach_profile_picks (user_id, scope_ref, position) VALUES (?, ?, ?)").bind(userId, id, i)),
  ]);
}

// --- Assigning goals and cues without a review ---

// What a coach can hand out of their own: current goals and cues, whatever
// their origin (self-made, from the starter library). The starter library
// itself is listed by the page.
export async function coachOwn(db, coachId, gameId) {
  const [goals, cues] = await db.batch([
    db.prepare("SELECT * FROM goals WHERE user_id = ? AND game_id = ? AND archived_at IS NULL AND status != 'done' ORDER BY created_at").bind(coachId, gameId),
    db.prepare(`SELECT c.*, ${scopeJson("c")} FROM cues c WHERE user_id = ? AND game_id = ? AND archived_at IS NULL AND state != 'library' ORDER BY created_at`).bind(coachId, gameId),
  ]);
  return { goals: goals.results, cues: withScopes(cues.results) };
}

// A goal the coach didn't hand out, in an UPDATE goals ... WHERE.
const NOT_COACH = "NOT EXISTS (SELECT 1 FROM item_provenance p WHERE p.goal_id = goals.id AND p.kind = 'coach')";

// Assign goals to a student (provenance kind 'coach', from the coach). Rules
// (Hayden, 2026-12-07): live at once; per scope the first coach goal is
// active and later ones queue behind it; all queue ahead of the student's own,
// so the student's own active goal for that scope steps back to the queue. A
// goal the student has 1:1 (same scope and title) is skipped.
// goals: [{ scope_kind, scope_ref, title, success_text, failure_text, target_pct }].
export async function assignGoals(db, { coachId, studentId, gameId, goals }) {
  let added = 0;
  let skipped = 0;
  for (const g of goals) {
    const same = await db
      .prepare("SELECT 1 AS y FROM goals WHERE user_id = ? AND game_id = ? AND archived_at IS NULL AND scope_kind = ? AND scope_ref IS ? AND lower(title) = lower(?)")
      .bind(studentId, gameId, g.scope_kind, g.scope_ref, g.title)
      .first();
    if (same) {
      skipped++;
      continue;
    }
    const coachActive = await db
      .prepare("SELECT 1 AS y FROM goals g JOIN item_provenance p ON p.goal_id = g.id AND p.kind = 'coach' WHERE g.user_id = ? AND g.game_id = ? AND g.archived_at IS NULL AND g.status = 'active' AND g.scope_kind = ? AND g.scope_ref IS ?")
      .bind(studentId, gameId, g.scope_kind, g.scope_ref)
      .first();
    const stmts = [];
    if (!coachActive) {
      stmts.push(
        db
          .prepare(`UPDATE goals SET status = 'queued', updated_at = ? WHERE user_id = ? AND game_id = ? AND archived_at IS NULL AND status = 'active' AND ${NOT_COACH} AND scope_kind = ? AND scope_ref IS ?`)
          .bind(nowIso(), studentId, gameId, g.scope_kind, g.scope_ref),
      );
    }
    // Behind earlier coach goals, ahead of everything the student queued:
    // the student's own goals at or past that spot move down one.
    const pos = "COALESCE((SELECT MAX(g.queue_pos) + 1 FROM goals g JOIN item_provenance p ON p.goal_id = g.id AND p.kind = 'coach' WHERE g.user_id = ?1 AND g.game_id = ?2 AND g.queue_pos IS NOT NULL), (SELECT COALESCE(MIN(queue_pos), 1) FROM goals WHERE user_id = ?1 AND game_id = ?2))";
    const id = ulid();
    const origin = g.id ? await originOf(db, "goal", g.id, coachId) : { authorId: null, source: {} };
    stmts.push(
      db
        .prepare(`INSERT INTO goals (id, user_id, author_id, game_id, scope_kind, scope_ref, title, success_text, failure_text, target_pct, status, queue_pos)
          VALUES (?3, ?1, ?4, ?2, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ${pos})`)
        .bind(studentId, gameId, id, origin.authorId ?? coachId, g.scope_kind, g.scope_ref, g.title, g.success_text ?? null, g.failure_text ?? null, g.target_pct ?? 80, coachActive ? "queued" : "active"),
      ...provenanceStmts(db, { itemKind: "goal", itemId: id, userId: studentId, gameId, prov: { kind: "coach", from: coachId, ...origin.source } }),
      db.prepare(`UPDATE goals SET queue_pos = queue_pos + 1 WHERE user_id = ? AND game_id = ? AND ${NOT_COACH} AND queue_pos >= (SELECT queue_pos FROM goals WHERE id = ?)`).bind(studentId, gameId, id),
    );
    await db.batch(stmts);
    added++;
  }
  return { added, skipped };
}

// Assign cues: a copy on the student's account, live at once (coach cues are
// assigned, not suggested), tagged 'coach'; the author stays whoever wrote the cue.
// The student can edit or delete it like any cue. A cue the student already
// has with the same If/Then slots is skipped.
export async function assignCues(db, { coachId, studentId, gameId, cues }) {
  let added = 0;
  let skipped = 0;
  for (const c of cues) {
    if (await hasTwinCue(db, studentId, gameId, c)) {
      skipped++;
      continue;
    }
    const origin = c.id ? await originOf(db, "cue", c.id, coachId) : { authorId: null, source: {} };
    const made = newCue(db, { userId: studentId, gameId, authorId: origin.authorId ?? coachId, prov: { kind: "coach", from: coachId, ...origin.source }, if_text: c.if_text, then_text: c.then_text, part_id: c.part_id, scope: c.scope });
    await db.batch(made.stmts);
    added++;
  }
  return { added, skipped };
}
