// Which fact fields an admin set by hand (ow_fact_edits, migration 0083). The
// automatic refreshes (OverFast kit sync, rank images, season starts) write
// through keepEdited(), so a hand edit survives them.

// SQL for "the new value, unless this field was edited by hand". row: the
// row's id as SQL text (default <table>.id). In an upsert, `excluded` is the
// refreshed row; in an UPDATE, pass it the new value as `fresh`.
export function keepEdited(table, col, { fresh = `excluded.${col}`, row = `${table}.id` } = {}) {
  return `CASE WHEN EXISTS (SELECT 1 FROM ow_fact_edits e WHERE e.table_name = '${table}' AND e.row_id = ${row} AND e.field = '${col}') THEN ${table}.${col} ELSE ${fresh} END`;
}

// ---- the admin fact screens (src/pages/facts.js) -----------------------
//
// One declarative entry per fact table: which columns show, which an admin can
// change, and which a refresh also writes (sync: true; those are remembered
// in ow_fact_edits when edited). Rows never get deleted from here: games, cues
// and patches point at them.
import { ulid } from "../lib/ulid.js";
import { nowIso } from "../lib/time.js";
import { slugOf } from "./ow-kit.js";

const ADD_ROWS = 2;
export { ADD_ROWS };

const GAME = "game_id = ?1";
const HERO = "hero_id IN (SELECT id FROM ow_heroes WHERE game_id = ?1)";
const SUBROLE = "role_id IN (SELECT id FROM ow_roles WHERE game_id = ?1)";
// Column types: ro (shown only), text, long (textarea), url, datetime, int, select.
export const FACTS = {
  seasons: {
    title: "Seasons", table: "ow_seasons", scope: GAME, order: "seq DESC",
    intro: "A season starts with its \"Season N\" patch (the watcher moves the start when that patch moves). Set a start by hand and the watcher leaves it alone. Pre-2026 seasons are era \"ow2\"; 2026 and later are named by the year.",
    cols: [
      { k: "era", label: "Era", type: "ro" }, { k: "number", label: "No.", type: "ro" }, { k: "seq", label: "Running no.", type: "ro" },
      { k: "name", label: "Name", type: "text", max: 60, nullable: true },
      { k: "starts_at", label: "Starts", type: "datetime", sync: true },
    ],
    add: { cols: [{ k: "era", label: "Era", type: "text", max: 12 }, { k: "number", label: "No.", type: "int", min: 1, max: 99 }, { k: "name", label: "Name", type: "text", max: 60, nullable: true }, { k: "starts_at", label: "Starts", type: "datetime" }],
      insert: (db, gameId, v) => db.prepare("INSERT INTO ow_seasons (id, game_id, era, number, seq, name, starts_at) VALUES (?1, ?2, ?3, ?4, (SELECT COALESCE(MAX(seq), 0) + 1 FROM ow_seasons WHERE game_id = ?2), ?5, ?6)").bind(ulid(), gameId, v.era, v.number, v.name, v.starts_at) },
  },
  ranks: {
    title: "Ranks", table: "ow_ranks", scope: GAME, order: "ordinal",
    intro: "The eight ranks, lowest first, with the image the rank is drawn with. Images refresh from players' profiles; an image you set by hand is kept.",
    cols: [{ k: "slug", label: "Short name", type: "ro" }, { k: "ordinal", label: "Order", type: "ro" }, { k: "name", label: "Name", type: "text", max: 30 }, { k: "icon_url", label: "Image", type: "url", nullable: true, sync: true }],
  },
  "rank-divisions": {
    title: "Rank divisions", table: "ow_rank_divisions", scope: GAME, order: "division", idExpr: "CAST(division AS TEXT)",
    intro: "Divisions 1 to 5 within a rank, each with one image. Images refresh from players' profiles; an image you set by hand is kept.",
    cols: [{ k: "division", label: "Division", type: "ro" }, { k: "icon_url", label: "Image", type: "url", nullable: true, sync: true }],
  },
  situations: {
    title: "Sides and swaps", table: "ow_situations", scope: GAME, order: "ordinal",
    intro: "Attack, Defense and OT: game-wide, offered on Escort and Hybrid maps. OT is the hero swap in round clutch time, not match overtime.",
    cols: [{ k: "slug", label: "Short name", type: "ro" }, { k: "kind", label: "Kind", type: "ro" }, { k: "name", label: "Name", type: "text", max: 20 }],
  },
  roles: {
    title: "Roles", table: "ow_roles", scope: GAME, order: "name",
    intro: "Tank, Damage and Support. Heroes are moved between roles on the heroes editor.",
    cols: [{ k: "slug", label: "Short name", type: "ro" }, { k: "name", label: "Name", type: "text", max: 30 }],
  },
  subroles: {
    title: "Sub-roles", table: "ow_subroles", scope: SUBROLE, order: "role_id, name",
    intro: "Blizzard's sub-roles. They describe heroes (they are not hero groups).",
    cols: [{ k: "role_id", label: "Role", type: "ro", show: (r, env) => env.roles.get(r.role_id) }, { k: "slug", label: "Short name", type: "ro" }, { k: "name", label: "Name", type: "text", max: 30 }],
  },
  "hero-roles": {
    title: "Hero sub-roles", table: "ow_hero_roles", scope: HERO, order: "hero_id", idExpr: "hero_id", latest: true,
    intro: "Each hero's current sub-role. The role itself is changed on the heroes editor; a role change starts a new role history row.",
    cols: [{ k: "hero_id", label: "Hero", type: "ro", show: (r, env) => env.heroes.get(r.hero_id) }, { k: "role_id", label: "Role", type: "ro", show: (r, env) => env.roles.get(r.role_id) },
      { k: "subrole_id", label: "Sub-role", type: "select", nullable: true, options: (r, env) => env.subroles.filter((s) => s.role_id === r.role_id).map((s) => [s.id, s.name]) }],
  },
  formats: {
    title: "Queue formats", table: "ow_game_formats", scope: GAME, order: "team_size, name",
    intro: "Team size and queue drive the summary filters. New formats are added on the modes editor.",
    cols: [{ k: "slug", label: "Short name", type: "ro" }, { k: "name", label: "Name", type: "text", max: 40 }, { k: "team_size", label: "Team size", type: "int", min: 1, max: 12 }, { k: "queue", label: "Queue", type: "select", nullable: true, options: () => [["role", "role"], ["open", "open"]] }],
  },
  abilities: {
    title: "Abilities", table: "ow_abilities", scope: HERO, order: "slot, name", byHero: true,
    intro: "Each hero's abilities, refreshed from the game's art source after patches. Fields you edit by hand are kept through refreshes; tick \"use synced\" to hand one back.",
    cols: [
      { k: "name", label: "Name", type: "text", max: 60 }, { k: "slot", label: "Slot", type: "text", max: 20, nullable: true },
      { k: "description", label: "Description", type: "long", max: 1200, nullable: true, sync: true }, { k: "icon_url", label: "Icon", type: "url", nullable: true, sync: true },
      { k: "valid_from", label: "From", type: "datetime" }, { k: "valid_until", label: "Until", type: "datetime", nullable: true },
    ],
    add: { cols: [{ k: "name", label: "Name", type: "text", max: 60 }, { k: "slot", label: "Slot", type: "text", max: 20, nullable: true }, { k: "description", label: "Description", type: "long", max: 1200, nullable: true }, { k: "icon_url", label: "Icon", type: "url", nullable: true }],
      insert: (db, gameId, v, hero) => db.prepare("INSERT INTO ow_abilities (id, hero_id, slug, name, slot, description, icon_url, valid_from, first_seen_at, last_seen_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?8)").bind(ulid(), hero, slugOf(v.name), v.name, v.slot, v.description, v.icon_url, nowIso()),
      slug: (v) => slugOf(v.name) },
  },
  perks: {
    title: "Perks", table: "ow_perks", scope: HERO, order: "tier, name", byHero: true,
    intro: "Each hero's minor and major perks, refreshed from the game's art source after patches. Fields you edit by hand are kept through refreshes; tick \"use synced\" to hand one back.",
    cols: [
      { k: "name", label: "Name", type: "text", max: 60 }, { k: "tier", label: "Tier", type: "select", options: () => [["minor", "minor"], ["major", "major"]], sync: true },
      { k: "description", label: "Description", type: "long", max: 1200, nullable: true, sync: true }, { k: "icon_url", label: "Icon", type: "url", nullable: true, sync: true },
      { k: "valid_from", label: "From", type: "datetime" }, { k: "valid_until", label: "Until", type: "datetime", nullable: true },
    ],
    add: { cols: [{ k: "name", label: "Name", type: "text", max: 60 }, { k: "tier", label: "Tier", type: "select", options: () => [["minor", "minor"], ["major", "major"]] }, { k: "description", label: "Description", type: "long", max: 1200, nullable: true }, { k: "icon_url", label: "Icon", type: "url", nullable: true }],
      insert: (db, gameId, v, hero) => db.prepare("INSERT INTO ow_perks (id, hero_id, slug, name, tier, description, icon_url, valid_from, first_seen_at, last_seen_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?8)").bind(ulid(), hero, slugOf(v.name), v.name, v.tier, v.description, v.icon_url, nowIso()),
      slug: (v) => slugOf(v.name) },
  },
};

