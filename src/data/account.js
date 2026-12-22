// A player's own data: everything to download (Settings → Account), and
// deleting the account. Rows hang off users with ON DELETE CASCADE, so one
// DELETE removes them; sign-in codes are keyed by email, not user id.
import { nowIso } from "../lib/time.js";
import { handOffCopies } from "./sources.js";

// Tables with the owner's id in a column, and what to select. Sessions
// and sign-in codes are secrets (hashes), so they stay out.
const OWN = [
  ["matches", "SELECT * FROM matches WHERE user_id = ?1 ORDER BY played_at"],
  ["match_heroes", "SELECT mh.* FROM match_heroes mh JOIN matches m ON m.id = mh.match_id WHERE m.user_id = ?1"],
  ["match_hero_parts", "SELECT p.* FROM match_hero_parts p JOIN match_heroes mh ON mh.id = p.match_hero_id JOIN matches m ON m.id = mh.match_id WHERE m.user_id = ?1"],
  ["match_others", "SELECT o.* FROM match_others o JOIN matches m ON m.id = o.match_id WHERE m.user_id = ?1"],
  ["user_settings", "SELECT * FROM user_settings WHERE user_id = ?1"],
  ["user_flags", "SELECT * FROM user_flags WHERE user_id = ?1 ORDER BY key"],
  ["goals", "SELECT * FROM goals WHERE user_id = ?1 ORDER BY created_at"],
  ["goal_results", "SELECT r.* FROM goal_results r JOIN match_heroes mh ON mh.id = r.match_hero_id JOIN matches m ON m.id = mh.match_id WHERE m.user_id = ?1"],
  ["goal_checks", "SELECT k.* FROM goal_checks k JOIN matches m ON m.id = k.match_id WHERE m.user_id = ?1"],
  ["note_mentions", "SELECT n.* FROM note_mentions n JOIN goal_results r ON r.id = n.goal_result_id JOIN match_heroes mh ON mh.id = r.match_hero_id JOIN matches m ON m.id = mh.match_id WHERE m.user_id = ?1"],
  ["cues", "SELECT * FROM cues WHERE user_id = ?1 ORDER BY created_at"],
  ["sources", "SELECT * FROM sources WHERE user_id = ?1 ORDER BY created_at"],
  ["source_notes", "SELECT n.* FROM source_notes n JOIN sources s ON s.id = n.source_id WHERE s.user_id = ?1"],
  ["item_provenance", "SELECT p.* FROM item_provenance p LEFT JOIN goals g ON g.id = p.goal_id LEFT JOIN cues c ON c.id = p.cue_id WHERE g.user_id = ?1 OR c.user_id = ?1"],
  ["item_scope", "SELECT s.* FROM item_scope s LEFT JOIN goals g ON g.id = s.goal_id LEFT JOIN cues c ON c.id = s.cue_id WHERE g.user_id = ?1 OR c.user_id = ?1"],
  ["cue_grades", "SELECT g.* FROM cue_grades g JOIN matches m ON m.id = g.match_id WHERE m.user_id = ?1"],
  ["cue_grade_gaps", "SELECT g.* FROM cue_grade_gaps g JOIN matches m ON m.id = g.match_id WHERE m.user_id = ?1"],
  ["lessons", "SELECT l.* FROM lessons l JOIN matches m ON m.id = l.match_id WHERE m.user_id = ?1"],
  ["checkins", "SELECT * FROM checkins WHERE user_id = ?1 ORDER BY created_at"],
  ["hero_groups", "SELECT * FROM hero_groups WHERE owner_id = ?1"],
  ["hero_group_members", "SELECT gm.* FROM hero_group_members gm JOIN hero_groups g ON g.id = gm.group_id WHERE g.owner_id = ?1"],
  ["game_accounts", "SELECT * FROM game_accounts WHERE user_id = ?1"],
  ["rank_snapshots", "SELECT * FROM rank_snapshots WHERE user_id = ?1 ORDER BY taken_at"],
  ["coach_profiles", "SELECT * FROM coach_profiles WHERE user_id = ?1"],
  ["coach_students", "SELECT * FROM coach_students WHERE coach_id = ?1 OR student_id = ?1"],
  ["notifications", "SELECT * FROM notifications WHERE user_id = ?1 ORDER BY created_at"],
  ["user_badges", "SELECT * FROM user_badges WHERE user_id = ?1"],
];

export async function exportAccount(db, userId) {
  const user = await db.prepare("SELECT * FROM users WHERE id = ?").bind(userId).first();
  const results = await db.batch(OWN.map(([, sql]) => db.prepare(sql).bind(userId)));
  const tables = Object.fromEntries(OWN.map(([name], i) => [name, results[i].results]));
  delete user.password_hash;
  return { format: "overlearn-export", version: 2, exported_at: nowIso(), user, tables };
}

// The only admin can't delete themselves: the patch list would have no one.
export async function canDelete(db, user) {
  if (!user.is_admin) return true;
  const row = await db.prepare("SELECT COUNT(*) AS n FROM users WHERE is_admin = 1 AND id <> ?").bind(user.id).first();
  return row.n > 0;
}

export async function deleteAccount(db, user) {
  // Players who copied from this person's sources keep a tag of their own.
  const { results: sources } = await db.prepare("SELECT * FROM sources WHERE user_id = ?").bind(user.id).all();
  const handOff = (await Promise.all(sources.map((s) => handOffCopies(db, s)))).flat();
  await db.batch([
    ...handOff,
    db.prepare("DELETE FROM login_codes WHERE email = ?").bind(user.email),
    db.prepare("DELETE FROM users WHERE id = ?").bind(user.id),
  ]);
}
