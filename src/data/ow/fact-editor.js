// Reads and saves the tables that fact-tables.js describes. Saving a field that a
// refresh also writes marks it as set by hand (../hand-edits.ts), and
// "use synced" clears that mark. The editor never deletes rows, because games,
// cues and patches point at them. The exception is a child row (a map's part),
// which an admin can remove while nothing uses it.
import { ulid } from "../../lib/ulid.js";
import { nowIso } from "../../lib/time.js";
import { slugOf } from "../../lib/text.js";
import { forgetHandEdit, handEdits, rememberHandEdit } from "../hand-edits.ts";
import { cleanAliases, cleanArtKey, isSlug, repeats } from "../reference-rows.ts";

export const addRows = (def) => def.add?.rows ?? 2;
const editTable = (def) => def.editTable ?? def.table;

// Lists the pages need around a table: roles, sub-roles, heroes and modes.
export async function factEnv(db) {
  const [roles, heroes, subroles, modes] = await db.batch([
    db.prepare("SELECT id, name FROM entity_groups WHERE kind = 'role' ORDER BY ordinal, name"),
    db.prepare("SELECT id, name, slug FROM ow_heroes ORDER BY name"),
    db.prepare("SELECT id, parent_id, name FROM entity_groups WHERE kind = 'subrole'"),
    db.prepare("SELECT id, name FROM ow_game_modes ORDER BY name"),
  ]);
  return {
    roles: new Map(roles.results.map((r) => [r.id, r.name])), roleList: roles.results,
    heroes: new Map(heroes.results.map((h) => [h.id, h.name])), heroList: heroes.results,
    subroles: subroles.results, modeList: modes.results,
  };
}

// Loads a fact table's rows (one hero's for the kit), each with _id, _locked (the
// fields an admin edited by hand) and, for a children column, the list of its rows.
export async function loadFacts(db, def, heroId = null) {
  const byHero = def.byHero && heroId;
  const where = [byHero && "hero_id = ?1", def.where].filter(Boolean).join(" AND ") || "1 = 1";
  const sql = def.rows ? `SELECT * FROM (${def.rows}) ORDER BY ${def.order}` : `SELECT *, ${def.idExpr ?? "id"} AS _id FROM ${def.table} WHERE ${where} ORDER BY ${def.order}`;
  const { results } = await db.prepare(sql).bind(...(byHero ? [heroId] : [])).all();
  const locked = def.cols.some((c) => c.sync) ? await handEdits(db, editTable(def)) : new Map();
  for (const r of results) r._locked = locked.get(r._id) ?? [];
  for (const col of def.cols.filter((c) => c.type === "children")) {
    const { results: children } = await db.prepare(`SELECT * FROM ${col.child.table} ORDER BY ordinal, label`).all();
    const by = Map.groupBy(children, (c) => c[col.child.parent]);
    for (const r of results) r[col.k] = by.get(r._id) ?? [];
  }
  return results;
}

const csv = (s) => String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean);

// Checks the names in a list and returns the first problem, if any.
function listProblem(labels, what, max) {
  if (labels.some((l) => l.length > max)) return `keep a ${what}'s name under ${max} characters.`;
  return new Set(labels.map((l) => l.toLowerCase())).size < labels.length ? `two ${what}s have the same name.` : null;
}

