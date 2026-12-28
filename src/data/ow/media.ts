// Map banners, hero portraits and role icons, passed through from the
// game's image source (overfast/api.ts: OverFast, which serves
// Blizzard's own art). Pages link /media/<kind>/<slug>, so the CSP stays 'self' and only
// slugs in the reference tables can be fetched: this is not an open proxy.
//
// The image's address is the one the syncs saved on the row. A row not synced
// yet is looked up at the source instead.
//
// Caching: see proxyImage.

// The source's hero list ({ key, portrait }) changes only when a hero is
// added, so each isolate keeps one copy for an hour on top of the edge cache.
// Same for the role list ({ key, icon }).
import type { Env } from "../../env.js";
import { proxyImage } from "../../lib/proxy-image.js";
import { OW_ART } from "./overfast/api.ts";
import type { OwGameModeRow, OwHeroRow, OwMapRow } from "./rows.js";

type Fetch = typeof fetch;
type ListEntry = { key: string; portrait?: string | null; icon?: string };

/** The parts of loadRef()'s answer an image is found by */
interface MediaRef {
  heroes: Array<Pick<OwHeroRow, "slug" | "art_key" | "portrait_url">>;
  maps: Array<Pick<OwMapRow, "slug" | "art_key" | "screenshot_url">>;
  modes: Array<Pick<OwGameModeRow, "slug" | "art_key" | "icon_url">>;
  roles: Array<{ name: string; icon_url: string | null }>;
}

const lists: Record<string, { at: number; byKey: Map<string, string | null | undefined> }> = {};

async function indexUrl(url: string, field: "portrait" | "icon", key: string, doFetch: Fetch) {
  let l = lists[url];
  if (!l || l.at < Date.now() - 3600_000) {
    const res = await doFetch(url, { cf: { cacheEverything: true, cacheTtl: 86400 }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const list = await res.json<Array<ListEntry>>();
    l = lists[url] = { at: Date.now(), byKey: new Map(list.map((h) => [h.key, h[field]])) };
  }
  return l.byKey.get(key) ?? null;
}

// A brand-new hero can have a page at the source before it is in the list
// (the list is also edge-cached for a day), so fall back to the hero's own page.
async function heroPortrait(key: string, doFetch: Fetch) {
  const fromList = await indexUrl(OW_ART.heroIndex, "portrait", key, doFetch);
  if (fromList) return fromList;
  const res = await doFetch(`${OW_ART.heroIndex}/${encodeURIComponent(key)}`, { cf: { cacheEverything: true, cacheTtl: 3600 }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const hero = await res.json<{ portrait?: unknown }>();
  return typeof hero.portrait === "string" ? hero.portrait : null;
}

// Test hook: forget the cached lists.
export const resetMediaCache = () => { for (const k of Object.keys(lists)) delete lists[k]; };

// kind is "heroes", "maps", "modes" or "roles"; slug is ours (heroes.slug /
// maps.slug / the role's name, lowercased).
export async function refImage(env: Pick<Env, "FETCH">, ref: MediaRef, kind: string, slug: string) {
  const bySlug = <Row extends { slug: string }>(of: string, rows: Array<Row>) => (kind === of ? rows.find((r) => r.slug === slug) : undefined);
  const hero = bySlug("heroes", ref.heroes);
  const map = bySlug("maps", ref.maps);
  const mode = bySlug("modes", ref.modes);
  const role = kind === "roles" ? ref.roles.find((r) => r.name.toLowerCase() === slug) : null;
  const row = hero ?? map ?? mode;
  if (!row && !role) return null;
  const saved = hero?.portrait_url ?? map?.screenshot_url ?? mode?.icon_url ?? role?.icon_url;
  const key = row?.art_key || slug; // art_key is set only where the source's key differs from our slug
  const doFetch = env.FETCH ?? fetch;
  let src;
  try {
    src = saved ? saved
      : kind === "heroes" ? await heroPortrait(key, doFetch)
      : kind === "roles" ? await indexUrl(OW_ART.roleIndex, "icon", slug, doFetch)
      : kind === "modes" ? OW_ART.mode(key)
      : OW_ART.map(key);
    if (!src) return null;
    return await proxyImage(src, doFetch);
  } catch {
    return null;
  }
}
