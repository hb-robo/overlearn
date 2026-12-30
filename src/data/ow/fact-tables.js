// Defines the Overwatch fact tables an admin can see and edit, one entry each:
// which columns show, which can change, and which an automatic refresh also
// writes (sync: true; the refresh skips any the admin has edited by hand).
// ../fact-editor.js reads and saves them, pages/facts.js draws them.
//
// A table (def):
//   title, intro   what the page says
//   table, order   where the rows are, and their order
//   where, rows    a condition, or a whole query that gives each row its _id
//   editTable      the ow_fact_edits.table_name for hand edits, if it isn't `table`
//   per            { column, what }: one parent's rows at a time, e.g. one hero's
//   readOnly       shown, never edited
//   what           "hero": names and short names can't repeat
//   groups         (rows, env) => [{ title, role, rows }], a panel each
//   prefix         put before new-row field names, when two tables share a page
//   clash, inUse   what to say when the database refuses a repeat or a removal
//   add            { rows, cols, insert(db, id, values, perId) }: blank rows
//                  for new entries; insert returns one statement or several
//
// A column:
//   k              the column's name in the table
//   label          its heading on the page
//   type           ro (shown only), face (a picture), text, long, url, datetime,
//                  int, select, slug, aliases, artkey, list (comma separated),
//                  or children (rows of another table, described by child)
//   sync           a refresh writes it too
//   save           (db, rowId, value, at) => statements, when it isn't a plain column
//   nullable, max, min, options(row, env), num, blank, placeholder, cls, show
import { nowIso } from "../../lib/time.js";
import { slugOf } from "../../lib/text.js";
import { NAME_MAX } from "../reference-rows.ts";
import { addChildren } from "../fact-editor.js";
import { inForce, moveRoleStmts, setSubroleStmts } from "../role-groups.js";

const PER_HERO = { column: "hero_id", what: "hero" };
const artKey = { k: "art_key", label: "Art key", type: "artkey", max: NAME_MAX, nullable: true, placeholder: "same", cls: "mono u-w110" };
const newSlug = { k: "slug", label: "Short name", type: "slug", max: NAME_MAX, nullable: true, fromName: true, placeholder: "from the name", cls: "mono u-w190" };
const slug = { k: "slug", label: "Short name", type: "slug", max: NAME_MAX, cls: "mono u-w190" };
const aliases = { k: "aliases", label: "Nicknames", type: "aliases", max: 80, nullable: true, cls: "u-w150" };
const RETIRED = [["0", "In the queue"], ["1", "Retired"]];
const QUEUES = [["role", "role"], ["open", "open"]];

// Works out a new format's team size and queue when the admin types none: "5v5-role" is 5 and role.
const sizeOf = (slug) => { const m = /^(\d+)v\d+/.exec(slug); return m ? Number(m[1]) : null; };
const queueOf = (slug) => /[-_](role|open)$/.exec(slug)?.[1] ?? null;

// Selects each hero's current role and sub-role: { hero_id, role_id, subrole_id }.
const currentRolesSql = `SELECT m.entity_id AS _id, m.entity_id AS hero_id, m.group_id AS role_id,
  (SELECT s.group_id FROM entity_group_members s INNER JOIN entity_groups sg ON sg.id = s.group_id AND sg.kind = 'subrole'
   WHERE s.entity_id = m.entity_id AND ${inForce("s")}) AS subrole_id
  FROM entity_group_members m INNER JOIN entity_groups g ON g.id = m.group_id AND g.kind = 'role'
  WHERE ${inForce("m")}`;

// Groups rows into one panel per list entry whose id is in row[key]. Rows with no
// match go last, in a panel titled `none`.
const grouped = (rows, list, key, none) => [...list, { id: null, name: none }]
  .map(({ id, name }) => ({ id, title: name, rows: rows.filter((r) => (r[key] ?? null) === id) }))
  .filter((g) => g.rows.length);
const modeOptions = (row, env) => env.modeList.map((m) => [m.id, m.name]);
// A map's sides and sub-maps. Stadium rounds are on every map and not edited.
const PART = { table: "ow_map_parts", parent: "map_id", what: "part", max: NAME_MAX, shown: (p) => p.kind !== "round" };
const roleOptions = (row, env) => env.roleList.map((r) => [r.id, r.name]);