// Reads a posted value for a column as { value } or { error }. Empty means null where the column allows it.
function cleanFact(col, raw, row, env, tz, fromLocal) {
  const s = String(raw ?? "").trim();
  if (!s) return col.nullable ? { value: null } : { error: `${col.label} can't be empty.` };
  if (col.type === "list") {
    const problem = listProblem(csv(s), col.what, col.max);
    return problem ? { error: problem } : { value: csv(s) };
  }
  if (col.max && col.type !== "int" && s.length > col.max) return { error: `${col.label}: keep it under ${col.max} characters.` };
  if (col.type === "text" || col.type === "long") return { value: s };
  if (col.type === "aliases") return { value: cleanAliases(s) };
  if (col.type === "slug") return isSlug(s.toLowerCase()) ? { value: s.toLowerCase() } : { error: `${col.label}: only letters, numbers and hyphens.` };
  if (col.type === "artkey") {
    const key = cleanArtKey(s);
    return key.ok ? { value: key.value } : { error: `${col.label}: only letters, numbers and hyphens.` };
  }
  if (col.type === "url") return /^https:\/\/[^\s]{3,480}$/.test(s) ? { value: s } : { error: `${col.label}: use a full https:// link.` };
  if (col.type === "int") {
    const n = Number(s);
    return Number.isInteger(n) && n >= (col.min ?? 0) && n <= (col.max ?? 1e9) ? { value: n } : { error: `${col.label}: a whole number from ${col.min ?? 0} to ${col.max}.` };
  }
  if (col.type === "datetime") {
    const iso = fromLocal(s, tz);
    return iso ? { value: iso } : { error: `${col.label}: give a date and time.` };
  }
  if (col.type === "select") return col.options(row, env).some(([v]) => v === s) ? { value: col.num ? Number(s) : s } : { error: `${col.label}: pick one of the choices.` };
  return { error: "Unknown field." };
}

// Builds the statements that add child rows by label. taken: the parent's slugs so far.
export function addChildren(db, child, parentId, labels, { taken = [], ordinal = 0 } = {}) {
  const slugs = new Set(taken);
  return labels.map((label, i) => {
    let slug = slugOf(label) || child.what;
    while (slugs.has(slug)) slug += "-2";
    slugs.add(slug);
    return db.prepare(`INSERT INTO ${child.table} (id, ${child.parent}, slug, label, ordinal) VALUES (?, ?, ?, ?, ?)`).bind(ulid(), parentId, slug, label, ordinal + i);
  });
}

// Reads a children column's posted changes: labels, ticked removals and new ones.
function childChanges(db, col, row, form) {
  const { child, k } = col;
  const errors = [];
  const stmts = [];
  const labels = [];
  for (const c of row[k].filter(child.shown)) {
    if (form.get(`${k}_remove_${c.id}`)) {
      stmts.push(db.prepare(`DELETE FROM ${child.table} WHERE id = ? AND ${child.parent} = ?`).bind(c.id, row._id));
      continue;
    }
    const label = form.has(`${k}_label_${c.id}`) ? String(form.get(`${k}_label_${c.id}`)).trim() : c.label;
    if (!label) errors.push(`${row.name}: a ${child.what} needs a name, or tick remove.`);
    else labels.push(label);
    if (label !== c.label) stmts.push(db.prepare(`UPDATE ${child.table} SET label = ? WHERE id = ? AND ${child.parent} = ?`).bind(label, c.id, row._id));
  }
  const added = csv(form.get(`${k}_new_${row._id}`));
  const problem = listProblem([...labels, ...added], child.what, child.max);
  if (problem) errors.push(`${row.name}: ${problem}`);
  // New ones go last: 100 is past every seeded ordinal.
  stmts.push(...addChildren(db, child, row._id, added, { taken: row[k].map((c) => c.slug), ordinal: 100 + row[k].length }));
  return { errors, stmts };
}

