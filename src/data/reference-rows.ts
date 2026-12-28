// Helpers for any game's reference rows (heroes, maps, modes...): checking what
// an admin typed, and matching rows to an outside source's keys. A row's
// art_key is the source's key, set only where it differs from our slug.
import { flattenString, slugOf } from "../lib/text.js";

export const NAME_MAX = 40;
const SLUG = /^[a-z0-9-]+$/;

/**
 * Checks a list of { name, slug } for blanks, length, slug shape and repeats.
 * what: "hero", "map"... for the messages. Returns an array of problems.
 */
export function checkNames(
  rows: Array<{ name: string; slug?: string }>,
  what: string
) {
  const errors: Array<string> = [];
  const names = new Set<string>();
  const slugs = new Set<string>();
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

/** Shorthand typed as "rein, hog" -> "rein, hog" (lowercase, trimmed, no repeats), or null */
export function cleanAliases(
  typed: string | null | undefined
) {
  const aliases = String(typed ?? "").split(",").map((a) => a.trim().toLowerCase()).filter(Boolean);
  return [...new Set(aliases)].join(", ") || null;
}

/** An art key is blank (use the short name) or a slug-shaped word */
export function cleanArtKey(
  typed: string | null | undefined
) {
  const key = String(typed ?? "").trim().toLowerCase();
  return { value: key || null, ok: !key || SLUG.test(key) };
}

/** The art_key to store for a new row: null when the slug already matches the source's key */
export function artKeyFor(
  key: string
) {
  return slugOf(key) === key ? null : key;
}

/** Looks rows up by flattened slug, and by flattened art_key where there is one */
export function indexBySlug<Row extends { slug: string; art_key: string | null }>(
  rows: Array<Row>
) {
  const bySlug = new Map<string, Row>();
  for (const row of rows) {
    bySlug.set(flattenString(row.slug), row);
    if (row.art_key) bySlug.set(flattenString(row.art_key), row);
  }
  return bySlug;
}
