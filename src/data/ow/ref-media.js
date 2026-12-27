// Map banners, hero portraits and role icons, passed through from the
// game's image source (src/data/ow/art-source.js: OverFast, which serves
// Blizzard's own art). Pages link /media/<kind>/<slug>, so the CSP stays 'self' and only
// slugs in the reference tables can be fetched: this is not an open proxy.
//
// Caching: the source image is cached at Cloudflare's edge for a week
// (cf.cacheEverything), and browsers keep it a day. A hero added mid-season
// shows initials until its slug is seeded and the source has its art.

// The source's hero list ({ key, portrait }) changes only when a hero is
// added, so each isolate keeps one copy for an hour on top of the edge cache.
// Same for the role list ({ key, icon }).
import { OW_ART } from "./art-source.js";

const lists = {};

async function indexUrl(url, field, key, doFetch) {
  let l = lists[url];
  if (!l || l.at < Date.now() - 3600_000) {
    const res = await doFetch(url, { cf: { cacheEverything: true, cacheTtl: 86400 }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const list = await res.json();
    l = lists[url] = { at: Date.now(), byKey: new Map(list.map((h) => [h.key, h[field]])) };
  }
  return l.byKey.get(key) ?? null;
}

// A brand-new hero can have a page at the source before it is in the list
// (the list is also edge-cached for a day), so fall back to the hero's own page.
async function heroPortrait(media, key, doFetch) {
  const fromList = await indexUrl(media.heroIndex, "portrait", key, doFetch);
  if (fromList) return fromList;
  const res = await doFetch(`${media.heroIndex}/${encodeURIComponent(key)}`, { cf: { cacheEverything: true, cacheTtl: 3600 }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const hero = await res.json();
  return typeof hero.portrait === "string" ? hero.portrait : null;
}

// Test hook: forget the cached lists.
export const resetMediaCache = () => { for (const k of Object.keys(lists)) delete lists[k]; };

// kind is "heroes", "maps", "modes" or "roles"; slug is ours (heroes.slug /
// maps.slug / the role's name, lowercased).
export async function refImage(env, ref, kind, slug) {
  const media = OW_ART;
  const row = ({ heroes: ref.heroes, maps: ref.maps, modes: ref.modes }[kind] ?? []).find((r) => r.slug === slug);
  const known = kind === "roles" ? ref.roles.some((r) => r.name.toLowerCase() === slug) : !!row;
  const key = row?.art_key || slug; // art_key is set only where the source's key differs from our slug
  if (!media || !known) return null;
  const doFetch = env.FETCH ?? fetch;
  let src;
  try {
    src = kind === "heroes" ? await heroPortrait(media, key, doFetch)
      : kind === "roles" ? await indexUrl(media.roleIndex, "icon", slug, doFetch)
      : kind === "modes" ? media.mode?.(key)
      : media.map(key);
    if (!src) return null;
    const res = await doFetch(src, { cf: { cacheEverything: true, cacheTtl: 7 * 86400 }, signal: AbortSignal.timeout(8000) });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.startsWith("image/")) return null;
    return new Response(res.body, {
      headers: { "content-type": type, "cache-control": "public, max-age=86400, stale-while-revalidate=604800", "x-content-type-options": "nosniff",
        // Role icons are SVG: opened on their own, nothing in them may run.
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" },
    });
  } catch {
    return null;
  }
}
