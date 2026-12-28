// Admin edits to a game's reference data (heroes, maps and their parts,
// modes, queue formats), made from the reference pages instead of a
// migration. Ids never change, so games, goals and cues keep pointing at a
// renamed row. Nothing here deletes a hero, map, mode or format: games and
// cues refer to them. A part can be removed while no game or cue uses it.
// OverFast is the source for names, roles and modes (overfast/sync-catalog.ts), so a
// field changed here is remembered in ow_fact_edits and the sync leaves it
// alone. unlock: true on a row hands all of it back to OverFast.
import { ulid } from "../../lib/ulid.js";
import { nowIso } from "../../lib/time.js";
import { moveRoleStmts } from "../role-groups.js";
import { slugOf } from "../../lib/text.js";
import { lockIfChanged, unlockRow } from "../hand-edits.ts";

// rows: [{ id, name, slug, role_id }] existing; added: [{ name, role_id }].
export async function saveHeroes(db, rows, added, userId) {
  const stmts = [];
  // A hero's role is its open role membership (role-groups.js). Moving it to
  // another role ends the old role and sub-role now and starts the new role;
  // the same role changes nothing and keeps the sub-role.
  const at = nowIso();
  const role = (heroId, roleId) => moveRoleStmts(db, heroId, roleId, at);
  const by = { userId, at };
  for (const r of rows) {
    stmts.push(lockIfChanged(db, "ow_heroes", r.id, "name", r.name, by));
    stmts.push(db.prepare(`INSERT OR REPLACE INTO ow_fact_edits (table_name, row_id, field, edited_by, edited_at)
      SELECT 'ow_heroes', ?1, 'role_id', ?3, ?4
      WHERE NOT EXISTS (SELECT 1 FROM entity_group_members AS m WHERE m.entity_id = ?1 AND m.group_id = ?2 AND m.valid_until IS NULL)`).bind(r.id, r.role_id, userId, at));
    if (r.unlock) stmts.push(unlockRow(db, "ow_heroes", r.id));
    stmts.push(db.prepare("UPDATE ow_heroes SET name = ?, slug = ?, aliases = ?, art_key = ? WHERE id = ?").bind(r.name, r.slug, r.aliases, r.art_key, r.id));
    stmts.push(...role(r.id, r.role_id));
  }
  for (const a of added) {
    const id = ulid();
    stmts.push(db.prepare("INSERT INTO ow_heroes (id, slug, name, aliases, art_key) VALUES (?, ?, ?, ?, ?)").bind(id, a.slug, a.name, a.aliases ?? null, a.art_key ?? null));
    stmts.push(...role(id, a.role_id));
  }
  await db.batch(stmts);
}

// rows: [{ id, name, slug, mode_id, parts: [{ id, label, remove }], newParts: [label] }];
// added: [{ name, slug, mode_id, newParts }]. Throws when a removed part is
// still in use (the foreign key refuses).
export async function saveMaps(db, rows, added, userId) {
  const stmts = [];
  const by = { userId, at: nowIso() };
  const addParts = (mapId, labels, ordinal, taken) => {
    for (const label of labels) {
      let slug = slugOf(label) || "part";
      while (taken.has(slug)) slug += "-2";
      taken.add(slug);
      stmts.push(db.prepare("INSERT INTO ow_map_parts (id, map_id, slug, label, ordinal) VALUES (?, ?, ?, ?, ?)").bind(ulid(), mapId, slug, label, ordinal++));
    }
  };
  for (const r of rows) {
    for (const field of ["name", "mode_id"]) stmts.push(lockIfChanged(db, "ow_maps", r.id, field, r[field], by));
    if (r.unlock) stmts.push(unlockRow(db, "ow_maps", r.id));
    stmts.push(db.prepare("UPDATE ow_maps SET name = ?, slug = ?, mode_id = ?, aliases = ?, art_key = ? WHERE id = ?").bind(r.name, r.slug, r.mode_id, r.aliases, r.art_key, r.id));
    for (const p of r.parts) {
      stmts.push(p.remove ? db.prepare("DELETE FROM ow_map_parts WHERE id = ? AND map_id = ?").bind(p.id, r.id)
        : db.prepare("UPDATE ow_map_parts SET label = ? WHERE id = ? AND map_id = ?").bind(p.label, p.id, r.id));
    }
    addParts(r.id, r.newParts, r.nextOrdinal, new Set(r.partSlugs));
  }
  for (const a of added) {
    const id = ulid();
    stmts.push(db.prepare("INSERT INTO ow_maps (id, slug, name, mode_id, aliases, art_key) VALUES (?, ?, ?, ?, ?, ?)").bind(id, a.slug, a.name, a.mode_id, a.aliases ?? null, a.art_key ?? null));
    addParts(id, a.newParts, 0, new Set());
  }
  await db.batch(stmts);
}

// The team size and queue a new format gets when none is typed: "5v5_role" is 5 and role.
const sizeOf = (slug) => { const m = /^(\d+)v\d+/.exec(slug); return m ? Number(m[1]) : null; };
const queueOf = (slug) => (/_role$/.test(slug) ? "role" : /_open$/.test(slug) ? "open" : null);
export const FORMAT_QUEUES = ["role", "open"];

// modes: [{ id, name, art_key, retired }]; formats: [{ id, name, team_size, queue }];
// newModes: [{ name, slug, art_key, retired }]; newFormats: [{ name, slug, team_size, queue }].
export async function saveModes(db, modes, formats, newModes, newFormats, userId) {
  const by = { userId, at: nowIso() };
  const stmts = [
    ...modes.flatMap((m) => [
      lockIfChanged(db, "ow_game_modes", m.id, "name", m.name, by),
      lockIfChanged(db, "ow_game_modes", m.id, "retired", m.retired ? 1 : 0, by),
      ...(m.unlock ? [unlockRow(db, "ow_game_modes", m.id)] : []),
    ]),
    ...modes.map((m) => db.prepare("UPDATE ow_game_modes SET name = ?, art_key = ?, retired = ? WHERE id = ?").bind(m.name, m.art_key ?? null, m.retired ? 1 : 0, m.id)),
    ...formats.map((f) => db.prepare("UPDATE ow_game_formats SET name = ?, team_size = ?, queue = ? WHERE id = ?").bind(f.name, f.team_size, f.queue, f.id)),
    ...newModes.map((m) => db.prepare("INSERT INTO ow_game_modes (id, slug, name, art_key, retired) VALUES (?, ?, ?, ?, ?)").bind(ulid(), m.slug, m.name, m.art_key ?? null, m.retired ? 1 : 0)),
    ...newFormats.map((f) => db.prepare("INSERT INTO ow_game_formats (id, slug, name, team_size, queue) VALUES (?, ?, ?, ?, ?)").bind(ulid(), f.slug, f.name, f.team_size ?? sizeOf(f.slug), f.queue ?? queueOf(f.slug))),
  ];
  await db.batch(stmts);
}