// Lists the pages need around a table: role names, hero names, sub-roles.
export async function factEnv(db, gameId) {
  const [roles, heroes, subroles] = await db.batch([
    db.prepare("SELECT id, name FROM ow_roles WHERE game_id = ?").bind(gameId),
    db.prepare("SELECT id, name, slug FROM ow_heroes WHERE game_id = ? ORDER BY name").bind(gameId),
    db.prepare("SELECT id, role_id, name FROM ow_subroles WHERE role_id IN (SELECT id FROM ow_roles WHERE game_id = ?)").bind(gameId),
  ]);
  return { roles: new Map(roles.results.map((r) => [r.id, r.name])), heroes: new Map(heroes.results.map((h) => [h.id, h.name])), heroList: heroes.results, subroles: subroles.results };
}

const LATEST = " AND valid_from = (SELECT MAX(x.valid_from) FROM ow_hero_roles x WHERE x.hero_id = ow_hero_roles.hero_id)";
// Rows of a fact table (scoped to the game, and to one hero for the kit), each
// with _id and _locked (the fields edited by hand).
export async function loadFacts(db, def, gameId, heroId = null) {
  const idExpr = def.idExpr ?? "id";
  const extra = def.byHero && heroId ? " AND hero_id = ?2" : "";
  const sql = `SELECT *, ${idExpr} AS _id FROM ${def.table} WHERE ${def.scope}${extra}${def.latest ? LATEST : ""} ORDER BY ${def.order}`;
  const { results } = await db.prepare(sql).bind(...(extra ? [gameId, heroId] : [gameId])).all();
  const syncs = def.cols.filter((c) => c.sync).length;
  if (syncs && results.length) {
    const { results: locks } = await db.prepare("SELECT row_id, field FROM ow_fact_edits WHERE table_name = ?").bind(def.table).all();
    const by = new Map();
    for (const l of locks) by.set(l.row_id, [...(by.get(l.row_id) ?? []), l.field]);
    for (const r of results) r._locked = by.get(r._id) ?? [];
  } else for (const r of results) r._locked = [];
  return results;
}

