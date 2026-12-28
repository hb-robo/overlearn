// Which fact fields an admin set by hand (ow_fact_edits, migration 0083). The
// automatic refreshes (OverFast kit sync, rank images, season starts) write
// through keepEdited(), so a hand edit survives them.

// ---- the admin fact screens (src/pages/facts.js) -----------------------
//
// One declarative entry per fact table: which columns show, which an admin can
// change, and which a refresh also writes (sync: true; those are remembered
// in ow_fact_edits when edited). Rows never get deleted from here: games, cues
// and patches point at them.
import { ulid } from "../../lib/ulid.js";
import { nowIso } from "../../lib/time.js";
import { slugOf } from "../../lib/text.js";
import { inForce, setSubroleStmts } from "../role-groups.js";

const ADD_ROWS = 2;
export { ADD_ROWS };

// Each hero's role and sub-role right now: { hero_id, role_id, subrole_id }.
const currentRolesSql = `SELECT m.entity_id AS _id, m.entity_id AS hero_id, m.group_id AS role_id,
  (SELECT s.group_id FROM entity_group_members s INNER JOIN entity_groups sg ON sg.id = s.group_id AND sg.kind = 'subrole'
   WHERE s.entity_id = m.entity_id AND ${inForce("s")}) AS subrole_id
  FROM entity_group_members m INNER JOIN entity_groups g ON g.id = m.group_id AND g.kind = 'role'
  WHERE ${inForce("m")}`;

