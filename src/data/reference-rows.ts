// Helpers for any game's reference rows (heroes, maps, modes...): checking what
// an admin typed, and matching rows to an outside source's keys. A row's
// art_key is the source's key, set only where it differs from our slug.
import { flattenString, slugOf } from "../lib/text.js";

export const NAME_MAX = 40;
const SLUG = /^[a-z0-9-]+$/;

export const isSlug = (
  s: string
) => SLUG.test(s);

/** Names and short names that more than one row has. what: "hero", "map"... for the messages. */
export function repeats(
  rows: Array<{ name: string; slug?: string | null }>,
  what: string
) {
  const errors: Array<string> = [];
  const names = new Set<string>();
  const slugs = new Set<string>();
  for (const { name, slug } of rows) {
    if (names.has(name.toLowerCase())) errors.push(`More than one ${what} is called ${name}.`);
    names.add(name.toLowerCase());
    if (!slug) continue;
    if (slugs.has(slug)) errors.push(`${name}: another ${what} already uses the short name ${slug}.`);
    slugs.add(slug);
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
