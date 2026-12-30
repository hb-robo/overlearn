/**
 * Updates the heroes in D1 (ow_heroes, and their role and sub-role in
 * entity_group_members) to match OverFast's /heroes. OverFast decides every field
 * it sends, except those an admin set by hand (ow_fact_edits):
 *
 *   key                         slug for a new hero, and art_key where they differ
 *   name, portrait, gamemodes   columns of ow_heroes
 *   role, subrole               dated rows of entity_group_members, so old games still show the old role
 *
 * /heroes has no other fields; sync-hero-kits.ts reads the rest from each hero's page.
 */
import { insertRowStatement, runInBatches, selectRows } from "../../../lib/db.ts";
import { getJsonList } from "../../../lib/fetch-json.ts";
import { httpsUrl, json } from "../../../lib/json-fields.ts";
import { flattenString, nameFromKey, slugOf } from "../../../lib/text.js";
import { ulid } from "../../../lib/ulid.js";
import { artKeyFor, indexBySlug } from "../../reference-rows.ts";
import { addSubroleStmt, BEGINNING, moveRoleStmts, moveSubroleStmts } from "../../role-groups.js";
import type { EntityGroupRow } from "../../rows.d.ts";
import type { OwHeroRow } from "../rows.d.ts";
import type { OverfastHero } from "./api.d.ts";
import { OVERFAST_BASE_URI } from "./base-uri.ts";
import {
  type CatalogRun,
  saveSyncedStatement,
  updateChangedStatements
} from "./catalog-run.ts";

/** A role or sub-role from entity_groups; a sub-role's parent_id is its role */
type HeroGroup = Pick<EntityGroupRow, "id" | "slug" | "parent_id">;

/** An ow_heroes row, with the slugs of the hero's current role and sub-role */
interface SavedHero extends OwHeroRow {
  role: string | null;
  subrole: string | null;
}

/**
 * The D1 rows that OverFast's /heroes can change
 */
interface Roster {
  heroes: Map<string, SavedHero>; // by flattened slug or art_key
  roles: Map<string, HeroGroup>; // by OverFast's key, e.g. "tank"
  subroles: Map<string, HeroGroup>; // by OverFast's key, e.g. "flanker"
}

/**
 * Loads the heroes from ow_heroes, and the roles and sub-roles from entity_groups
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
 * Turns OverFast's name, portrait and gamemodes into ow_heroes columns
 */
function heroColumns(hero: OverfastHero) {
  return {
    name: hero.name,
    portrait_url: httpsUrl(hero.portrait),
    gamemodes: json(hero.gamemodes)
  };
}

/**
 * Builds the statement that adds the hero's sub-role to entity_groups, under
 * their role, or none if it's already there. Adds it to the roster too, so later
 * heroes in the run share it.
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
  report.subrolesAdded.push(subrole);
  return [addSubroleStmt(db, { id, slug: subrole, name: nameFromKey(subrole), roleId: role.id })];
}

/**
 * Returns the hero's sub-role, or undefined if OverFast sent none. A sub-role
 * has only one role, so this reports a hero who has it under another and
 * returns undefined: the sub-role stays with the role that had it first.
 */
function subroleFor(
  { report }: CatalogRun,
  roster: Roster,
  role: HeroGroup,
  hero: OverfastHero
): HeroGroup | undefined {
  const subrole: HeroGroup | undefined = roster.subroles.get(hero.subrole);
  if (subrole && subrole.parent_id !== role.id) {
    report.needsAdmin.push(`hero ${hero.key}: sub-role ${hero.subrole} is not a ${hero.role} sub-role`);
    return undefined;
  }
  return subrole;
}

/**
 * Builds the statements that add a new hero to ow_heroes, and their role and
 * sub-role to entity_group_members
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
    ...(subrole ? moveSubroleStmts(db, id, subrole.id, BEGINNING) : [])
  ];
}

/**
 * Builds the update for the ow_heroes columns that differ from OverFast's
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
 * Builds the dated entity_group_members rows for a hero whose role or sub-role
 * changed, leaving alone any an admin set by hand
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
 * entry has no key or name, or its role isn't in entity_groups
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
 * Fetches OverFast's /heroes and saves the differences to D1
 */
export async function syncHeroes(run: CatalogRun): Promise<void> {
  const heroes: OverfastHero[] = await getJsonList<OverfastHero>(
    `${OVERFAST_BASE_URI}/heroes`, run.fetchFn
  );
  const roster: Roster = await loadRoster(run.db);

  const stmts: D1PreparedStatement[] = heroes.flatMap(
    (hero) => heroStatements(run, roster, hero)
  );
  stmts.push(saveSyncedStatement(run, "heroes", heroes.length));
  await runInBatches(run.db, stmts);
}