// Column types: ro (shown only), text, long (textarea), url, datetime, int, select.
export const FACTS = {
  seasons: {
    title: "Seasons", table: "ow_seasons", order: "seq DESC",
    intro: "A season starts with its \"Season N\" patch (the watcher moves the start when that patch moves). Set a start by hand and the watcher leaves it alone. Pre-2026 seasons are era \"ow2\"; 2026 and later are named by the year.",
    cols: [
      { k: "era", label: "Era", type: "ro" }, { k: "number", label: "No.", type: "ro" }, { k: "seq", label: "Running no.", type: "ro" },
      { k: "name", label: "Name", type: "text", max: 60, nullable: true },
      { k: "starts_at", label: "Starts", type: "datetime", sync: true },
    ],
    add: { cols: [{ k: "era", label: "Era", type: "text", max: 12 }, { k: "number", label: "No.", type: "int", min: 1, max: 99 }, { k: "name", label: "Name", type: "text", max: 60, nullable: true }, { k: "starts_at", label: "Starts", type: "datetime" }],
      insert: (db, v) => db.prepare("INSERT INTO ow_seasons (id, era, number, seq, name, starts_at) VALUES (?1, ?2, ?3, (SELECT COALESCE(MAX(seq), 0) + 1 FROM ow_seasons), ?4, ?5)").bind(ulid(), v.era, v.number, v.name, v.starts_at) },
  },
  ranks: {
    title: "Ranks", table: "ow_ranks", order: "ordinal",
    intro: "The nine ranks, lowest first, with the image the rank is drawn with. Images refresh from players' profiles; an image you set by hand is kept.",
    cols: [{ k: "slug", label: "Short name", type: "ro" }, { k: "ordinal", label: "Order", type: "ro" }, { k: "name", label: "Name", type: "text", max: 30 }, { k: "icon_url", label: "Image", type: "url", nullable: true, sync: true }],
  },
  "rank-divisions": {
    title: "Rank divisions", table: "ow_rank_divisions", order: "division", idExpr: "CAST(division AS TEXT)",
    intro: "Divisions 1 to 5 within a rank, each with one image. Images refresh from players' profiles; an image you set by hand is kept.",
    cols: [{ k: "division", label: "Division", type: "ro" }, { k: "icon_url", label: "Image", type: "url", nullable: true, sync: true }],
  },
  situations: {
    title: "Sides and swaps", table: "ow_situations", order: "ordinal",
    intro: "Attack, Defense and OT: game-wide, offered on Escort and Hybrid maps. OT is the hero swap in round clutch time, not match overtime.",
    cols: [{ k: "slug", label: "Short name", type: "ro" }, { k: "kind", label: "Kind", type: "ro" }, { k: "name", label: "Name", type: "text", max: 20 }],
  },
  roles: {
    title: "Roles", table: "entity_groups", where: "kind = 'role'", order: "name",
    intro: "Tank, Damage and Support. Heroes are moved between roles on the heroes editor.",
    cols: [{ k: "slug", label: "Short name", type: "ro" }, { k: "name", label: "Name", type: "text", max: 30 }],
  },
  subroles: {
    title: "Sub-roles", table: "entity_groups", where: "kind = 'subrole'", order: "parent_id, name",
    intro: "Blizzard's sub-roles, each a group inside a role.",
    cols: [{ k: "parent_id", label: "Role", type: "ro", show: (r, env) => env.roles.get(r.parent_id) }, { k: "slug", label: "Short name", type: "ro" }, { k: "name", label: "Name", type: "text", max: 30 }],
  },
  "hero-roles": {
    title: "Hero sub-roles", table: "entity_group_members", editTable: "ow_heroes", rows: currentRolesSql, count: `SELECT COUNT(*) AS n FROM (${currentRolesSql})`,
    saveRow: (db, row, set) => ("subrole_id" in set ? setSubroleStmts(db, row._id, set.subrole_id) : []),
    intro: "Each hero's current sub-role, from OverFast; one you set by hand is kept until you tick \"use synced\". The role itself is changed on the heroes editor; a role change starts a new role history row.",
    cols: [{ k: "hero_id", label: "Hero", type: "ro", show: (r, env) => env.heroes.get(r.hero_id) }, { k: "role_id", label: "Role", type: "ro", show: (r, env) => env.roles.get(r.role_id) },
      { k: "subrole_id", label: "Sub-role", type: "select", nullable: true, sync: true, options: (r, env) => env.subroles.filter((s) => s.parent_id === r.role_id).map((s) => [s.id, s.name]) }],
  },
  abilities: {
    title: "Abilities", table: "ow_abilities", order: "slot, name", byHero: true,
    intro: "Each hero's abilities, refreshed from the game's art source after patches. Fields you edit by hand are kept through refreshes; tick \"use synced\" to hand one back.",
    cols: [
      { k: "name", label: "Name", type: "text", max: 60, sync: true }, { k: "slot", label: "Slot", type: "text", max: 20, nullable: true },
      { k: "description", label: "Description", type: "long", max: 1200, nullable: true, sync: true }, { k: "icon_url", label: "Icon", type: "url", nullable: true, sync: true },
      { k: "valid_from", label: "From", type: "datetime" }, { k: "valid_until", label: "Until", type: "datetime", nullable: true },
    ],
    add: { cols: [{ k: "name", label: "Name", type: "text", max: 60 }, { k: "slot", label: "Slot", type: "text", max: 20, nullable: true }, { k: "description", label: "Description", type: "long", max: 1200, nullable: true }, { k: "icon_url", label: "Icon", type: "url", nullable: true }],
      insert: (db, v, hero) => db.prepare("INSERT INTO ow_abilities (id, hero_id, slug, name, slot, description, icon_url, valid_from, first_seen_at, last_seen_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?8)").bind(ulid(), hero, slugOf(v.name), v.name, v.slot, v.description, v.icon_url, nowIso()),
      slug: (v) => slugOf(v.name) },
  },
  perks: {
    title: "Perks", table: "ow_perks", order: "tier, name", byHero: true,
    intro: "Each hero's minor and major perks, refreshed from the game's art source after patches. Fields you edit by hand are kept through refreshes; tick \"use synced\" to hand one back.",
    cols: [
      { k: "name", label: "Name", type: "text", max: 60, sync: true }, { k: "tier", label: "Tier", type: "select", options: () => [["minor", "minor"], ["major", "major"]], sync: true },
      { k: "description", label: "Description", type: "long", max: 1200, nullable: true, sync: true }, { k: "icon_url", label: "Icon", type: "url", nullable: true, sync: true },
      { k: "valid_from", label: "From", type: "datetime" }, { k: "valid_until", label: "Until", type: "datetime", nullable: true },
    ],
    add: { cols: [{ k: "name", label: "Name", type: "text", max: 60 }, { k: "tier", label: "Tier", type: "select", options: () => [["minor", "minor"], ["major", "major"]] }, { k: "description", label: "Description", type: "long", max: 1200, nullable: true }, { k: "icon_url", label: "Icon", type: "url", nullable: true }],
      insert: (db, v, hero) => db.prepare("INSERT INTO ow_perks (id, hero_id, slug, name, tier, description, icon_url, valid_from, first_seen_at, last_seen_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?8)").bind(ulid(), hero, slugOf(v.name), v.name, v.tier, v.description, v.icon_url, nowIso()),
      slug: (v) => slugOf(v.name) },
  },
  "stadium-powers": {
    title: "Stadium powers", table: "ow_stadium_powers", order: "name", byHero: true,
    intro: "Each hero's Stadium powers, refreshed from OverFast after patches. Fields you edit by hand are kept through refreshes; tick \"use synced\" to hand one back.",
    cols: [
      { k: "name", label: "Name", type: "text", max: 60, sync: true },
      { k: "description", label: "Description", type: "long", max: 1200, nullable: true, sync: true }, { k: "icon_url", label: "Icon", type: "url", nullable: true, sync: true },
      { k: "valid_from", label: "From", type: "datetime" }, { k: "valid_until", label: "Until", type: "datetime", nullable: true },
    ],
  },
  // Measurements, not facts to correct: shown, never edited.
  "hero-stats": {
    title: "Hero stats", table: "ow_hero_stats", byHero: true, readOnly: true,
    idExpr: "platform || gamemode || region || rank_slug", order: "platform DESC, gamemode, rank_slug <> 'all', (SELECT r.ordinal FROM ow_ranks r WHERE r.slug = rank_slug), region",
    where: `day = (SELECT max(x.day) FROM ow_hero_stats x WHERE x.hero_id = ow_hero_stats.hero_id AND x.platform = ow_hero_stats.platform
      AND x.gamemode = ow_hero_stats.gamemode AND x.region = ow_hero_stats.region AND x.rank_slug = ow_hero_stats.rank_slug)`,
    intro: "How often each hero is picked, wins and is banned across all players, in percent. Role queue only, read from OverFast about once a week; this is the latest reading. Grandmaster includes Champion.",
    cols: [
      { k: "platform", label: "Platform", type: "ro" }, { k: "gamemode", label: "Mode", type: "ro" }, { k: "rank_slug", label: "Rank", type: "ro" }, { k: "region", label: "Region", type: "ro" },
      { k: "pickrate", label: "Pick %", type: "ro" }, { k: "winrate", label: "Win %", type: "ro" }, { k: "banrate", label: "Ban %", type: "ro" }, { k: "day", label: "Read", type: "ro" },
    ],
  },
};

