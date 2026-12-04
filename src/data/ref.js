// Reference data for one game, loaded once per request: small (OW has ~50
// heroes, ~40 maps), so pages resolve names in memory instead of joining.
export async function currentGame(db, slug) {
  const sql = slug ? "SELECT * FROM games WHERE slug = ?" : "SELECT * FROM games ORDER BY created_at, slug LIMIT 1";
  const stmt = db.prepare(sql);
  return (slug ? stmt.bind(slug) : stmt).first();
}

export async function loadRef(db, gameId) {
  const q = (sql) => db.prepare(sql).bind(gameId);
  const [heroes, maps, modes, formats, groups, members, parts] = await db.batch([
    q("SELECT id, slug, name FROM heroes WHERE game_id = ? ORDER BY name"),
    q("SELECT id, slug, name, mode_id FROM maps WHERE game_id = ? ORDER BY name"),
    q("SELECT id, slug, name FROM game_modes WHERE game_id = ? ORDER BY name"),
    q("SELECT id, slug, name FROM game_formats WHERE game_id = ? ORDER BY name"),
    q("SELECT id, kind, name, owner_id FROM hero_groups WHERE game_id = ? AND archived_at IS NULL ORDER BY kind, name"),
    q(`SELECT m.group_id, m.hero_id, m.valid_from FROM hero_group_members m
       JOIN hero_groups g ON g.id = m.group_id WHERE g.game_id = ?`),
    q(`SELECT p.id, p.map_id, p.slug, p.label FROM map_parts p JOIN maps m ON m.id = p.map_id
       WHERE m.game_id = ? ORDER BY m.name, p.label`),
  ]);
  const ref = {
    heroes: heroes.results,
    maps: maps.results,
    modes: modes.results,
    formats: formats.results,
    groups: groups.results,
    members: members.results,
    parts: parts.results,
  };
  ref.byId = new Map();
  for (const k of ["heroes", "maps", "modes", "formats", "groups", "parts"]) {
    for (const r of ref[k]) ref.byId.set(r.id, r);
  }
  ref.name = (id) => {
    const r = id && ref.byId.get(id);
    return r ? r.name ?? r.label : null;
  };
  // "ana" / "Soldier: 76" / "soldier-76" -> hero row.
  const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");
  const heroByKey = new Map();
  for (const h of ref.heroes) {
    heroByKey.set(norm(h.name), h);
    heroByKey.set(norm(h.slug), h);
  }
  ref.findHero = (s) => heroByKey.get(norm(s)) ?? null;
  return ref;
}

// A scope ref (hero id or group id) matches a set of hero ids. Group
// membership counts from valid_from, so old games keep their old groups.
export function refMatches(ref, scopeRef, heroIds, at) {
  if (!scopeRef) return true;
  if (heroIds.includes(scopeRef)) return true;
  return ref.members.some((m) => m.group_id === scopeRef && heroIds.includes(m.hero_id) && (!at || m.valid_from <= at));
}

// Options for a "hero or group" select: value is the id, "" = any.
export function scopeOptions(ref, anyLabel) {
  return [
    { value: "", label: anyLabel },
    ...ref.groups.map((g) => ({ value: g.id, label: `${g.name} (${g.kind === "role" ? "role" : "group"})` })),
    ...ref.heroes.map((h) => ({ value: h.id, label: h.name })),
  ];
}
