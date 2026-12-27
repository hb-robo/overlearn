// Reference data for one game, loaded once per request: small (OW has ~50
// heroes, ~40 maps), so pages resolve names in memory instead of joining.
export async function currentGame(db, slug) {
  const sql = slug ? "SELECT * FROM games WHERE slug = ?" : "SELECT * FROM games ORDER BY created_at, slug LIMIT 1";
  const stmt = db.prepare(sql);
  return (slug ? stmt.bind(slug) : stmt).first();
}

import { resolveName } from "../lib/match.js";
import { splitRefs } from "../lib/refs.js";
import { memberAt } from "../lib/member-at.js";

// Custom hero groups belong to one user: only that user's (and the system
// and curated ones) are loaded. Signed out (userId null) sees no custom
// groups.
export async function loadRef(db, gameId, userId = null) {
  const q = (sql) => db.prepare(sql).bind(gameId);
  const [heroes, maps, modes, formats, groups, members, parts, mapGroups, mapGroupMembers, situations, ranks, divisions] = await db.batch([
    db.prepare("SELECT id, slug, name, aliases, art_key FROM ow_heroes ORDER BY name"),
    db.prepare("SELECT m.id, m.slug, m.name, m.mode_id, m.aliases, m.art_key, (SELECT o.retired FROM ow_game_modes o WHERE o.id = m.mode_id) AS retired FROM ow_maps m ORDER BY m.name"),
    db.prepare("SELECT id, slug, name, art_key, retired, offers_situations FROM ow_game_modes ORDER BY name"),
    db.prepare("SELECT id, slug, name, team_size, queue FROM ow_game_formats ORDER BY name"),
    q("SELECT id, kind, name, owner_id, parent_id, ordinal FROM entity_groups WHERE member_kind = 'hero' AND game_id = ? AND archived_at IS NULL ORDER BY kind, name"),
    q(`SELECT m.group_id, m.entity_id AS hero_id, m.valid_from, m.valid_until, m.only_when FROM entity_group_members m
       JOIN entity_groups g ON g.id = m.group_id WHERE g.member_kind = 'hero' AND g.game_id = ?`),
    db.prepare(`SELECT p.id, p.map_id, p.slug, p.label, p.kind FROM ow_map_parts p JOIN ow_maps m ON m.id = p.map_id
       ORDER BY m.name, p.ordinal, p.label`),
    q(`SELECT g.id, mm.mode_id, g.name FROM entity_groups g LEFT JOIN ow_map_group_modes mm ON mm.group_id = g.id
       WHERE g.member_kind = 'map' AND g.game_id = ? AND g.archived_at IS NULL ORDER BY (mm.mode_id IS NULL), g.name`),
    q(`SELECT m.group_id, m.entity_id AS map_id FROM entity_group_members m JOIN entity_groups g ON g.id = m.group_id
       WHERE g.member_kind = 'map' AND g.game_id = ?`),
    db.prepare("SELECT id, slug, name, kind FROM ow_situations ORDER BY ordinal"),
    db.prepare("SELECT slug, name FROM ow_ranks ORDER BY ordinal"),
    db.prepare("SELECT COUNT(*) AS n FROM ow_rank_divisions"),
  ]);
  const ref = {
    heroes: heroes.results,
    maps: maps.results,
    modes: modes.results,
    formats: formats.results,
    groups: groups.results.filter((g) => !g.owner_id || g.owner_id === userId),
    members: [],
    parts: parts.results,
    mapGroups: mapGroups.results,
    // Competitive ranks lowest first, and how many divisions each has.
    ranks: ranks.results,
    rankLadder: { tiers: ranks.results.map((r) => r.slug), divisions: divisions.results[0]?.n ?? 5 },
  };
  // Sides and the clutch-time swap are game-wide (ow_situations), but a pick
  // is logged and a cue scoped per map, so every map of a mode that has them
  // lists them after its own parts. Those entries carry situation: true.
  const sideModes = new Set(ref.modes.filter((m) => m.offers_situations).map((m) => m.id));
  for (const m of ref.maps) {
    if (!sideModes.has(m.mode_id)) continue;
    for (const s of situations.results) ref.parts.push({ id: s.id, map_id: m.id, slug: s.slug, label: s.name, situation: true, kind: s.kind });
  }
  const seen = new Set(ref.groups.map((g) => g.id));
  ref.members = members.results.filter((m) => seen.has(m.group_id));
  ref.byId = new Map();
  for (const k of ["heroes", "maps", "modes", "formats", "groups", "parts", "mapGroups"]) {
    for (const r of ref[k]) ref.byId.set(r.id, r);
  }
  // Maps in each map group: a mode group is every map of its mode.
  const picked = new Map();
  for (const m of mapGroupMembers.results) picked.set(m.group_id, [...(picked.get(m.group_id) ?? []), m.map_id]);
  ref.mapGroupMaps = new Map(ref.mapGroups.map((g) => [g.id, g.mode_id ? ref.maps.filter((m) => m.mode_id === g.mode_id).map((m) => m.id) : picked.get(g.id) ?? []]));
  // One name, or several joined with "or" ("Ana or Kiriko").
  ref.name = (id) => {
    if (Array.isArray(id) || (id && String(id).includes(","))) {
      const ids = splitRefs(id);
      if (!ids.length) return null;
      if (ids.length > 1) return ids.map((x) => ref.name(x) ?? "?").join(" or ");
      id = ids[0];
    }
    const r = id && ref.byId.get(id);
    return r ? r.name ?? r.label : null;
  };
  // Role of each hero (from role groups) and mode of each map, for the tags
  // the quick log shows next to suggestions.
  // Roles in their own order (ordinal), not alphabetical: Tank, Damage, Support.
  ref.roles = ref.groups.filter((g) => g.kind === "role").sort((a, b) => (a.ordinal ?? 99) - (b.ordinal ?? 99) || a.name.localeCompare(b.name));
  const roleGroups = new Map(ref.roles.map((g) => [g.id, g.name]));
  ref.roleOf = new Map();
  for (const m of ref.members) if (roleGroups.has(m.group_id) && memberAt(m)) ref.roleOf.set(m.hero_id, roleGroups.get(m.group_id));
  const subGroups = new Map(ref.groups.filter((g) => g.kind === "subrole").map((g) => [g.id, g.name]));
  ref.subroleOf = new Map();
  for (const m of ref.members) if (subGroups.has(m.group_id) && memberAt(m)) ref.subroleOf.set(m.hero_id, subGroups.get(m.group_id));
  const aliasList = (r) => String(r.aliases ?? "").split(",").map((a) => a.trim().toLowerCase()).filter(Boolean);
  ref.aliasList = aliasList;
  ref.heroEntries = ref.heroes.map((h) => ({ id: h.id, name: h.name, tag: ref.roleOf.get(h.id) ?? "", aliases: aliasList(h) }));
  ref.mapEntries = ref.maps.map((m) => ({ id: m.id, name: m.name, tag: ref.name(m.mode_id) ?? "", aliases: aliasList(m) }));
  // Parts a hero can be logged on for a map: Stadium rounds in Stadium,
  // the map's sub-maps or points otherwise (ow_map_parts.kind says which).
  ref.isRound = (p) => p.kind === "round";
  ref.partsFor = (mapId, stadium = false) => ref.parts.filter((p) => p.map_id === mapId && ref.isRound(p) === !!stadium);
  const byName = (entries) => new Map(entries.map((e) => [e.name, e]));
  const heroByName = byName(ref.heroEntries);
  const mapByName = byName(ref.mapEntries);
  // "ana" / "Soldier: 76" / "s76" / "jpc" -> hero row (best match), or null.
  ref.findHero = (s) => ref.byId.get(heroByName.get(resolveName(s, ref.heroEntries))?.id) ?? null;
  ref.findMap = (s) => ref.byId.get(mapByName.get(resolveName(s, ref.mapEntries))?.id) ?? null;
  return ref;
}

