// Loads Overwatch's heroes, maps, modes, formats, groups, ranks and situations from
// D1, once per request. They are small (~50 heroes, ~40 maps), so pages look names
// up in memory instead of joining.
import { resolveName } from "../../lib/match.js";
import { memberAt } from "../../lib/member-at.js";
import { splitRefs } from "../../lib/refs.js";
import { MAIN_QUEUE_USES } from "./map-uses.ts";

// Returns the hero groups with no owner (roles, sub-roles and curated groups) and the
// custom groups that userId owns. With userId null (signed out), no custom groups.
export async function loadRef(db, gameId, userId = null) {
  const q = (sql) => db.prepare(sql).bind(gameId);
  const [heroes, maps, modes, formats, groups, members, parts, mapGroups, mapGroupMembers, situations, ranks, divisions] = await db.batch([
    db.prepare("SELECT id, slug, name, aliases, art_key, portrait_url FROM ow_heroes ORDER BY name"),
    // retired = 1 hides the map from the pickers: its mode is retired, or none of its
    // uses is "standard" or "stadium".
    db.prepare(`SELECT m.id, m.slug, m.name, m.mode_id, m.aliases, m.art_key, m.screenshot_url,
        (o.retired OR (m.uses IS NOT NULL AND NOT EXISTS (SELECT 1 FROM json_each(m.uses) u WHERE u.value IN (${MAIN_QUEUE_USES.map((use) => `'${use}'`).join(", ")})))) AS retired
       FROM ow_maps m JOIN ow_game_modes o ON o.id = m.mode_id ORDER BY m.name`),
    db.prepare("SELECT id, slug, name, art_key, icon_url, retired, offers_situations FROM ow_game_modes ORDER BY name"),
    db.prepare("SELECT id, slug, name, team_size, queue FROM ow_game_formats ORDER BY name"),
    q("SELECT id, kind, name, owner_id, parent_id, ordinal, (SELECT f.icon_url FROM ow_role_facts f WHERE f.group_id = entity_groups.id) AS icon_url FROM entity_groups WHERE member_kind = 'hero' AND game_id = ? AND archived_at IS NULL ORDER BY kind, name"),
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
  const groupList = groups.results.filter((g) => !g.owner_id || g.owner_id === userId);
  const seen = new Set(groupList.map((g) => g.id));
  const memberList = members.results.filter((m) => seen.has(m.group_id));
  const heroList = heroes.results;
  const mapList = maps.results;
  const modeList = modes.results;
  const partList = parts.results;

  // Attack, Defense and overtime (ow_situations) are the same on every map, but picks
  // and cues are saved per map. So each map whose mode has offers_situations = 1 gets
  // them after its own ow_map_parts rows, marked situation: true.
  const sideModes = new Set(modeList.filter((m) => m.offers_situations).map((m) => m.id));
  for (const m of mapList) {
    if (!sideModes.has(m.mode_id)) continue;
    for (const s of situations.results) partList.push({ id: s.id, map_id: m.id, slug: s.slug, label: s.name, situation: true, kind: s.kind });
  }

  const byId = new Map();
  for (const list of [heroList, mapList, modeList, formats.results, groupList, partList, mapGroups.results]) {
    for (const r of list) byId.set(r.id, r);
  }

  // Each map group's map ids. A group with an ow_map_group_modes row has every map of
  // that mode; any other has the maps in entity_group_members.
  const picked = new Map();
  for (const m of mapGroupMembers.results) picked.set(m.group_id, [...(picked.get(m.group_id) ?? []), m.map_id]);
  const mapGroupMaps = new Map(mapGroups.results.map((g) => [g.id, g.mode_id ? mapList.filter((m) => m.mode_id === g.mode_id).map((m) => m.id) : picked.get(g.id) ?? []]));

  // Returns the name for an id, or several joined with "or" ("Ana or Kiriko").
  const name = (id) => {
    if (Array.isArray(id) || (id && String(id).includes(","))) {
      const ids = splitRefs(id);
      if (!ids.length) return null;
      if (ids.length > 1) return ids.map((x) => name(x) ?? "?").join(" or ");
      id = ids[0];
    }
    const r = id && byId.get(id);
    return r ? r.name ?? r.label : null;
  };

  // Roles by entity_groups.ordinal, not alphabetical: Tank, Damage, Support.
  const roles = groupList.filter((g) => g.kind === "role").sort((a, b) => (a.ordinal ?? 99) - (b.ordinal ?? 99) || a.name.localeCompare(b.name));
  // Each hero's current role and sub-role, for the tags the quick log shows.
  const currentGroupOf = (groupNames) => {
    const of = new Map();
    for (const m of memberList) if (groupNames.has(m.group_id) && memberAt(m)) of.set(m.hero_id, groupNames.get(m.group_id));
    return of;
  };
  const roleOf = currentGroupOf(new Map(roles.map((g) => [g.id, g.name])));
  const subroleOf = currentGroupOf(new Map(groupList.filter((g) => g.kind === "subrole").map((g) => [g.id, g.name])));

  const aliasList = (r) => String(r.aliases ?? "").split(",").map((a) => a.trim().toLowerCase()).filter(Boolean);
  const heroEntries = heroList.map((h) => ({ id: h.id, name: h.name, tag: roleOf.get(h.id) ?? "", aliases: aliasList(h) }));
  const mapEntries = mapList.map((m) => ({ id: m.id, name: m.name, tag: name(m.mode_id) ?? "", aliases: aliasList(m) }));

  // Parts a hero can be logged on for a map: Stadium rounds in Stadium, the
  // map's sub-maps or points otherwise (ow_map_parts.kind says which).
  const isRound = (p) => p.kind === "round";
  const partsFor = (mapId, stadium = false) => partList.filter((p) => p.map_id === mapId && isRound(p) === !!stadium);

  const byName = (entries) => new Map(entries.map((e) => [e.name, e]));
  const heroByName = byName(heroEntries);
  const mapByName = byName(mapEntries);

  return {
    heroes: heroList,
    maps: mapList,
    modes: modeList,
    formats: formats.results,
    groups: groupList,
    members: memberList,
    parts: partList,
    mapGroups: mapGroups.results,
    mapGroupMaps,
    // Competitive ranks lowest first, and how many divisions each has.
    ranks: ranks.results,
    rankLadder: { tiers: ranks.results.map((r) => r.slug), divisions: divisions.results[0]?.n ?? 5 },
    roles,
    roleOf,
    subroleOf,
    byId,
    name,
    aliasList,
    heroEntries,
    mapEntries,
    isRound,
    partsFor,
    // "ana" / "Soldier: 76" / "s76" / "jpc" -> hero row (best match), or null.
    findHero: (s) => byId.get(heroByName.get(resolveName(s, heroEntries))?.id) ?? null,
    findMap: (s) => byId.get(mapByName.get(resolveName(s, mapEntries))?.id) ?? null,
  };
}
