// Map banners, hero portraits and role icons, passed through from the
// game module's image source (OW: OverFast, which serves Blizzard's own
// art). Pages link /media/<kind>/<slug>, so the CSP stays 'self' and only
// slugs in the reference tables can be fetched: this is not an open proxy.
//
// Caching: the source image is cached at Cloudflare's edge for a week
// (cf.cacheEverything), and browsers keep it a day. A hero added mid-season
// shows initials until its slug is seeded and the source has its art.

// The source's hero list ({ key, portrait }) changes only when a hero is
// added, so each isolate keeps one copy for an hour on top of the edge cache.
// Same for the role list ({ key, icon }).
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

// Test hook: forget the cached lists.
export const resetMediaCache = () => { for (const k of Object.keys(lists)) delete lists[k]; };

// kind is "heroes", "maps", "modes" or "roles"; slug is ours (heroes.slug /
// maps.slug / the module's role name, lowercased).
export async function refImage(env, mod, ref, kind, slug) {
  const media = mod?.media;
  const known = kind === "roles" ? (mod?.roles ?? []).some((r) => r.toLowerCase() === slug)
    : ({ heroes: ref.heroes, maps: ref.maps, modes: ref.modes }[kind] ?? []).some((r) => r.slug === slug);
  if (!media || !known) return null;
  const doFetch = env.FETCH ?? fetch;
  let src;
  try {
    src = kind === "heroes" ? await indexUrl(media.heroIndex, "portrait", media.key(slug), doFetch)
      : kind === "roles" ? await indexUrl(media.roleIndex, "icon", slug, doFetch)
      : kind === "modes" ? media.mode?.(slug)
      : media.map(media.key(slug));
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