export const FACTS = {
  seasons: {
    title: "Seasons", table: "ow_seasons", order: "seq DESC",
    clash: "That clashes with an existing row (the same season or start time). Nothing was saved.",
    intro: "A season starts with its \"Season N\" patch (the watcher moves the start when that patch moves). Set a start by hand and the watcher leaves it alone. Pre-2026 seasons are era \"ow2\"; 2026 and later are named by the year.",
    cols: [
      { k: "era", label: "Era", type: "ro" }, { k: "number", label: "No.", type: "ro" }, { k: "seq", label: "Running no.", type: "ro" },
      { k: "name", label: "Name", type: "text", max: 60, nullable: true },
      { k: "starts_at", label: "Starts", type: "datetime", sync: true },
    ],
    add: { cols: [{ k: "era", label: "Era", type: "text", max: 12 }, { k: "number", label: "No.", type: "int", min: 1, max: 99 }, { k: "name", label: "Name", type: "text", max: 60, nullable: true }, { k: "starts_at", label: "Starts", type: "datetime" }],
      insert: (db, id, v) => db.prepare("INSERT INTO ow_seasons (id, era, number, seq, name, starts_at) VALUES (?1, ?2, ?3, (SELECT COALESCE(MAX(seq), 0) + 1 FROM ow_seasons), ?4, ?5)").bind(id, v.era, v.number, v.name, v.starts_at) },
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
    title: "Hero sub-roles", table: "entity_group_members", editTable: "ow_heroes", rows: currentRolesSql, order: "hero_id", count: `SELECT COUNT(*) AS n FROM (${currentRolesSql})`,
    intro: "Each hero's current sub-role, from OverFast; one you set by hand is kept until you tick \"use synced\". The role itself is changed on the heroes editor; a role change starts a new role history row.",
    cols: [{ k: "hero_id", label: "Hero", type: "ro", show: (r, env) => env.heroes.get(r.hero_id) }, { k: "role_id", label: "Role", type: "ro", show: (r, env) => env.roles.get(r.role_id) },
      { k: "subrole_id", label: "Sub-role", type: "select", nullable: true, sync: true, save: (db, heroId, subroleId) => setSubroleStmts(db, heroId, subroleId), options: (r, env) => env.subroles.filter((s) => s.parent_id === r.role_id).map((s) => [s.id, s.name]) }],
  },
  abilities: {
    title: "Abilities", table: "ow_abilities", order: "slot, name", per: PER_HERO,
    intro: "Each hero's abilities, refreshed from the game's art source after patches. Fields you edit by hand are kept through refreshes; tick \"use synced\" to hand one back.",
    cols: [
      { k: "name", label: "Name", type: "text", max: 60, sync: true }, { k: "slot", label: "Slot", type: "text", max: 20, nullable: true },
      { k: "description", label: "Description", type: "long", max: 1200, nullable: true, sync: true }, { k: "icon_url", label: "Icon", type: "url", nullable: true, sync: true },
      { k: "valid_from", label: "From", type: "datetime" }, { k: "valid_until", label: "Until", type: "datetime", nullable: true },
    ],
    add: { cols: [{ k: "name", label: "Name", type: "text", max: 60 }, { k: "slot", label: "Slot", type: "text", max: 20, nullable: true }, { k: "description", label: "Description", type: "long", max: 1200, nullable: true }, { k: "icon_url", label: "Icon", type: "url", nullable: true }],
      insert: (db, id, v, hero) => db.prepare("INSERT INTO ow_abilities (id, hero_id, slug, name, slot, description, icon_url, valid_from, first_seen_at, last_seen_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?8)").bind(id, hero, slugOf(v.name), v.name, v.slot, v.description, v.icon_url, nowIso()),
      slug: (v) => slugOf(v.name) },
  },
  perks: {
    title: "Perks", table: "ow_perks", order: "tier, name", per: PER_HERO,
    intro: "Each hero's minor and major perks, refreshed from the game's art source after patches. Fields you edit by hand are kept through refreshes; tick \"use synced\" to hand one back.",
    cols: [
      { k: "name", label: "Name", type: "text", max: 60, sync: true }, { k: "tier", label: "Tier", type: "select", options: () => [["minor", "minor"], ["major", "major"]], sync: true },
      { k: "description", label: "Description", type: "long", max: 1200, nullable: true, sync: true }, { k: "icon_url", label: "Icon", type: "url", nullable: true, sync: true },
      { k: "valid_from", label: "From", type: "datetime" }, { k: "valid_until", label: "Until", type: "datetime", nullable: true },
    ],
    add: { cols: [{ k: "name", label: "Name", type: "text", max: 60 }, { k: "tier", label: "Tier", type: "select", options: () => [["minor", "minor"], ["major", "major"]] }, { k: "description", label: "Description", type: "long", max: 1200, nullable: true }, { k: "icon_url", label: "Icon", type: "url", nullable: true }],
      insert: (db, id, v, hero) => db.prepare("INSERT INTO ow_perks (id, hero_id, slug, name, tier, description, icon_url, valid_from, first_seen_at, last_seen_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, ?8)").bind(id, hero, slugOf(v.name), v.name, v.tier, v.description, v.icon_url, nowIso()),
      slug: (v) => slugOf(v.name) },
  },
  "stadium-powers": {
    title: "Stadium powers", table: "ow_stadium_powers", order: "name", per: PER_HERO,
    intro: "Each hero's Stadium powers, refreshed from OverFast after patches. Fields you edit by hand are kept through refreshes; tick \"use synced\" to hand one back.",
    cols: [
      { k: "name", label: "Name", type: "text", max: 60, sync: true },
      { k: "description", label: "Description", type: "long", max: 1200, nullable: true, sync: true }, { k: "icon_url", label: "Icon", type: "url", nullable: true, sync: true },
      { k: "valid_from", label: "From", type: "datetime" }, { k: "valid_until", label: "Until", type: "datetime", nullable: true },
    ],
  },
  // Read-only: these are measured rates, so there is nothing for an admin to correct.
  "hero-stats": {
    title: "Hero stats", table: "ow_hero_stats", per: PER_HERO, readOnly: true,
    idExpr: "platform || gamemode || region || rank_slug", order: "platform DESC, gamemode, rank_slug <> 'all', (SELECT r.ordinal FROM ow_ranks r WHERE r.slug = rank_slug), region",
    where: `day = (SELECT max(x.day) FROM ow_hero_stats x WHERE x.hero_id = ow_hero_stats.hero_id AND x.platform = ow_hero_stats.platform
      AND x.gamemode = ow_hero_stats.gamemode AND x.region = ow_hero_stats.region AND x.rank_slug = ow_hero_stats.rank_slug)`,
    intro: "How often each hero is picked, wins and is banned across all players, in percent. Role queue only, read from OverFast about once a week; this is the latest reading. Grandmaster includes Champion.",
    cols: [
      { k: "platform", label: "Platform", type: "ro" }, { k: "gamemode", label: "Mode", type: "ro" }, { k: "rank_slug", label: "Rank", type: "ro" }, { k: "region", label: "Region", type: "ro" },
      { k: "pickrate", label: "Pick %", type: "ro" }, { k: "winrate", label: "Win %", type: "ro" }, { k: "banrate", label: "Ban %", type: "ro" }, { k: "day", label: "Read", type: "ro" },
    ],
  },

  // ---- tables with a page of their own (EDITORS below) ----

  heroes: {
    title: "Heroes", table: "ow_heroes", order: "name", what: "hero",
    rows: `SELECT h.*, h.id AS _id, c.role_id FROM ow_heroes h LEFT JOIN (${currentRolesSql}) c ON c.hero_id = h.id`,
    groups: (rows, env) => grouped(rows, env.roleList, "role_id", "No role").map((g) => ({ ...g, role: g.id && g.title.toLowerCase() })),
    cols: [
      { k: "face", label: "", type: "face", face: "hero" },
      { k: "name", label: "Name", type: "text", max: NAME_MAX, sync: true, cls: "u-w200" },
      slug, aliases, artKey,
      // A move is dated: the old role and sub-role end now and the new role starts.
      { k: "role_id", label: "Role", type: "select", sync: true, options: roleOptions, save: moveRoleStmts },
    ],
    add: {
      rows: 4,
      cols: [{ k: "name", label: "Name", type: "text", max: NAME_MAX, cls: "u-w200" }, newSlug, aliases, artKey, { k: "role_id", label: "Role", type: "select", options: roleOptions }],
      insert: (db, id, v) => [
        db.prepare("INSERT INTO ow_heroes (id, slug, name, aliases, art_key) VALUES (?, ?, ?, ?, ?)").bind(id, v.slug, v.name, v.aliases, v.art_key),
        ...moveRoleStmts(db, id, v.role_id, nowIso()),
      ],
    },
  },
  maps: {
    title: "Maps", table: "ow_maps", order: "name", what: "map",
    inUse: "A part you removed is still used by a game or a cue. Rename it instead; nothing was saved.",
    groups: (rows, env) => grouped(rows, env.modeList, "mode_id", "No mode"),
    cols: [
      { k: "face", label: "", type: "face", face: "map" },
      { k: "name", label: "Name", type: "text", max: NAME_MAX, sync: true },
      slug, aliases, artKey,
      { k: "mode_id", label: "Mode", type: "select", sync: true, options: modeOptions },
      { k: "parts", label: "Parts", type: "children", child: PART },
    ],
    add: {
      rows: 3,
      cols: [{ k: "name", label: "Name", type: "text", max: NAME_MAX }, newSlug, aliases, artKey, { k: "mode_id", label: "Mode", type: "select", options: modeOptions },
        { k: "parts", label: "Parts", type: "list", what: "part", max: NAME_MAX, nullable: true, placeholder: "parts, comma separated", cls: "u-w220" }],
      insert: (db, id, v) => [
        db.prepare("INSERT INTO ow_maps (id, slug, name, mode_id, aliases, art_key) VALUES (?, ?, ?, ?, ?, ?)").bind(id, v.slug, v.name, v.mode_id, v.aliases, v.art_key),
        ...addChildren(db, PART, id, v.parts ?? []),
      ],
    },
  },
  modes: {
    title: "Modes", table: "ow_game_modes", order: "name", what: "mode",
    cols: [
      { k: "face", label: "", type: "face", face: "map" },
      { k: "name", label: "Name", type: "text", max: NAME_MAX, sync: true, cls: "u-w200" },
      { k: "slug", label: "Short name", type: "ro", cls: "tiny mono muted" },
      artKey,
      { k: "retired", label: "Queue", type: "select", num: true, sync: true, options: () => RETIRED },
    ],
    add: {
      rows: 2,
      cols: [{ k: "name", label: "Name", type: "text", max: NAME_MAX, cls: "u-w200" }, newSlug, artKey, { k: "retired", label: "Queue", type: "select", num: true, options: () => RETIRED }],
      insert: (db, id, v) => db.prepare("INSERT INTO ow_game_modes (id, slug, name, art_key, retired) VALUES (?, ?, ?, ?, ?)").bind(id, v.slug, v.name, v.art_key, v.retired),
    },
  },
  formats: {
    title: "Queue formats", table: "ow_game_formats", order: "name", what: "format", prefix: "formats_",
    cols: [
      { k: "name", label: "Name", type: "text", max: NAME_MAX, cls: "u-w200" },
      { k: "slug", label: "Short name", type: "ro", cls: "tiny mono muted" },
      { k: "team_size", label: "Team size", type: "int", min: 1, max: 12 },
      { k: "queue", label: "Queue", type: "select", nullable: true, options: () => QUEUES },
    ],
    add: {
      rows: 2,
      cols: [{ k: "name", label: "Name", type: "text", max: NAME_MAX, cls: "u-w200" }, newSlug, { k: "team_size", label: "Team size", type: "int", min: 1, max: 12, nullable: true, placeholder: "from the name" }, { k: "queue", label: "Queue", type: "select", nullable: true, blank: "from the name", options: () => QUEUES }],
      insert: (db, id, v) => db.prepare("INSERT INTO ow_game_formats (id, slug, name, team_size, queue) VALUES (?, ?, ?, ?, ?)").bind(id, v.slug, v.name, v.team_size ?? sizeOf(v.slug), v.queue ?? queueOf(v.slug)),
    },
  },
};