// A scope ref (hero id or group id) matches a set of hero ids. Group
// membership counts from valid_from until valid_until, so old games keep their old groups.
// full: only members that always count, not partial ones (only_when set:
// Kiriko is a speed support only during her ult).
export function refMatches(ref, scopeRef, heroIds, at, { full = false } = {}) {
  const ids = splitRefs(scopeRef);
  if (!ids.length) return true;
  return ids.some(
    (one) => heroIds.includes(one) || ref.members.some((m) => m.group_id === one && heroIds.includes(m.hero_id) && memberAt(m, at) && !(full && m.only_when)),
  );
}

// Does a cue's map scope (a map, a map group, or a list of them) fit this map?
export function mapMatches(ref, mapScope, mapId) {
  const ids = splitRefs(mapScope);
  if (!ids.length) return true;
  return ids.some((one) => one === mapId || ref.mapGroupMaps?.get(one)?.includes(mapId));
}

// Do two hero-or-group refs share a hero? Either alone (a hero id, or a
// group id) works; null/empty overlaps nothing.
export function refsOverlap(ref, a, b) {
  if (!splitRefs(a).length || !splitRefs(b).length) return false;
  const heroes = (list) => splitRefs(list).flatMap((id) => (ref.heroes.some((h) => h.id === id) ? [id] : ref.members.filter((m) => m.group_id === id).map((m) => m.hero_id)));
  const want = new Set(heroes(a));
  return heroes(b).some((h) => want.has(h));
}

// The partial members of a group among heroIds, as { hero_id, only_when }.
export function partialMembers(ref, scopeRef, heroIds, at) {
  const ids = splitRefs(scopeRef);
  if (!ids.length) return [];
  return ref.members.filter((m) => ids.includes(m.group_id) && m.only_when && heroIds.includes(m.hero_id) && memberAt(m, at));
}

// "Kiriko (ult)": a partial member as the pages show it.
export const partialLabel = (ref, m) => `${ref.name(m.hero_id)} (${m.only_when})`;
