#!/usr/bin/env node
// Player-zero import: reads a local copy of ow-db (the old hayden.cool/ow
// tracker) and writes import.sql, a file of upserts into Overlearn owned by
// one user. It never talks to D1; wrangler applies the file. The plan and
// the field mapping: docs/plans/05-player-zero-import.md.
//
//   npx wrangler d1 export ow-db --remote --output=ow-data.sql
//   node scripts/load-dump.mjs ow-data.sql ow.sqlite
//   node scripts/import-owdb.mjs ow.sqlite --email you@example.com --name Hayden > import.sql
//   npx wrangler d1 execute overlearn-db --local --file=import.sql
//
// Full runbook, including verify, staging and prod: docs/plans/05-player-zero-import.md.
//
// Reruns are safe: every id is derived from the old row (stableUlid), and
// every statement is an upsert. History rows (matches and their children,
// cue grades) are refreshed from ow-db on each run; goals and cues are only
// inserted, never overwritten, because you keep editing them in Overlearn.
// Rows deleted from ow-db after a run are not deleted here; --replace starts
// over (only before you've used the imported goals and cues in Overlearn).
import { parseArgs } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { stableUlid } from "./lib/ulid.mts";
import { formatId, gameId, heroId, mapId, modeId, roleGroupId, slugify } from "./lib/ref.mjs";
import { guessLessons } from "./lib/guess-lessons.mjs";
import { isoUtc, localDate, zonedToUtc } from "./lib/time.mjs";
import { legacyPairs } from "./gen-reference-seed.mjs";
import { scheduleCard } from "../legacy/ow-tracker/src/ow/schedule.js";
import { readFileSync } from "node:fs";

// The old tracker logged dates in this zone (legacy src/ow/dates.js).
export const LEGACY_TZ = "America/New_York";
export const SOURCE = "owdb";

const RESULT = { W: "win", L: "loss", D: "draw" };
// Old card grades to cue grades. "again" (the lesson came up as new again)
// lapsed the card, as "missed" does in the new scheduler.
export const GRADE = { applied: "applied", partly: "late", missed: "missed", na: "not_seen", again: "missed" };
const IF_TEXT = { map: (t) => `On ${t}`, matchup: (t) => `Vs ${t}`, general: (hero) => `Playing ${hero}` };

const sec = (unix) => Number(unix) * 1000;
const blank = (s) => !String(s ?? "").trim();

// ---------- SQL text ----------

export function sqlValue(v) {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number" || typeof v === "bigint") return String(v);
  if (typeof v === "boolean") return v ? "1" : "0";
  return `'${String(v).replace(/'/g, "''")}'`;
}

// update: column names to refresh on conflict, or null for DO NOTHING.
function upsert(table, row, update, key = "id") {
  const cols = Object.keys(row);
  const head = `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map((c) => sqlValue(row[c])).join(", ")})`;
  if (!update) return `${head} ON CONFLICT DO NOTHING;`;
  return `${head} ON CONFLICT (${key}) DO UPDATE SET ${update.map((c) => `${c} = excluded.${c}`).join(", ")};`;
}

// ---------- the import ----------

