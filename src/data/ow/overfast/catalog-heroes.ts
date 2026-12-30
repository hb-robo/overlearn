/**
 * Makes our heroes match OverFast's /heroes. OverFast decides every field it
 * sends, unless an admin set ours by hand:
 *
 *   key                         slug for a new hero, and art_key where they differ
 *   name, portrait, gamemodes   columns of ow_heroes
 *   role, subrole               dated group memberships, so old games keep the old role
 *
 * /heroes has no other fields; sync-kits.ts reads the rest from each hero's page.
 */
import { insertRowStatement, runInBatches, selectRows } from "../../../lib/db.ts";
import { getJsonList } from "../../../lib/fetch-json.ts";
import { httpsUrl, json } from "../../../lib/json-fields.ts";
import { flattenString, nameFromKey, slugOf } from "../../../lib/text.js";
import { ulid } from "../../../lib/ulid.js";
import { artKeyFor, indexBySlug } from "../../reference-rows.ts";
import { moveRoleStmts, moveSubroleStmts } from "../../role-groups.js";
import type { EntityGroupRow } from "../../rows.js";
import type { OwHeroRow } from "../rows.js";
import { OVERFAST_BASE_URI, type OverfastHero } from "./api.ts";
import {
  type CatalogRun,
  saveSyncedStatement,
  updateChangedStatements
} from "./catalog-run.ts";

// A new hero's role starts at the beginning of time (see moveRoleStmts), so
// their sub-role does too. Otherwise older games would find a role but no sub-role.
const NEW_HERO_SUBROLE_START: string = "1970-01-01T00:00:00Z";

/** A role or sub-role; parent_id is a sub-role's role */
type HeroGroup = Pick<EntityGroupRow, "id" | "slug" | "parent_id">;

/** One of our heroes, with their current role and sub-role as OverFast's keys */
interface SavedHero extends OwHeroRow {
  role: string | null;
  subrole: string | null;
}

/**
 * Everything we have saved that OverFast's /heroes can change
 */
interface Roster {
  heroes: Map<string, SavedHero>; // by flattened slug or art_key
  roles: Map<string, HeroGroup>; // by OverFast's key, e.g. "tank"
  subroles: Map<string, HeroGroup>; // by OverFast's key, e.g. "flanker"
}

/**
 * Loads our heroes, roles and sub-roles
 */
async function loadRoster(db: D1Database): Promise<Roster> {
  const currentGroup = (kind: "role" | "subrole") => `
    SELECT g.slug FROM entity_group_members m
    INNER JOIN entity_groups g ON g.id = m.group_id
    WHERE m.entity_id = h.id AND m.valid_until IS NULL AND g.kind = '${kind}'`;
  const heroes: SavedHero[] = await selectRows<SavedHero>(
    db,
    `SELECT h.*, (${currentGroup("role")}) AS role, (${currentGroup("subrole")}) AS subrole
     FROM ow_heroes h`
  );

  const loadGroups = async (kind: "role" | "subrole"): Promise<Map<string, HeroGroup>> => {
    const groups: HeroGroup[] = await selectRows<HeroGroup>(
      db, "SELECT id, slug, parent_id FROM entity_groups WHERE kind = ? AND slug IS NOT NULL", kind
    );
    return new Map(groups.map((group) => [group.slug as string, group]));
  };
  return {
    heroes: indexBySlug(heroes),
    roles: await loadGroups("role"),
    subroles: await loadGroups("subrole")
  };
}

/**
 * Turns OverFast's name, portrait and gamemodes into our columns
 */
function heroColumns(hero: OverfastHero) {
  return {
    name: hero.name,
    portrait_url: httpsUrl(hero.portrait),
    gamemodes: json(hero.gamemodes)
  };
}

/**
 * Builds the statement that adds the hero's sub-role under their role, or none
 * if we have it. Adds it to the roster too, so later heroes in the run share it.
 */
function newSubroleStatements(
  { db, report }: CatalogRun,
  roster: Roster,
  role: HeroGroup,
  { subrole }: OverfastHero
): D1PreparedStatement[] {
  if (!subrole || roster.subroles.has(subrole)) return [];

  const id: string = ulid();
  roster.subroles.set(subrole, { id, slug: subrole, parent_id: role.id });
  report.unknown.push(`new sub-role ${subrole} added`);
  return [
    db
      .prepare(`
        INSERT INTO entity_groups (id, owner_id, game_id, kind, member_kind, name, slug, parent_id)
        VALUES (?, NULL, (SELECT g.id FROM ow_game AS g), 'subrole', 'hero', ?, ?, ?)
        `
      )
      .bind(id, nameFromKey(subrole), subrole, role.id)
  ];
}

/**
 * Returns the hero's sub-role, or undefined if OverFast sent none. A sub-role
 * has only one role, so this reports a hero who has it under another and
 * returns undefined: the role that had the sub-role first keeps it.
 */