// Lists the pages need around a table: role names, hero names, sub-roles.
export async function factEnv(db) {
  const [roles, heroes, subroles] = await db.batch([
    db.prepare("SELECT id, name FROM entity_groups WHERE kind = 'role'"),
    db.prepare("SELECT id, name, slug FROM ow_heroes ORDER BY name"),
    db.prepare("SELECT id, parent_id, name FROM entity_groups WHERE kind = 'subrole'"),
  ]);
  return { roles: new Map(roles.results.map((r) => [r.id, r.name])), heroes: new Map(heroes.results.map((h) => [h.id, h.name])), heroList: heroes.results, subroles: subroles.results };
}

// Rows of a fact table (all Overwatch; one hero's for the kit), each
// with _id and _locked (the fields edited by hand).
export async function loadFacts(db, def, heroId = null) {
  const idExpr = def.idExpr ?? "id";
  const byHero = def.byHero && heroId;
  const where = [byHero && "hero_id = ?1", def.where].filter(Boolean).join(" AND ") || "1 = 1";
  // def.rows: rows worked out by a query of their own (each has its _id).
  const sql = def.rows ? `SELECT * FROM (${def.rows}) ORDER BY hero_id` : `SELECT *, ${idExpr} AS _id FROM ${def.table} WHERE ${where} ORDER BY ${def.order}`;
  const { results } = await db.prepare(sql).bind(...(byHero ? [heroId] : [])).all();
  const syncs = def.cols.filter((c) => c.sync).length;
  if (syncs && results.length) {
    const { results: locks } = await db.prepare("SELECT row_id, field FROM ow_fact_edits WHERE table_name = ?").bind(def.editTable ?? def.table).all();
    const by = new Map();
    for (const l of locks) by.set(l.row_id, [...(by.get(l.row_id) ?? []), l.field]);
    for (const r of results) r._locked = by.get(r._id) ?? [];
  } else for (const r of results) r._locked = [];
  return results;
}

// A posted value for a column: { value } or { error }. Empty means null when allowed.
function cleanFact(col, raw, row, env, tz, fromLocal) {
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
export async function saveFacts(db, def, { userId, form, env, tz, fromLocal, heroId = null }) {
  const rows = await loadFacts(db, def, heroId);
  const idExpr = def.idExpr ?? "id";
  const errors = [];
  const stmts = [];
  const same = (a, b) => (a ?? null) === (b ?? null);
  for (const row of rows) {
    const set = [];
    const args = [];
    const changed = {};
    for (const col of def.cols) {
      if (col.type === "ro") continue;
      if (col.sync && form.get(`rs_${col.k}_${row._id}`)) {
        stmts.push(db.prepare("DELETE FROM ow_fact_edits WHERE table_name = ? AND row_id = ? AND field = ?").bind(def.editTable ?? def.table, row._id, col.k));
        continue;
      }
      if (!form.has(`${col.k}_${row._id}`)) continue;
      const posted = form.get(`${col.k}_${row._id}`);
      const r = cleanFact(col, posted, row, env, tz, fromLocal);
      if (r.error) { errors.push(`${row.name ?? row._id}: ${r.error}`); continue; }
      if (same(r.value, row[col.k])) continue;
      changed[col.k] = r.value;
      set.push(`${col.k} = ?${args.length + 2}`);
      args.push(r.value);
      if (col.sync) stmts.push(db.prepare("INSERT OR REPLACE INTO ow_fact_edits (table_name, row_id, field, edited_by, edited_at) VALUES (?, ?, ?, ?, ?)").bind(def.editTable ?? def.table, row._id, col.k, userId, nowIso()));
    }
    if (set.length) {
      if (def.saveRow) stmts.push(...def.saveRow(db, row, changed));
      else stmts.push(db.prepare(`UPDATE ${def.table} SET ${set.join(", ")} WHERE ${idExpr} = ?1${def.where ? ` AND ${def.where}` : ""}`).bind(row._id, ...args));
    }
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
      stmts.push(def.add.insert(db, v, heroId));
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