// A posted value for a column: { value } or { error }. Empty means null when allowed.
export function cleanFact(col, raw, row, env, tz, fromLocal) {
  const s = String(raw ?? "").trim();
  if (!s) return col.nullable ? { value: null } : { error: `${col.label} can't be empty.` };
  if (col.type === "text" || col.type === "long") return s.length > col.max ? { error: `${col.label}: keep it under ${col.max} characters.` } : { value: s };
  if (col.type === "url") return /^https:\/\/[^\s]{3,480}$/.test(s) ? { value: s } : { error: `${col.label}: use a full https:// link.` };
  if (col.type === "int") {
    const n = Number(s);
    return Number.isInteger(n) && n >= (col.min ?? 0) && n <= (col.max ?? 1e9) ? { value: n } : { error: `${col.label}: a whole number from ${col.min ?? 0} to ${col.max}.` };
  }
  if (col.type === "datetime") {
    const iso = fromLocal(s, tz);
    return iso ? { value: iso } : { error: `${col.label}: give a date and time.` };
  }
  if (col.type === "select") return col.options(row, env).some(([v]) => v === s) ? { value: s } : { error: `${col.label}: pick one of the choices.` };
  return { error: "Unknown field." };
}

// Saves a posted page. Returns { errors } (nothing saved) or {}. Editing a
// refreshed (sync) field remembers it in ow_fact_edits so refreshes skip it;
// "use synced" forgets it. New abilities and perks keep their filled
// refreshed fields too, since the same name would otherwise be overwritten.
export async function saveFacts(db, def, { gameId, userId, form, env, tz, fromLocal, heroId = null }) {
  const rows = await loadFacts(db, def, gameId, heroId);
  const idExpr = def.idExpr ?? "id";
  const errors = [];
  const stmts = [];
  const same = (a, b) => (a ?? null) === (b ?? null);
  for (const row of rows) {
    const set = [];
    const args = [];
    for (const col of def.cols) {
      if (col.type === "ro") continue;
      if (col.sync && form.get(`rs_${col.k}_${row._id}`)) {
        stmts.push(db.prepare("DELETE FROM ow_fact_edits WHERE table_name = ? AND row_id = ? AND field = ?").bind(def.table, row._id, col.k));
        continue;
      }
      if (!form.has(`${col.k}_${row._id}`)) continue;
      const posted = form.get(`${col.k}_${row._id}`);
      const r = cleanFact(col, posted, row, env, tz, fromLocal);
      if (r.error) { errors.push(`${row.name ?? row._id}: ${r.error}`); continue; }
      if (same(r.value, row[col.k])) continue;
      set.push(`${col.k} = ?${args.length + 3}`);
      args.push(r.value);
      if (col.sync) stmts.push(db.prepare("INSERT OR REPLACE INTO ow_fact_edits (table_name, row_id, field, edited_by, edited_at) VALUES (?, ?, ?, ?, ?)").bind(def.table, row._id, col.k, userId, nowIso()));
    }
    if (set.length) stmts.push(db.prepare(`UPDATE ${def.table} SET ${set.join(", ")} WHERE ${idExpr} = ?2 AND ${def.scope}${def.latest ? LATEST : ""}`).bind(gameId, row._id, ...args));
  }
  if (def.add) {
    for (let i = 0; i < ADD_ROWS; i++) {
      const filled = def.add.cols.filter((c) => String(form.get(`new_${c.k}_${i}`) ?? "").trim());
      if (!filled.length) continue;
      const v = {};
      for (const col of def.add.cols) {
        const r = cleanFact(col, form.get(`new_${col.k}_${i}`), {}, env, tz, fromLocal);
        if (r.error) errors.push(`New row ${i + 1}: ${r.error}`); else v[col.k] = r.value;
      }
      if (def.byHero && !heroId) errors.push("Pick a hero first.");
      if (def.add.slug && !def.add.slug(v)) errors.push(`New row ${i + 1}: the name needs letters or numbers.`);
      if (def.add.slug && rows.some((r) => r.slug === def.add.slug(v))) errors.push(`New row ${i + 1}: this hero already has "${v.name}".`);
      if (errors.length) continue;
      stmts.push(def.add.insert(db, gameId, v, heroId));
      if (def.byHero) {
        // the id is only known inside insert(); lock by (hero, slug) after it
        for (const col of def.cols.filter((c) => c.sync && v[c.k] != null)) {
          stmts.push(db.prepare(`INSERT OR REPLACE INTO ow_fact_edits (table_name, row_id, field, edited_by, edited_at) SELECT ?1, id, ?2, ?3, ?4 FROM ${def.table} WHERE hero_id = ?5 AND slug = ?6`).bind(def.table, col.k, userId, nowIso(), heroId, def.add.slug(v)));
        }
      }
    }
  }
  if (errors.length) return { errors };
  if (stmts.length) {
    try { await db.batch(stmts); } catch (e) {
      if (/UNIQUE/i.test(String(e?.message))) return { errors: ["That clashes with an existing row (the same season or start time). Nothing was saved."] };
      throw e;
    }
  }
  return {};
}