function subroleFor(
  { report }: CatalogRun,
  roster: Roster,
  role: HeroGroup,
  hero: OverfastHero
): HeroGroup | undefined {
  const subrole: HeroGroup | undefined = roster.subroles.get(hero.subrole);
  if (subrole && subrole.parent_id !== role.id) {
    report.unknown.push(`hero ${hero.key}: sub-role ${hero.subrole} is not a ${hero.role} sub-role`);
    return undefined;
  }
  return subrole;
}

/**
 * Builds the statements that add a new hero with their role and sub-role
 */
function addHeroStatements(
  { db, at, report }: CatalogRun,
  hero: OverfastHero,
  role: HeroGroup,
  subrole: HeroGroup | undefined
): D1PreparedStatement[] {
  const id: string = ulid();
  report.heroesAdded.push(hero.name);
  return [
    insertRowStatement(db, "ow_heroes", {
      id,
      slug: slugOf(hero.key),
      art_key: artKeyFor(hero.key),
      ...heroColumns(hero)
    }),
    ...moveRoleStmts(db, id, role.id, at),
    ...(subrole ? moveSubroleStmts(db, id, subrole.id, NEW_HERO_SUBROLE_START) : [])
  ];
}

/**
 * Builds the update for a saved hero's changed columns
 */
function updateHeroStatements(
  run: CatalogRun,
  saved: SavedHero,
  hero: OverfastHero
): D1PreparedStatement[] {
  const needsArtKey: boolean = !saved.art_key && saved.slug !== hero.key;
  return updateChangedStatements(run, "ow_heroes", saved, {
    ...heroColumns(hero),
    art_key: needsArtKey ? hero.key : undefined
  });
}

/**
 * Builds the dated moves for a saved hero whose role or sub-role changed,
 * leaving alone any an admin set by hand
 */
function moveHeroStatements(
  { db, at, handEdits, report }: CatalogRun,
  saved: SavedHero,
  hero: OverfastHero,
  role: HeroGroup,
  subrole: HeroGroup | undefined
): D1PreparedStatement[] {
  const stmts: D1PreparedStatement[] = [];

  const roleChanged: boolean = saved.role !== hero.role;
  if (roleChanged) {
    // OverFast's sub-role belongs to its role, not the admin's, so skip both
    if (handEdits.has(`ow_heroes:${saved.id}:role_id`)) return [];
    stmts.push(...moveRoleStmts(db, saved.id, role.id, at));
    report.rolesMoved.push(`${hero.name}: ${saved.role ?? "none"} -> ${hero.role}`);
  }

  if (subrole && saved.subrole !== hero.subrole && !handEdits.has(`ow_heroes:${saved.id}:subrole_id`)) {
    stmts.push(...moveSubroleStmts(db, saved.id, subrole.id, at));
    // a role move already implies a new sub-role
    if (!roleChanged) report.subrolesMoved.push(`${hero.name}: ${saved.subrole ?? "none"} -> ${hero.subrole}`);
  }
  return stmts;
}

/**
 * Builds every statement one of OverFast's heroes needs, or none if the
 * entry is unusable or its role is unknown
 */
function heroStatements(
  run: CatalogRun,
  roster: Roster,
  hero: OverfastHero
): D1PreparedStatement[] {
  if (!hero?.key || !hero?.name) return [];
  const role: HeroGroup | undefined = roster.roles.get(hero.role);
  if (!role) {
    run.report.unknown.push(`hero ${hero.key}: role ${hero.role}`);
    return [];
  }

  // a new sub-role must exist before the hero can join it
  const stmts: D1PreparedStatement[] = newSubroleStatements(run, roster, role, hero);
  const subrole: HeroGroup | undefined = subroleFor(run, roster, role, hero);

  const saved: SavedHero | undefined = roster.heroes.get(flattenString(hero.key));
  if (!saved) return [...stmts, ...addHeroStatements(run, hero, role, subrole)];
  return [
    ...stmts,
    ...updateHeroStatements(run, saved, hero),
    ...moveHeroStatements(run, saved, hero, role, subrole)
  ];
}

/**
 * Syncs the hero list, and each hero's role and sub-role, from OverFast
 */
export async function syncHeroes(run: CatalogRun): Promise<void> {
  const heroes: OverfastHero[] = await getJsonList<OverfastHero>(
    `${OVERFAST_BASE_URI}/heroes`, run.doFetch
  );
  const roster: Roster = await loadRoster(run.db);

  const stmts: D1PreparedStatement[] = heroes.flatMap(
    (hero) => heroStatements(run, roster, hero)
  );
  stmts.push(saveSyncedStatement(run, "heroes", heroes.length));
  await runInBatches(run.db, stmts);
}
