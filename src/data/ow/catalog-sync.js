// Keeps the Overwatch catalog in step with OverFast (/heroes and /maps): new
// heroes (with role and sub-role), role and sub-role changes, new maps, and
// the art key where OverFast spells a name differently. Collect-only: it never
// deletes, never renames an existing row, and never touches a hero's role
// unless OverFast's answer itself changed since the last run
// (ow_overfast_seen), so hand edits survive. Existing ids never change.
// Modes: a mode OverFast lists that has maps is added as retired (Assault,
// Capture the Flag, Elimination...; they may come back), and its maps come in
// with it; the pickers hide retired modes' maps. Workshop and Practice Range
// are not matchmade modes and are skipped.
import { ulid } from "../../lib/ulid.js";
import { OVERFAST_BASE } from "./art-source.js";
import { moveRoleStmts, moveSubroleStmts } from "./hero-roles.js";
import { slugOf } from "../../lib/text.js";

const BASE = OVERFAST_BASE;
// OverFast spells D.Mon "dmon"; ours is d-mon. Compare without separators.
const flat = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");
const SKIP_MODES = new Set(["workshop", "practice-range"]);
const STAGES = ["1st", "2nd", "3rd"]; // Escort and Hybrid sections

async function getJson(path, doFetch) {
  const res = await doFetch(`${BASE}${path}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  const list = await res.json();
  if (!Array.isArray(list) || !list.length) throw new Error(`${path}: empty answer`);
  return list;
}

export async function syncCatalog(env, { nowMs = Date.now(), doFetch = env.FETCH ?? fetch } = {}) {
  const db = env.DB;
  const at = new Date(nowMs).toISOString();
  const report = { heroesAdded: [], rolesMoved: [], subrolesMoved: [], modesAdded: [], mapsAdded: [], artKeys: 0, unknown: [], errors: [] };
  const q = async (sql, ...a) => (await db.prepare(sql).bind(...a).all()).results;

  const seen = new Map((await q("SELECT kind, key, role, subrole, modes FROM ow_overfast_seen")).map((r) => [`${r.kind}:${r.key}`, r]));
  const note = (kind, key, role, subrole, modes) =>
    db.prepare("INSERT INTO ow_overfast_seen (kind, key, role, subrole, modes, seen_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (kind, key) DO UPDATE SET role = excluded.role, subrole = excluded.subrole, modes = excluded.modes, seen_at = excluded.seen_at")
      .bind(kind, key, role ?? null, subrole ?? null, modes ?? null, at);

  // ---- heroes ----
  try {
    const list = await getJson("/heroes", doFetch);
    const heroes = await q("SELECT id, slug, art_key FROM ow_heroes");
    const bySlug = new Map();
    for (const h of heroes) { bySlug.set(flat(h.slug), h); if (h.art_key) bySlug.set(flat(h.art_key), h); }
    const roles = new Map((await q("SELECT id, slug FROM entity_groups WHERE kind = 'role'")).map((r) => [r.slug, r.id]));
    const subroles = new Map((await q("SELECT id, slug, parent_id FROM entity_groups WHERE kind = 'subrole'")).map((r) => [`${r.parent_id}:${r.slug}`, r.id]));
    const stmts = [];
    for (const o of list) {
      if (!o?.key || !o?.name) continue;
      const roleId = roles.get(o.role);
      if (!roleId) { report.unknown.push(`hero ${o.key}: role ${o.role}`); continue; }
      // A sub-role Blizzard adds becomes a group under its role (name from the key).
      let subId = o.subrole ? subroles.get(`${roleId}:${o.subrole}`) : null;
      if (o.subrole && !subId) {
        subId = ulid();
        subroles.set(`${roleId}:${o.subrole}`, subId);
        const name = o.subrole.replace(/(^|-)(\w)/g, (_, s, c) => (s ? " " : "") + c.toUpperCase());
        stmts.push(db.prepare("INSERT INTO entity_groups (id, owner_id, game_id, kind, member_kind, name, slug, parent_id) VALUES (?, NULL, (SELECT g.id FROM ow_game AS g), 'subrole', 'hero', ?, ?, ?)").bind(subId, name, o.subrole, roleId));
        report.unknown.push(`new sub-role ${o.subrole} added`);
      }
      const last = seen.get(`hero:${o.key}`);
      let mine = bySlug.get(flat(o.key));
      if (!mine) {
        const id = ulid();
        const slug = slugOf(o.key);
        stmts.push(db.prepare("INSERT INTO ow_heroes (id, slug, name, art_key) VALUES (?, ?, ?, ?)").bind(id, slug, o.name, slug === o.key ? null : o.key));
        stmts.push(...moveRoleStmts(db, id, roleId, at));
        if (subId) stmts.push(...moveSubroleStmts(db, id, subId, "1970-01-01T00:00:00Z"));
        report.heroesAdded.push(o.name);
      } else {
        if (!mine.art_key && mine.slug !== o.key) { stmts.push(db.prepare("UPDATE ow_heroes SET art_key = ? WHERE id = ? AND art_key IS NULL").bind(o.key, mine.id)); report.artKeys++; }
        // Act only on a change in OverFast's own answer since last time.
        if (last && last.role !== o.role) { stmts.push(...moveRoleStmts(db, mine.id, roleId, at)); if (subId) stmts.push(...moveSubroleStmts(db, mine.id, subId, at)); report.rolesMoved.push(`${o.name}: ${last.role} -> ${o.role}`); }
        else if (last && (last.subrole ?? null) !== (o.subrole ?? null) && subId) { stmts.push(...moveSubroleStmts(db, mine.id, subId, at)); report.subrolesMoved.push(`${o.name}: ${last.subrole} -> ${o.subrole}`); }
      }
      stmts.push(note("hero", o.key, o.role, o.subrole));
    }
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  } catch (e) { report.errors.push(`heroes: ${e.message}`); }

  // ---- maps: only those in a mode the game log offers ----
  try {
    const list = await getJson("/maps", doFetch);
    const modes = new Map((await q("SELECT id, slug FROM ow_game_modes")).map((m) => [m.slug, m.id]));
    // Modes OverFast has maps for but we lack: added as retired, named from /gamemodes.
    let names = new Map();
    try { names = new Map((await getJson("/gamemodes", doFetch)).map((g) => [g.key, g.name])); } catch (e) { report.errors.push(`gamemodes: ${e.message}`); }
    const modeStmts = [];
    for (const o of list) {
      for (const g of o?.gamemodes ?? []) {
        if (modes.has(g) || SKIP_MODES.has(g)) continue;
        const id = ulid();
        modes.set(g, id);
        const name = names.get(g) ?? g.replace(/(^|-)(\w)/g, (_, sp, c) => (sp ? " " : "") + c.toUpperCase());
        modeStmts.push(db.prepare("INSERT INTO ow_game_modes (id, slug, name, art_key, retired) VALUES (?, ?, ?, ?, 1)").bind(id, slugOf(g), name, slugOf(g) === g ? null : g));
        report.modesAdded.push(name);
      }
    }
    if (modeStmts.length) await db.batch(modeStmts);
    const maps = await q("SELECT id, slug, art_key FROM ow_maps");
    const bySlug = new Map();
    for (const m of maps) { bySlug.set(flat(m.slug), m); if (m.art_key) bySlug.set(flat(m.art_key), m); }
    const stmts = [];
    for (const o of list) {
      if (!o?.key || !o?.name) continue;
      const modeSlug = (o.gamemodes ?? []).find((g) => modes.has(g));
      if (!modeSlug) continue;
      const mine = bySlug.get(flat(o.key));
      if (!mine) {
        const id = ulid();
        const slug = slugOf(o.key);
        stmts.push(db.prepare("INSERT INTO ow_maps (id, slug, name, mode_id, art_key) VALUES (?, ?, ?, ?, ?)").bind(id, slug, o.name, modes.get(modeSlug), slug === o.key ? null : o.key));
        if (modeSlug === "escort" || modeSlug === "hybrid") STAGES.forEach((s, i) => stmts.push(db.prepare("INSERT INTO ow_map_parts (id, map_id, slug, label, ordinal, kind) VALUES (?, ?, ?, ?, ?, 'stage')").bind(ulid(), id, s, s, i)));
        else if (modeSlug === "control" || modeSlug === "flashpoint") report.unknown.push(`map ${o.name}: add its ${modeSlug === "control" ? "sub-maps" : "points"} on the maps editor`);
        report.mapsAdded.push(o.name);
      } else if (!mine.art_key && mine.slug !== o.key) { stmts.push(db.prepare("UPDATE ow_maps SET art_key = ? WHERE id = ? AND art_key IS NULL").bind(o.key, mine.id)); report.artKeys++; }
      stmts.push(note("map", o.key, null, null, (o.gamemodes ?? []).join(",")));
    }
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  } catch (e) { report.errors.push(`maps: ${e.message}`); }
  return report;
}
