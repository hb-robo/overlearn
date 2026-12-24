// End to end: a fixture ow-db built from the real legacy migrations, imported
// into a database built from Overlearn's migrations, applied twice.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { buildImport } from "../scripts/import-owdb.mjs";
import { verifyImport } from "../scripts/verify-owdb.mjs";
import { heroId, mapId, roleGroupId } from "../scripts/lib/ref.mjs";

function migrate(dirUrl) {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  for (const f of readdirSync(dirUrl).filter((f) => f.endsWith(".sql")).sort()) {
    db.exec("BEGIN"); // one transaction per file, as D1 applies them
    db.exec(readFileSync(new URL(f, dirUrl), "utf8"));
    db.exec("COMMIT");
  }
  return db;
}

const unix = (iso) => Date.parse(iso) / 1000;

function fixture() {
  const db = migrate(new URL("../legacy/ow-tracker/migrations/ow/", import.meta.url));
  const id = (table, name) => db.prepare(`SELECT id FROM ${table} WHERE name = ?`).get(name).id;
  const [wuyang, orisa, kiriko] = ["Wuyang", "Orisa", "Kiriko"].map((n) => id("heroes", n));
  const [numbani, ilios, busan] = ["Numbani", "Ilios", "Busan"].map((n) => id("maps", n));
  db.exec(`
    INSERT INTO practice_items (id, title, hero_id, role, direction, goal_pct) VALUES
      (1, 'Don''t wave into crowds at full HP.', ${wuyang}, NULL, 'decrease', 80),
      (2, 'Path to HG/cover each fight.', NULL, 'Support', 'increase', 70),
      (3, 'Check the minimap.', NULL, NULL, 'increase', 60);
  `);
  const ins = db.prepare(`INSERT INTO matches (id, played_on, map_id, format, competitive, stack_size, main_hero_id, result,
    note, focus_item_id, focus_correct, focus_total, focus_note, note_reviewed_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const csvImport = unix("2026-11-21T03:00:00Z"); // all sheet games share one import time
  // 1-2: sheet games (logged later), 3: logged the same evening, 4: focus chosen not counted,
  // 5: before clocks fall back (EDT).
  ins.run(1, "2026-11-10", numbani, "5v5_role", 1, 1, wuyang, null, "Numbani: hold high ground\nOrisa: don't wave into her", 1, 177, 245, "good day", null, csvImport);
  ins.run(2, "2026-11-12", ilios, "6v6_open", 1, 2, kiriko, "W", "random thought", 2, 5, 8, null, unix("2026-11-21T03:00:00Z"), csvImport);
  ins.run(3, "2026-11-25", busan, "5v5_role", 0, 1, wuyang, "L", null, 1, 9, 10, null, null, unix("2026-11-26T02:30:00Z"));
  ins.run(4, "2026-11-26", busan, "5v5_role", 1, 1, orisa, "D", null, 3, null, null, null, null, unix("2026-11-27T01:00:00Z"));
  ins.run(5, "2026-10-31", ilios, "5v5_role", 1, 1, kiriko, null, null, null, null, null, null, null, csvImport);
  // 6: Wuyang on Busan vs Orisa after both Wuyang cards exist, with no grades.
  ins.run(6, "2026-11-28", busan, "5v5_role", 1, 1, wuyang, "W", null, null, null, null, null, null, unix("2026-11-29T01:00:00Z"));
  db.exec(`
    INSERT INTO match_opponents (match_id, hero_id) VALUES (3, ${orisa}), (3, ${kiriko}), (4, ${wuyang}), (6, ${orisa});
    INSERT INTO cards (id, kind, hero_id, map_id, vs_hero_id, body, source_match_id, created_at) VALUES
      (1, 'map', ${wuyang}, ${busan}, NULL, 'Play the left flank', 3, ${unix("2026-11-26T02:31:00Z")}),
      (2, 'matchup', ${wuyang}, NULL, ${orisa}, 'Wait out javelin', 3, ${unix("2026-11-26T02:32:00Z")}),
      (3, 'general', ${kiriko}, NULL, NULL, 'Breathe between fights', 2, ${unix("2026-11-22T00:00:00Z")});
    INSERT INTO card_reviews (card_id, match_id, grade, created_at) VALUES
      (1, 3, 'applied', ${unix("2026-11-26T02:33:00Z")}),
      (1, 4, 'applied', ${unix("2026-11-27T01:01:00Z")}),
      (2, 4, 'again', ${unix("2026-11-27T01:02:00Z")}),
      (3, 2, 'na', ${unix("2026-11-22T00:01:00Z")});
  `);
  return db;
}

const opts = { email: "zero@example.com", name: "Player Zero", now: Date.parse("2026-12-04T05:00:00Z") };

test("import applies, verifies, and is idempotent", () => {
  const old = fixture();
  const { sql, report, userId } = buildImport(old, opts);
  assert.deepEqual(report.errors, []);
  const db = migrate(new URL("../migrations/", import.meta.url));
  db.exec(sql);

  const failed = verifyImport(old, db, userId).filter((c) => !c.ok);
  assert.deepEqual(failed, []);

  const tables = ["users", "goals", "cues", "matches", "ow_matches", "match_picks", "goal_counts", "cue_grades", "cue_grade_gaps"];
  const counts = () => Object.fromEntries(tables.map((t) => [t, db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n]));
  const before = counts();
  db.exec(sql);
  db.exec(buildImport(old, opts).sql);
  assert.deepEqual(counts(), before);
});

test("field mapping", () => {
  const old = fixture();
  const { sql, userId } = buildImport(old, opts);
  const db = migrate(new URL("../migrations/", import.meta.url));
  db.exec(sql);
  const get = (q, ...a) => ({ ...db.prepare(q).get(...a) });
  const all = (q, ...a) => db.prepare(q).all(...a).map((r) => ({ ...r }));

  assert.equal(get("SELECT track_results FROM user_settings WHERE user_id = ?", userId).track_results, 1);

  // Scopes: hero, role group, all.
  assert.deepEqual(all("SELECT s.entity_id FROM goals g LEFT JOIN item_scope s ON s.goal_id = g.id ORDER BY g.title"), [
    { entity_id: null },
    { entity_id: heroId("Wuyang") },
    { entity_id: roleGroupId("Support") },
  ]);

  // played_at: sheet games at noon New York (EST = UTC-5), same-day logs keep their time.
  const played = Object.fromEntries(all("SELECT legacy_note, played_at, result, f.slug AS format, competitive, stack_size FROM ow_match_log LEFT JOIN game_formats f ON f.id = format_id ORDER BY played_at").map((m) => [m.played_at, m]));
  assert.ok(played["2026-11-10T17:00:00Z"], "noon EST");
  assert.ok(played["2026-10-31T16:00:00Z"], "noon EDT (UTC-4)");
  assert.ok(played["2026-11-26T02:30:00Z"], "logged the same evening");
  assert.equal(played["2026-11-12T17:00:00Z"].result, "win");
  assert.equal(played["2026-11-12T17:00:00Z"].format, "6v6_open");
  assert.equal(played["2026-11-12T17:00:00Z"].stack_size, 2);
  assert.equal(played["2026-11-26T02:30:00Z"].competitive, 0);

  // Counted focus -> goal_counts; uncounted focus -> goal on match_heroes only.
  assert.equal(get("SELECT COUNT(*) AS n FROM goal_counts").n, 3);
  assert.equal(get("SELECT COUNT(*) AS n FROM match_heroes WHERE goal_id IS NOT NULL").n, 4);
  assert.equal(get("SELECT note FROM goal_counts WHERE correct = 177").note, "good day");

  // Cards: all learning, even one the old tracker graduated (applied on two play days).
  const busan = get("SELECT * FROM cues WHERE then_text = 'Play the left flank'");
  assert.equal(busan.state, "learning");
  assert.equal(busan.if_text, "On Busan");
  assert.equal(get("SELECT ref_id FROM item_scope WHERE cue_id = ? AND slot = 'map'", busan.id).ref_id, mapId("Busan"));
  assert.equal(busan.due_at, null);
  assert.equal(busan.interval_days, 1);
  const orisa = get("SELECT * FROM cues WHERE then_text = 'Wait out javelin'");
  assert.equal(orisa.state, "learning");
  assert.equal(get("SELECT ref_id FROM item_scope WHERE cue_id = ? AND slot = 'enemy'", orisa.id).ref_id, heroId("Orisa"));
  assert.equal(get("SELECT if_text FROM cues WHERE then_text = 'Breathe between fights'").if_text, "Playing Kiriko");

  // Gaps: game 6 matches both Wuyang cards and has no grades. The Busan card
  // was graduated then (scheduled); the Orisa one had lapsed back to learning.
  // Their own source game (3) and other heroes' games (4, Orisa) owe nothing.
  assert.deepEqual(all(`SELECT c.then_text, m.played_at, g.old_status FROM cue_grade_gaps g
    JOIN cues c ON c.id = g.cue_id JOIN matches m ON m.id = g.match_id ORDER BY c.then_text`), [
    { then_text: "Play the left flank", played_at: "2026-11-29T01:00:00Z", old_status: "scheduled" },
    { then_text: "Wait out javelin", played_at: "2026-11-29T01:00:00Z", old_status: "learning" },
  ]);

  // Grades: again -> missed, na -> not_seen.
  assert.deepEqual(all("SELECT grade FROM cue_grades ORDER BY graded_at").map((r) => r.grade), ["not_seen", "applied", "applied", "missed"]);

  // One lesson for match 3 (first map/matchup card); none for the general card's game.
  assert.deepEqual(all("SELECT c.then_text FROM cues c WHERE c.made_in_match_id IS NOT NULL").map((r) => r.then_text), ["Play the left flank"]);

  // Unreviewed note -> suggested cues; the reviewed note (match 2) gets none.
  assert.deepEqual(all("SELECT if_text, then_text FROM cues WHERE state = 'library' ORDER BY if_text"), [
    { if_text: "On Numbani", then_text: "hold high ground" },
    { if_text: "Vs Orisa", then_text: "don't wave into her" },
  ]);
  assert.equal(get("SELECT COUNT(*) AS n FROM matches WHERE legacy_note IS NOT NULL").n, 2);
});

// A game with its counts and a lesson is reviewed, as of when the lesson card
// was written. Everything else stays in the review queue.
test("complete imported games count as reviewed", () => {
  const old = fixture();
  const { sql } = buildImport(old, opts);
  const db = migrate(new URL("../migrations/", import.meta.url));
  db.exec(sql);
  const reviewed = () => db.prepare("SELECT played_at, reviewed_at FROM matches WHERE reviewed_at IS NOT NULL").all().map((r) => ({ ...r }));
  assert.deepEqual(reviewed(), [{ played_at: "2026-11-26T02:30:00Z", reviewed_at: "2026-11-26T02:31:00Z" }]);

  // Migration 0022 does the same for games imported before the importer did.
  // (0022 was written against goal_results; point it at where the counts live now.)
  const backfill = readFileSync(new URL("../migrations/0022_reviewed_imports.sql", import.meta.url), "utf8")
    .replace("LEFT JOIN goal_results r ON r.match_hero_id = mh.id", "LEFT JOIN goal_counts r ON r.pick_id = mh.id AND r.kind = 'focus'")
    // ...and the lesson is the cue the game made.
    .replace(/COALESCE\(c\.created_at, g\.created_at, l\.created_at\) FROM lessons l[\s\S]*?WHERE l\.match_id = matches\.id/, "MIN(c.created_at) FROM cues c WHERE c.made_in_match_id = matches.id")
    .replace("EXISTS (SELECT 1 FROM lessons l WHERE l.match_id = matches.id)", "EXISTS (SELECT 1 FROM cues c WHERE c.made_in_match_id = matches.id)");
  db.exec("UPDATE matches SET reviewed_at = NULL");
  db.exec(backfill);
  assert.deepEqual(reviewed(), [{ played_at: "2026-11-26T02:30:00Z", reviewed_at: "2026-11-26T02:31:00Z" }]);

  // Without its goal counts, the same game still owes a review.
  db.exec("UPDATE matches SET reviewed_at = NULL; DELETE FROM goal_counts WHERE correct = 9");
  db.exec(backfill);
  assert.deepEqual(reviewed(), []);
});

test("unknown hero is an error, not a guess", () => {
  const old = fixture();
  old.exec("INSERT INTO heroes (name, role) VALUES ('Nobody', 'Tank')");
  assert.match(buildImport(old, opts).report.errors.join(), /Nobody/);
});

test("--replace clears imported rows first", () => {
  const old = fixture();
  const db = migrate(new URL("../migrations/", import.meta.url));
  db.exec(buildImport(old, opts).sql);
  old.exec("DELETE FROM match_opponents WHERE match_id = 4");
  db.exec(buildImport(old, { ...opts, replace: true }).sql);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM match_others").get().n, 3);
});
