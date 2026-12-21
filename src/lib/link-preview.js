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

// YouTube hides its page metadata from servers (consent walls, bot checks),
// but a video's thumbnail lives at a fixed address and oEmbed gives the title.
export function youtubeId(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, "");
  const ok = (id) => (/^[A-Za-z0-9_-]{11}$/.test(id ?? "") ? id : null);
  if (host === "youtu.be") return ok(u.pathname.slice(1));
  if (host !== "youtube.com" && host !== "youtube-nocookie.com") return null;
  if (u.pathname === "/watch") return ok(u.searchParams.get("v"));
  const m = /^\/(?:shorts|embed|live|v)\/([^/?]+)/.exec(u.pathname);
  return m ? ok(m[1]) : null;
}

async function youtubePreview(fetchImpl, id) {
  const out = { image: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, title: null, desc: null };
  try {
    const res = await fetchImpl(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, { signal: AbortSignal.timeout(3000) });
    if (res.ok) {
      const j = await res.json();
      if (typeof j.title === "string") out.title = j.title.slice(0, 200);
      if (typeof j.author_name === "string") out.desc = j.author_name.slice(0, 300);
    }
  } catch { /* the thumbnail alone is still a preview */ }
  return out;
}

export async function fetchPreview(fetchImpl, url) {
  const none = { image: null, title: null, desc: null };
  const yt = youtubeId(url);
  if (yt) return youtubePreview(fetchImpl, yt);
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(3000), redirect: "follow", headers: { accept: "text/html", "user-agent": "OverlearnLinkPreview/1.0" } });
    if (!res.ok || !/html/i.test(res.headers.get("content-type") ?? "")) return none;
    return parsePreview(await res.text(), res.url || url);
  } catch {
    return none;
  }
}
