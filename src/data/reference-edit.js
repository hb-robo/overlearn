// Admin edits to a game's reference data (heroes, maps and their parts,
// modes, queue formats), made from the reference pages instead of a
// migration. Ids never change, so games, goals and cues keep pointing at a
// renamed row. Nothing here deletes a hero, map, mode or format: games and
// cues refer to them. A part can be removed while no game or cue uses it.
// The migrations seeded the first rows; from then on the database is the source.
import { ulid } from "../lib/ulid.js";
import { nowIso } from "../lib/time.js";
import { moveRoleStmts } from "./hero-roles.js";

export const NAME_MAX = 40;
export const slugify = (s) => String(s).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const SLUG = /^[a-z0-9-]+$/;

// Checks a list of { name, slug } for blanks, length, slug shape and repeats.
// what: "hero", "map"... for the messages. Returns an array of problems.
export function checkNames(rows, what) {
  const errors = [];
  const names = new Set();
  const slugs = new Set();
  for (const r of rows) {
    const name = r.name;
    if (!name) { errors.push(`A ${what} needs a name.`); continue; }
    if (name.length > NAME_MAX) errors.push(`Keep "${name.slice(0, 20)}…" under ${NAME_MAX} characters.`);
    if (names.has(name.toLowerCase())) errors.push(`More than one ${what} is called ${name}.`);
    names.add(name.toLowerCase());
    if (r.slug !== undefined) {
      if (!SLUG.test(r.slug)) errors.push(`${name}: the short name can only use letters, numbers and hyphens.`);
      else if (slugs.has(r.slug)) errors.push(`${name}: another ${what} already uses the short name ${r.slug}.`);
      slugs.add(r.slug);
    }
  }
  return errors;
}

// rows: [{ id, name, slug, role_id }] existing; added: [{ name, role_id }].
export async function saveHeroes(db, rows, added) {
  const stmts = [];
  // A hero's role is its open role membership (hero-roles.js). Moving it to
  // another role ends the old role and sub-role now and starts the new role;
  // the same role changes nothing and keeps the sub-role.
  const at = nowIso();
  const role = (heroId, roleId) => moveRoleStmts(db, heroId, roleId, at);
  for (const r of rows) {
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
export async function saveMaps(db, rows, added) {
  const stmts = [];
  const addParts = (mapId, labels, ordinal, taken) => {
    for (const label of labels) {
      let slug = slugify(label) || "part";
      while (taken.has(slug)) slug += "-2";
      taken.add(slug);
      stmts.push(db.prepare("INSERT INTO ow_map_parts (id, map_id, slug, label, ordinal) VALUES (?, ?, ?, ?, ?)").bind(ulid(), mapId, slug, label, ordinal++));
    }
  };
  for (const r of rows) {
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

// Shorthand typed as "rein, hog" -> "rein, hog" (lowercase, trimmed, no repeats), or null.
export const cleanAliases = (s) => [...new Set(String(s ?? "").split(",").map((a) => a.trim().toLowerCase()).filter(Boolean))].join(", ") || null;
// An art key is blank (use the short name) or a slug-shaped word. Returns { value, ok }.
export const cleanArtKey = (s) => { const v = String(s ?? "").trim().toLowerCase(); return { value: v || null, ok: !v || SLUG.test(v) }; };

// The team size and queue a new format gets when none is typed: "5v5_role" is 5 and role.
const sizeOf = (slug) => { const m = /^(\d+)v\d+/.exec(slug); return m ? Number(m[1]) : null; };
const queueOf = (slug) => (/_role$/.test(slug) ? "role" : /_open$/.test(slug) ? "open" : null);
export const QUEUES = ["role", "open"];

// modes: [{ id, name, art_key, retired }]; formats: [{ id, name, team_size, queue }];
// newModes: [{ name, slug, art_key, retired }]; newFormats: [{ name, slug, team_size, queue }].
export async function saveModes(db, modes, formats, newModes, newFormats) {
  const stmts = [
    ...modes.map((m) => db.prepare("UPDATE ow_game_modes SET name = ?, art_key = ?, retired = ? WHERE id = ?").bind(m.name, m.art_key ?? null, m.retired ? 1 : 0, m.id)),
    ...formats.map((f) => db.prepare("UPDATE ow_game_formats SET name = ?, team_size = ?, queue = ? WHERE id = ?").bind(f.name, f.team_size, f.queue, f.id)),
    ...newModes.map((m) => db.prepare("INSERT INTO ow_game_modes (id, slug, name, art_key, retired) VALUES (?, ?, ?, ?, ?)").bind(ulid(), m.slug, m.name, m.art_key ?? null, m.retired ? 1 : 0)),
    ...newFormats.map((f) => db.prepare("INSERT INTO ow_game_formats (id, slug, name, team_size, queue) VALUES (?, ?, ?, ?, ?)").bind(ulid(), f.slug, f.name, f.team_size ?? sizeOf(f.slug), f.queue ?? queueOf(f.slug))),
  ];
  await db.batch(stmts);
}