// db: a node:sqlite DatabaseSync over ow-db. Returns { sql, report, userId }.
// report.errors non-empty means the SQL must not be applied.
export function buildImport(db, { email, name, tz = LEGACY_TZ, userId, replace = false, now = Date.now() } = {}) {
  if (!userId && (!email || !name)) throw new Error("need --email and --name, or --user-id for an existing user");
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const report = { counts: {}, flags: [], errors: [] };
  const count = (t) => (report.counts[t] = (report.counts[t] ?? 0) + 1);
  const out = [];
  const emit = (table, row, update, key) => { out.push(upsert(table, row, update, key)); count(table); };
  // Where a cue applies: one item_scope row per pick.
  const emitScope = (cueId, picks) => {
    for (const [slot, ref] of Object.entries(picks)) if (ref) emit("item_scope", { cue_id: cueId, slot, entity_id: ref, position: 0 }, null);
  };
  const stamp = isoUtc(now);
  const game = gameId(); // ow-db only ever held Overwatch 2

  // Reference lookups. New ids are computed from slugs, so check each old
  // name against the seeded list instead of reading the target database.
  const seed = readFileSync(new URL("../legacy/ow-tracker/migrations/ow/0002_seed_reference.sql", import.meta.url), "utf8");
  const seededHeroes = new Set(legacyPairs(seed, "heroes").map(([n]) => slugify(n)));
  const seededMaps = new Set(legacyPairs(seed, "maps").map(([n]) => slugify(n)));
  const heroes = all("SELECT id, name, role FROM heroes");
  const maps = all("SELECT id, name, mode_type FROM maps");
  const heroById = new Map(heroes.map((h) => [h.id, h]));
  const mapById = new Map(maps.map((m) => [m.id, m]));
  for (const h of heroes) if (!seededHeroes.has(slugify(h.name))) report.errors.push(`hero "${h.name}" is not in the Overlearn seed; add it in a migration first`);
  for (const m of maps) if (!seededMaps.has(slugify(m.name))) report.errors.push(`map "${m.name}" is not in the Overlearn seed; add it in a migration first`);
  const hero = (id) => heroId(heroById.get(id).name);
  const map = (id) => mapId(mapById.get(id).name);

  // Old games have a date, not a time. A game logged on the day it was
  // played keeps the moment it was logged; otherwise noon that day.
  const playedAt = (m) =>
    localDate(sec(m.created_at), tz) === m.played_on ? sec(m.created_at) : zonedToUtc(m.played_on, 12, tz);

  const matches = all("SELECT * FROM matches ORDER BY played_on, id");
  const firstMs = Math.min(...matches.map((m) => sec(m.created_at)), now);

  // ---- user ----
  if (!userId) {
    userId = stableUlid(firstMs, `${SOURCE}:user:${email.toLowerCase()}`);
    emit("users", { id: userId, email, display_name: name, tz }, null);
    // The new user's settings row is made by a trigger; the old tracker logged results.
    out.push(`UPDATE user_settings SET track_results = 1 WHERE user_id = ${sqlValue(userId)};`);
  }

  if (replace) {
    // Child rows cascade from matches and cues.
    out.unshift(
      `DELETE FROM matches WHERE user_id = ${sqlValue(userId)} AND source = '${SOURCE}';`,
      `DELETE FROM cues WHERE user_id = ${sqlValue(userId)} AND source = '${SOURCE}';`,
      `DELETE FROM goals WHERE user_id = ${sqlValue(userId)} AND source = '${SOURCE}';`,
    );
  }

  // ---- goals (practice_items) ----
  const goalId = (id) => stableUlid(0, `${SOURCE}:practice_items:${id}`);
  let position = 0;
  for (const i of all("SELECT * FROM practice_items ORDER BY id")) {
    emit("goals", {
      id: goalId(i.id), user_id: userId, game_id: game,
      title: i.title, success_text: i.success_def, failure_text: i.failure_def,
      target_pct: i.goal_pct, status: "live", position: ++position, source: SOURCE,
    }, null);
    // A hero or a role; no row = any hero.
    if (i.hero_id) emit("item_scope", { goal_id: goalId(i.id), slot: "me", entity_id: hero(i.hero_id), position: 0 }, null);
    else if (i.role) emit("item_scope", { goal_id: goalId(i.id), slot: "me", entity_id: roleGroupId(i.role), position: 0 }, null);
  }

  // ---- cues (cards) ----
  // Every card comes in as learning, with no due date. The old tracker
  // graduated a card after two days of "applied"; Overlearn needs three
  // "automatic" grades on separate days, a grade the old tracker never had,
  // so no card has met the bar yet. Old grades still come in as history.
  const cardId = (c) => stableUlid(sec(c.created_at), `${SOURCE}:cards:${c.id}`);
  const cards = all("SELECT * FROM cards ORDER BY id");
  const reviews = all(`SELECT r.*, m.played_on FROM card_reviews r JOIN matches m ON m.id = r.match_id
                       ORDER BY m.played_on, m.id`);
  const cueIdByCard = new Map();
  for (const c of cards) {
    const target = c.kind === "map" ? mapById.get(c.map_id).name
      : c.kind === "matchup" ? heroById.get(c.vs_hero_id).name : heroById.get(c.hero_id).name;
    const id = cardId(c);
    cueIdByCard.set(c.id, id);
    emit("cues", {
      id, user_id: userId, author_id: userId, game_id: game,
      if_text: IF_TEXT[c.kind](target), then_text: c.body.trim(),
      state: "learning",
      source: SOURCE, created_at: isoUtc(sec(c.created_at)),
    }, null);
    emitScope(id, { me: hero(c.hero_id), map: c.kind === "map" ? map(c.map_id) : null, enemy: c.kind === "matchup" ? hero(c.vs_hero_id) : null });
  }

  // A card written from a game is that game's lesson. The old tracker had
  // one per match, so the first map or matchup card wins (general ones never
  // counted).
  const lessonFor = new Map();
  for (const c of cards) {
    if (c.source_match_id === null || c.kind === "general" || lessonFor.has(c.source_match_id)) continue;
    lessonFor.set(c.source_match_id, c);
  }

  // ---- matches and their children ----
  const matchId = (m) => stableUlid(sec(m.created_at), `${SOURCE}:matches:${m.id}`);
  const matchIds = new Map();
  const opponents = all("SELECT * FROM match_opponents ORDER BY match_id, hero_id");
  for (const m of matches) {
    const id = matchId(m);
    const ms = sec(m.created_at);
    matchIds.set(m.id, id);
    const counted = m.focus_total !== null;
    let legacyNote = blank(m.note) ? null : m.note;
    if (!counted && !blank(m.focus_note)) {
      legacyNote = [legacyNote, `Focus note: ${m.focus_note}`].filter(Boolean).join("\n\n");
      report.flags.push(`match ${m.id} (${m.played_on}): focus note without counts kept in legacy_note`);
    }
    if (m.focus_item_id !== null && !counted) report.flags.push(`match ${m.id} (${m.played_on}): focus chosen but never counted; no goal_counts row`);
    // Reviewed by Overlearn's rules when the game has its counts and a lesson:
    // the time the lesson card was written is when the review happened. Owed
    // cue grades (cue_grade_gaps) still keep it in the queue.
    const lessonCard = lessonFor.get(m.id);
    const reviewedAt = lessonCard && (m.focus_item_id === null || m.focus_total > 0) ? isoUtc(sec(lessonCard.created_at)) : null;

    emit("matches", {
      id, user_id: userId, game_id: game, played_at: isoUtc(playedAt(m)),
      result: RESULT[m.result] ?? null,
      legacy_note: legacyNote, source: SOURCE, reviewed_at: reviewedAt,
      created_at: isoUtc(ms), updated_at: stamp,
    }, ["played_at", "result", "legacy_note", "updated_at"]);
    emit("ow_matches", {
      match_id: id, mode_id: modeId(mapById.get(m.map_id).mode_type),
      format_id: m.format ? formatId(m.format) : null, competitive: m.competitive, stack_size: m.stack_size,
    }, ["mode_id", "format_id", "competitive", "stack_size"], "match_id");
    // The map is a pick (id 'map-<match id>', the one migration 0077 gave games imported before it).
    emit("match_picks", { id: `map-${id}`, match_id: id, slot: "map", entity_id: map(m.map_id), ordinal: 0 }, ["entity_id"]);

    // Same id the hero row had before match_picks, so a re-run finds it.
    const mhId = stableUlid(ms, `${SOURCE}:match_heroes:${m.id}`);
    emit("match_picks", {
      id: mhId, match_id: id, slot: "me", entity_id: hero(m.main_hero_id),
      goal_id: m.focus_item_id === null ? null : goalId(m.focus_item_id), ordinal: 0,
    }, ["entity_id", "goal_id"]);

    if (counted) {
      // Keeps the old table's name in the id, so a re-run finds the rows an
      // earlier import wrote into goal_results and moved to goal_counts.
      emit("goal_counts", {
        id: stableUlid(ms, `${SOURCE}:goal_results:${m.id}`), match_id: id, pick_id: mhId, kind: "focus",
        goal_id: goalId(m.focus_item_id), correct: m.focus_correct, total: m.focus_total,
        note: blank(m.focus_note) ? null : m.focus_note,
      }, ["goal_id", "correct", "total", "note"]);
    }
  }

  const enemyOrdinal = new Map();
  for (const o of opponents) {
    const ordinal = enemyOrdinal.get(o.match_id) ?? 0;
    enemyOrdinal.set(o.match_id, ordinal + 1);
    emit("match_picks", {
      id: stableUlid(0, `${SOURCE}:match_opponents:${o.match_id}:${o.hero_id}`),
      match_id: matchIds.get(o.match_id), slot: "enemy", entity_id: hero(o.hero_id), ordinal,
    }, ["entity_id"]);
  }

  // ---- cue grades and lessons ----
  for (const r of reviews) {
    emit("cue_grades", {
      id: stableUlid(sec(r.created_at), `${SOURCE}:card_reviews:${r.card_id}:${r.match_id}`),
      cue_id: cueIdByCard.get(r.card_id), match_id: matchIds.get(r.match_id),
      grade: GRADE[r.grade], graded_at: isoUtc(sec(r.created_at)),
    }, ["grade", "graded_at"]);
  }

  // ---- cue grade gaps ----
  // A learning cue surfaces in every game its scope matches, so each game
  // played after a card was written, with the card's hero and (for map and
  // matchup cards) its map or enemy, owes that cue a grade. Where ow-db has
  // none, record the gap and the old card's status in that game: "scheduled"
  // means the old tracker had graduated it and only offered "again".
  const opponentsOf = new Map();
  for (const o of opponents) opponentsOf.set(o.match_id, [...(opponentsOf.get(o.match_id) ?? []), o.hero_id]);
  const graded = new Set(reviews.map((r) => `${r.card_id}:${r.match_id}`));
  const order = new Map(matches.map((m, i) => [m.id, i]));
  for (const c of cards) {
    const cardReviews = reviews.filter((r) => r.card_id === c.id);
    for (const m of matches) {
      if (m.id === c.source_match_id || m.main_hero_id !== c.hero_id) continue;
      if (playedAt(m) <= sec(c.created_at) || graded.has(`${c.id}:${m.id}`)) continue;
      if (c.kind === "map" && m.map_id !== c.map_id) continue;
      if (c.kind === "matchup" && !(opponentsOf.get(m.id) ?? []).includes(c.vs_hero_id)) continue;
      const before = cardReviews.filter((r) => order.get(r.match_id) < order.get(m.id));
      emit("cue_grade_gaps", {
        cue_id: cueIdByCard.get(c.id), match_id: matchIds.get(m.id),
        old_status: scheduleCard(before, m.played_on).status,
      }, null);
    }
  }
  if (report.counts.cue_grade_gaps) {
    report.flags.push(`${report.counts.cue_grade_gaps} imported games are missing a cue grade (see cue_grade_gaps)`);
  }

  for (const [mid, c] of lessonFor) {
    out.push(`UPDATE cues SET made_in_match_id = ${sqlValue(matchIds.get(mid))} WHERE id = ${sqlValue(cueIdByCard.get(c.id))};`);
    count("cue made_in_match_id");
  }

  // ---- suggested cues from notes never turned into cards ----
  const ctx = { heroes, maps };
  for (const m of matches) {
    if (blank(m.note) || m.note_reviewed_at !== null) continue;
    guessLessons(m.note, ctx).forEach((l, i) => {
      const mapRow = l.about === "general" ? null : maps.find((x) => x.name === l.about);
      const vs = l.about.startsWith("vs ") ? heroes.find((h) => `vs ${h.name}` === l.about) : null;
      const kind = mapRow ? "map" : vs ? "matchup" : "general";
      const heroName = heroById.get(m.main_hero_id).name;
      const cueId = stableUlid(sec(m.created_at), `${SOURCE}:note:${m.id}:${i}`);
      emit("cues", {
        id: cueId,
        user_id: userId, author_id: userId, game_id: game,
        if_text: IF_TEXT[kind](mapRow?.name ?? vs?.name ?? heroName), then_text: l.body,
        state: "library", source: SOURCE, created_at: isoUtc(sec(m.created_at)),
      }, null);
      emitScope(cueId, { me: hero(m.main_hero_id), map: mapRow ? mapId(mapRow.name) : null, enemy: vs ? heroId(vs.name) : null });
      report.counts.suggested_cues = (report.counts.suggested_cues ?? 0) + 1;
    });
  }

  const header = [
    `-- Player-zero import from ow-db, generated ${stamp} by scripts/import-owdb.mjs.`,
    `-- User ${userId}. Safe to apply more than once. No BEGIN/COMMIT: D1 rejects them.`,
    "",
  ];
  return { sql: header.concat(out).join("\n") + "\n", report, userId };
}

// ---------- CLI ----------

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      email: { type: "string" }, name: { type: "string" },
      tz: { type: "string", default: LEGACY_TZ }, "user-id": { type: "string" },
      replace: { type: "boolean", default: false },
    },
  });
  const [dbPath] = positionals;
  if (!dbPath) {
    console.error("usage: node scripts/import-owdb.mjs <owdb.sqlite> --email <email> --name <name> [--tz <zone>] [--user-id <id>] [--replace] > import.sql");
    process.exit(2);
  }
  const db = new DatabaseSync(dbPath, { readOnly: true });
  const { sql, report, userId } = buildImport(db, {
    email: values.email, name: values.name, tz: values.tz,
    userId: values["user-id"], replace: values.replace,
  });
  console.error(`user ${userId}`);
  for (const [t, n] of Object.entries(report.counts)) console.error(`  ${t.padEnd(16)} ${n}`);
  for (const f of report.flags) console.error(`flag: ${f}`);
  for (const e of report.errors) console.error(`error: ${e}`);
  if (report.errors.length) process.exit(1);
  process.stdout.write(sql);
}
