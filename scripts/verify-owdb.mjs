#!/usr/bin/env node
// Checks an applied player-zero import against ow-db. Run it on the local D1
// copy after the dry run, then on a dump of the remote database:
//
//   npx wrangler d1 export overlearn-db --local --output=local-export.sql
//   node scripts/load-dump.mjs local-export.sql local.sqlite
//   node scripts/verify-owdb.mjs ow.sqlite local.sqlite --email you@example.com
//
// Staging and prod are the same with --env staging --remote / --env prod --remote.
//
// Exits non-zero if any check fails.
import { parseArgs } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { localDate } from "./lib/time.mjs";
import { LEGACY_TZ, SOURCE } from "./import-owdb.mjs";

const one = (db, sql, ...args) => Object.values(db.prepare(sql).get(...args))[0];

export function verifyImport(oldDb, newDb, userId, tz = LEGACY_TZ) {
  const checks = [];
  const check = (name, expected, actual) =>
    checks.push({ name, ok: JSON.stringify(expected) === JSON.stringify(actual), expected, actual });
  const mine = `user_id = '${userId}' AND source = '${SOURCE}'`;
  const myMatches = `SELECT id FROM matches WHERE ${mine}`;

  check("matches", one(oldDb, "SELECT COUNT(*) FROM matches"), one(newDb, `SELECT COUNT(*) FROM matches WHERE ${mine}`));
  check("ow_matches", one(oldDb, "SELECT COUNT(*) FROM matches"), one(newDb, `SELECT COUNT(*) FROM ow_matches WHERE match_id IN (${myMatches})`));
  check("match_picks (me)", one(oldDb, "SELECT COUNT(*) FROM matches"), one(newDb, `SELECT COUNT(*) FROM match_picks WHERE slot = 'me' AND match_id IN (${myMatches})`));
  check("match_picks (map)", one(oldDb, "SELECT COUNT(*) FROM matches"), one(newDb, `SELECT COUNT(*) FROM match_picks WHERE slot = 'map' AND match_id IN (${myMatches})`));
  check("goals", one(oldDb, "SELECT COUNT(*) FROM practice_items"), one(newDb, `SELECT COUNT(*) FROM goals WHERE ${mine}`));
  check("cues from cards", one(oldDb, "SELECT COUNT(*) FROM cards"), one(newDb, `SELECT COUNT(*) FROM cues WHERE ${mine} AND state != 'library'`));
  check("cue_grades", one(oldDb, "SELECT COUNT(*) FROM card_reviews"), one(newDb, `SELECT COUNT(*) FROM cue_grades WHERE match_id IN (${myMatches})`));
  check("match_picks (enemy)", one(oldDb, "SELECT COUNT(*) FROM match_opponents"), one(newDb, `SELECT COUNT(*) FROM match_picks WHERE slot = 'enemy' AND match_id IN (${myMatches})`));
  check("goal_counts", one(oldDb, "SELECT COUNT(*) FROM matches WHERE focus_total IS NOT NULL"),
    one(newDb, `SELECT COUNT(*) FROM goal_counts r JOIN match_picks h ON h.id = r.pick_id WHERE r.kind = 'focus' AND h.match_id IN (${myMatches})`));

  // Per-goal totals, matched by title (titles are unique in ow-db).
  const oldTotals = oldDb.prepare(`SELECT p.title, SUM(m.focus_correct) AS correct, SUM(m.focus_total) AS total
    FROM matches m JOIN practice_items p ON p.id = m.focus_item_id WHERE m.focus_total IS NOT NULL
    GROUP BY p.title ORDER BY p.title`).all().map((r) => ({ ...r }));
  const newTotals = newDb.prepare(`SELECT g.title, SUM(r.correct) AS correct, SUM(r.total) AS total
    FROM goal_counts r JOIN goals g ON g.id = r.goal_id WHERE r.kind = 'focus' AND g.user_id = '${userId}' AND g.source = '${SOURCE}'
    GROUP BY g.title ORDER BY g.title`).all().map((r) => ({ ...r }));
  check("correct/total per goal", oldTotals, newTotals);

  // Games per play day, in the player's zone: catches any UTC day shift.
  const perDay = (dates) => Object.entries(dates.reduce((a, d) => ({ ...a, [d]: (a[d] ?? 0) + 1 }), {})).sort();
  check("games per play day",
    perDay(oldDb.prepare("SELECT played_on FROM matches").all().map((r) => r.played_on)),
    perDay(newDb.prepare(`SELECT played_at FROM matches WHERE ${mine}`).all().map((r) => localDate(Date.parse(r.played_at), tz))));

  check("cue grade gaps have no grade", 0, one(newDb, `SELECT COUNT(*) FROM cue_grade_gaps g JOIN cue_grades r
    ON r.cue_id = g.cue_id AND r.match_id = g.match_id WHERE g.match_id IN (${myMatches})`));
  // Reviewed only where Overlearn's rules hold: a lesson, and counts for the goal.
  check("reviewed legacy matches are complete", 0, one(newDb, `SELECT COUNT(*) FROM matches m WHERE m.user_id = '${userId}' AND m.source = '${SOURCE}'
    AND m.reviewed_at IS NOT NULL AND (NOT EXISTS (SELECT 1 FROM cues c WHERE c.made_in_match_id = m.id)
      OR EXISTS (SELECT 1 FROM match_picks mh LEFT JOIN goal_counts r ON r.pick_id = mh.id AND r.kind = 'focus'
        WHERE mh.slot = 'me' AND mh.match_id = m.id AND mh.goal_id IS NOT NULL AND COALESCE(r.total, 0) <= 0))`));
  check("foreign keys", 0, newDb.prepare("PRAGMA foreign_key_check").all().length);
  return checks;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { email: { type: "string" }, tz: { type: "string", default: LEGACY_TZ } } });
  const [oldPath, newPath] = positionals;
  if (!oldPath || !newPath || !values.email) {
    console.error("usage: node scripts/verify-owdb.mjs <owdb.sqlite> <overlearn.sqlite> --email <email>");
    process.exit(2);
  }
  const oldDb = new DatabaseSync(oldPath, { readOnly: true });
  const newDb = new DatabaseSync(newPath, { readOnly: true });
  const user = newDb.prepare("SELECT id FROM users WHERE email = ?").get(values.email);
  if (!user) { console.error(`no user with email ${values.email}`); process.exit(1); }
  const checks = verifyImport(oldDb, newDb, user.id, values.tz);
  for (const c of checks) console.log(`${c.ok ? "ok  " : "FAIL"} ${c.name}${c.ok ? "" : `: expected ${JSON.stringify(c.expected)}, got ${JSON.stringify(c.actual)}`}`);
  // Not a pass/fail check: games that owe a cue a grade, to grade in review.
  // It should equal the cue_grade_gaps count the import printed.
  const gaps = one(newDb, `SELECT COUNT(*) FROM cue_grade_gaps WHERE match_id IN
    (SELECT id FROM matches WHERE user_id = ? AND source = '${SOURCE}')`, user.id);
  console.log(`info cue grade gaps: ${gaps}`);
  process.exit(checks.every((c) => c.ok) ? 0 : 1);
}
