// Passes an image through from its source, so pages can link our own origin and
// the CSP stays 'self'. The source is cached at Cloudflare's edge for a week
// (cf.cacheEverything), and browsers keep it a day. Null when the source has no
// image there. Callers must pick src themselves, never take it from the
// request, or this becomes an open proxy.
export async function proxyImage(src, fetchFn) {
  const res = await fetchFn(src, { cf: { cacheEverything: true, cacheTtl: 7 * 86400 }, signal: AbortSignal.timeout(8000) });
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("image/")) return null;
  return new Response(res.body, {
    headers: { "content-type": type, "cache-control": "public, max-age=86400, stale-while-revalidate=604800", "x-content-type-options": "nosniff",
      // Some are SVG: opened on their own, nothing in them may run.
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" },
  });
}