// Reads one table's part of a posted page. Returns { errors, stmts }.
async function tableChanges(db, def, { userId, form, env, tz, fromLocal, heroId }) {
  const rows = await loadFacts(db, def, heroId);
  const at = nowIso();
  const by = { userId, at };
  const errors = [];
  const stmts = [];
  const after = []; // every row as it will be, to look for repeats
  for (const row of rows) {
    const set = {};
    after.push(row);
    for (const col of def.cols) {
      if (col.type === "ro" || col.type === "face") continue;
      if (col.type === "children") {
        const c = childChanges(db, col, row, form);
        errors.push(...c.errors);
        stmts.push(...c.stmts);
        continue;
      }
      if (col.sync && form.get(`rs_${col.k}_${row._id}`)) {
        stmts.push(forgetHandEdit(db, editTable(def), row._id, col.k));
        continue;
      }
      if (!form.has(`${col.k}_${row._id}`)) continue;
      // Still blank (a hero with no role yet): not a mistake in this save.
      if (row[col.k] == null && !String(form.get(`${col.k}_${row._id}`)).trim()) continue;
      const r = cleanFact(col, form.get(`${col.k}_${row._id}`), row, env, tz, fromLocal);
      if (r.error) { errors.push(`${row.name ?? row._id}: ${r.error}`); continue; }
      if ((r.value ?? null) === (row[col.k] ?? null)) continue;
      if (col.save) stmts.push(...col.save(db, row._id, r.value, at));
      else set[col.k] = r.value;
      if (col.sync) stmts.push(rememberHandEdit(db, editTable(def), row._id, col.k, by));
    }
    const cols = Object.keys(set);
    if (!cols.length) continue;
    after[after.length - 1] = { ...row, ...set };
    stmts.push(db.prepare(`UPDATE ${def.table} SET ${cols.map((c, i) => `${c} = ?${i + 2}`).join(", ")} WHERE ${def.idExpr ?? "id"} = ?1${def.where ? ` AND ${def.where}` : ""}`).bind(row._id, ...Object.values(set)));
  }
  for (let i = 0; def.add && i < addRows(def); i++) {
    const posted = (col) => form.get(`new_${def.prefix ?? ""}${col.k}_${i}`);
    // A select always posts something, so it doesn't make a row filled in.
    if (!def.add.cols.some((c) => c.type !== "select" && String(posted(c) ?? "").trim())) continue;
    const v = {};
    const wrong = [];
    for (const col of def.add.cols) {
      const r = cleanFact(col, posted(col), {}, env, tz, fromLocal);
      if (r.error) wrong.push(r.error);
      else v[col.k] = r.value ?? (col.fromName && v.name ? slugOf(v.name) : null);
    }
    if (def.byHero && !heroId) wrong.push("Pick a hero first.");
    const slug = def.add.slug ? def.add.slug(v) : v.slug;
    if (!wrong.length && slug === "") wrong.push("the name needs letters or numbers.");
    if (!wrong.length && def.byHero && rows.some((r) => r.slug === slug)) wrong.push(`this hero already has "${v.name}".`);
    errors.push(...wrong.map((w) => `New row ${i + 1}: ${w}`));
    if (wrong.length) continue;
    after.push(v);
    const id = ulid();
    stmts.push(...[def.add.insert(db, id, v, heroId)].flat());
    // Protects a hand-typed kit row from the next read of its hero's page.
    if (def.byHero) for (const col of def.cols) if (col.sync && v[col.k] != null) stmts.push(rememberHandEdit(db, editTable(def), id, col.k, by));
  }
  if (def.what) errors.push(...repeats(after, def.what));
  return { errors, stmts };
}

// Saves a posted page, all its tables or none. Returns { errors } or {}.
// Leaves alone any field the form didn't send.
export async function saveFacts(db, defs, { heroId = null, ...posted }) {
  const errors = [];
  const stmts = [];
  for (const def of defs) {
    const changes = await tableChanges(db, def, { ...posted, heroId });
    errors.push(...changes.errors);
    stmts.push(...changes.stmts);
  }
  if (errors.length) return { errors };
  if (!stmts.length) return {};
  try {
    await db.batch(stmts);
  } catch (e) {
    const message = String(e?.message);
    const inUse = defs.find((d) => d.inUse)?.inUse;
    if (inUse && /FOREIGN KEY/i.test(message)) return { errors: [inUse] };
    if (/UNIQUE/i.test(message)) return { errors: [defs.find((d) => d.clash)?.clash ?? "That clashes with an existing row. Nothing was saved."] };
    throw e;
  }
  return {};
}
