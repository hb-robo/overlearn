// Map banners and hero portraits for the game log, passed through from the
// game module's image source (OW: OverFast, which serves Blizzard's own
// art). Pages link /media/<kind>/<slug>, so the CSP stays 'self' and only
// slugs in the reference tables can be fetched: this is not an open proxy.
//
// Caching: the source image is cached at Cloudflare's edge for a week
// (cf.cacheEverything), and browsers keep it a day. A hero added mid-season
// shows initials until its slug is seeded and the source has its art.

// The source's hero list ({ key, portrait }) changes only when a hero is
// added, so each isolate keeps one copy for an hour on top of the edge cache.
let heroIndex = null;

async function portraitUrl(media, slug, doFetch) {
  if (!heroIndex || heroIndex.at < Date.now() - 3600_000) {
    const res = await doFetch(media.heroIndex, { cf: { cacheEverything: true, cacheTtl: 86400 }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const list = await res.json();
    heroIndex = { at: Date.now(), byKey: new Map(list.map((h) => [h.key, h.portrait])) };
  }
  return heroIndex.byKey.get(media.key(slug)) ?? null;
}

// Test hook: forget the cached hero list.
export const resetMediaCache = () => (heroIndex = null);

// kind is "heroes" or "maps"; slug is ours (heroes.slug / maps.slug).
export async function refImage(env, mod, ref, kind, slug) {
  const media = mod?.media;
  const rows = kind === "heroes" ? ref.heroes : ref.maps;
  if (!media || !rows.some((r) => r.slug === slug)) return null;
  const doFetch = env.FETCH ?? fetch;
  let src;
  try {
    src = kind === "heroes" ? await portraitUrl(media, slug, doFetch) : media.map(media.key(slug));
    if (!src) return null;
    const res = await doFetch(src, { cf: { cacheEverything: true, cacheTtl: 7 * 86400 }, signal: AbortSignal.timeout(8000) });
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !type.startsWith("image/")) return null;
    return new Response(res.body, {
      headers: { "content-type": type, "cache-control": "public, max-age=86400, stale-while-revalidate=604800", "x-content-type-options": "nosniff" },
    });
  } catch {
    return null;
  }
}