// Editors at /reference/<key>/edit: the tables on the page, saved as one form.
export const EDITORS = {
  heroes: {
    title: "Heroes", defs: [FACTS.heroes],
    intro: "Names and roles follow OverFast; one you change here stays as you set it until you tick \"use synced\". Rename heroes, move one to another role, or add a new one; a new hero has the same fields as an existing one. Nicknames are what else the quick log accepts for the hero (comma separated). The short name is the hero's slug (filled in from the name when left blank on a new hero); the art key is the name the art source (OverFast) uses for them, and only needs filling in when it differs from the short name. Heroes can't be deleted, because games and cues point at them. A hero's sub-role is set on the Hero sub-roles table, and hero groups on the Heroes page.",
  },
  maps: {
    title: "Maps", defs: [FACTS.maps],
    intro: "Names and modes follow OverFast; one you change here stays as you set it until you tick \"use synced\". Rename maps, move one to another mode, edit its parts (sides or sub-maps), or add a map; a new map has the same fields as an existing one. Nicknames are what else the quick log accepts for the map (the short name is filled in from the name when left blank on a new map); the art key is the name the art source uses for its banner, needed only when it differs from the short name. Removing a part works only while no game or cue uses it; otherwise rename it. Stadium rounds (R1 to R7) are on every map and aren't edited here. Maps can't be deleted, because games point at them.",
  },
  modes: {
    title: "Modes and formats", defs: [FACTS.modes, FACTS.formats],
    intro: "A mode's name and whether it is in the queue follow OverFast; one you change here stays as you set it until you tick \"use synced\". Rename modes and queue formats, or add one. A retired mode keeps its maps for the day it returns, but they are left out of the log and cue map pickers. A mode's icon comes from the game's art source by its short name, or by the art key if you set one. Team size and queue drive the summary filters; a new format's team size and queue come from its name (\"5v5 role\") when left blank. Modes and formats can't be deleted, because games point at them.",
  },
};

// Loads the roles, sub-roles, heroes and modes that a table's columns and dropdowns use.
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
