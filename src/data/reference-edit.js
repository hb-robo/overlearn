// Admin edits to a game's reference data (heroes, maps and their parts,
// modes, queue formats), made from the reference pages instead of a
// migration. Ids never change, so games, goals and cues keep pointing at a
// renamed row. Nothing here deletes a hero, map, mode or format: games and
// cues refer to them. A part can be removed while no game or cue uses it.
// Seeds in src/games/ow2.js only matter for a fresh database.
import { ulid } from "../lib/ulid.js";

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
export async function saveHeroes(db, gameId, rows, added) {
  const stmts = [];
  // A hero's role is its latest ow_hero_roles row. Moving it to another role
  // clears the sub-role (it belonged to the old role); the same role keeps it.
  const role = (heroId, roleId) => [
    db.prepare(`UPDATE ow_hero_roles SET subrole_id = CASE WHEN role_id = ?2 THEN subrole_id END, role_id = ?2
      WHERE hero_id = ?1 AND valid_from = (SELECT MAX(valid_from) FROM ow_hero_roles WHERE hero_id = ?1)`).bind(heroId, roleId),
    db.prepare("INSERT INTO ow_hero_roles (hero_id, role_id) SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM ow_hero_roles WHERE hero_id = ?1)").bind(heroId, roleId),
  ];
  for (const r of rows) {
    stmts.push(db.prepare("UPDATE ow_heroes SET name = ?, slug = ?, aliases = ?, art_key = ? WHERE id = ? AND game_id = ?").bind(r.name, r.slug, r.aliases, r.art_key, r.id, gameId));
    stmts.push(...role(r.id, r.role_id));
  }
  for (const a of added) {
    const id = ulid();
    stmts.push(db.prepare("INSERT INTO ow_heroes (id, game_id, slug, name) VALUES (?, ?, ?, ?)").bind(id, gameId, a.slug, a.name));
    stmts.push(...role(id, a.role_id));
  }
  await db.batch(stmts);
}

// rows: [{ id, name, slug, mode_id, parts: [{ id, label, remove }], newParts: [label] }];
// added: [{ name, slug, mode_id, newParts }]. Throws when a removed part is
// still in use (the foreign key refuses).
export async function saveMaps(db, gameId, rows, added) {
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
    stmts.push(db.prepare("UPDATE ow_maps SET name = ?, slug = ?, mode_id = ?, aliases = ?, art_key = ? WHERE id = ? AND game_id = ?").bind(r.name, r.slug, r.mode_id, r.aliases, r.art_key, r.id, gameId));
    for (const p of r.parts) {
      stmts.push(p.remove ? db.prepare("DELETE FROM ow_map_parts WHERE id = ? AND map_id = ?").bind(p.id, r.id)
        : db.prepare("UPDATE ow_map_parts SET label = ? WHERE id = ? AND map_id = ?").bind(p.label, p.id, r.id));
    }
    addParts(r.id, r.newParts, r.nextOrdinal, new Set(r.partSlugs));
  }
  for (const a of added) {
    const id = ulid();
    stmts.push(db.prepare("INSERT INTO ow_maps (id, game_id, slug, name, mode_id) VALUES (?, ?, ?, ?, ?)").bind(id, gameId, a.slug, a.name, a.mode_id));
    addParts(id, a.newParts, 0, new Set());
  }
  await db.batch(stmts);
}

// Shorthand typed as "rein, hog" -> "rein, hog" (lowercase, trimmed, no repeats), or null.
export const cleanAliases = (s) => [...new Set(String(s ?? "").split(",").map((a) => a.trim().toLowerCase()).filter(Boolean))].join(", ") || null;
// An art key is blank (use the short name) or a slug-shaped word. Returns { value, ok }.
export const cleanArtKey = (s) => { const v = String(s ?? "").trim().toLowerCase(); return { value: v || null, ok: !v || SLUG.test(v) }; };

// modes, formats: [{ id, name, art_key }]; newModes, newFormats: [{ name, slug }].
export async function saveModes(db, gameId, modes, formats, newModes, newFormats) {
  const stmts = [
    ...modes.map((m) => db.prepare("UPDATE ow_game_modes SET name = ?, art_key = ? WHERE id = ? AND game_id = ?").bind(m.name, m.art_key ?? null, m.id, gameId)),
    ...formats.map((f) => db.prepare("UPDATE ow_game_formats SET name = ? WHERE id = ? AND game_id = ?").bind(f.name, f.id, gameId)),
    ...newModes.map((m) => db.prepare("INSERT INTO ow_game_modes (id, game_id, slug, name) VALUES (?, ?, ?, ?)").bind(ulid(), gameId, m.slug, m.name)),
    ...newFormats.map((f) => db.prepare("INSERT INTO ow_game_formats (id, game_id, slug, name, team_size, queue) VALUES (?, ?, ?, ?, ?, ?)").bind(ulid(), gameId, f.slug, f.name, /^(\d+)v\d+/.exec(f.slug)?.[1] ? Number(/^(\d+)v\d+/.exec(f.slug)[1]) : null, /_role$/.test(f.slug) ? "role" : /_open$/.test(f.slug) ? "open" : null)),
  ];
  await db.batch(stmts);
}
