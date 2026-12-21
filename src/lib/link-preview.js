// Open Graph preview of a web page: its image, title and description, for a
// source's banner. Best effort: any failure (slow, not HTML, blocked) gives
// no preview and the banner falls back to the source's own name.
const decode = (s) => s.replace(/&(amp|lt|gt|quot|#39|apos);/g, (_, e) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'" })[e]).replace(/\s+/g, " ").trim();

function metaContent(head, keys) {
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const k = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    if (!keys.includes(k)) continue;
    const v = /content\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const val = v && (v[1] ?? v[2]);
    if (val) return decode(val);
  }
  return null;
}

// Pure: the preview fields out of an HTML head, image resolved against base.
export function parsePreview(htmlText, base) {
  const head = htmlText.slice(0, 200_000);
  let image = metaContent(head, ["og:image", "og:image:url", "twitter:image"]);
  if (image) {
    try { image = new URL(image, base).href; } catch { image = null; }
    if (image && !/^https:/.test(image)) image = null;
  }
  const title = metaContent(head, ["og:title", "twitter:title"]) ?? (/<title[^>]*>([^<]*)<\/title>/i.exec(head)?.[1] ? decode(/<title[^>]*>([^<]*)<\/title>/i.exec(head)[1]) : null);
  const desc = metaContent(head, ["og:description", "twitter:description", "description"]);
  return {
    image: image && image.length <= 500 ? image : null,
    title: title ? title.slice(0, 200) : null,
    desc: desc ? desc.slice(0, 300) : null,
  };
}

export async function fetchPreview(fetchImpl, url) {
  const none = { image: null, title: null, desc: null };
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(3000), redirect: "follow", headers: { accept: "text/html", "user-agent": "OverlearnLinkPreview/1.0" } });
    if (!res.ok || !/html/i.test(res.headers.get("content-type") ?? "")) return none;
    return parsePreview(await res.text(), res.url || url);
  } catch {
    return none;
  }
}
