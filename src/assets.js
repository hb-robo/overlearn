// The stylesheet and browser script, with a content hash in their URLs.
// Pages link /app.css?v=<hash>, so a deploy that changes either file
// changes the URL and no browser keeps the old copy next to new markup.
import { CLIENT_JS } from "./client-bundle.js"; // generated: npm run build:client
import { CSS } from "./style.js";

// FNV-1a, 32-bit: enough to tell two versions of a file apart.
function hash(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

const ASSETS = {
  "/app.css": { body: CSS, type: "text/css; charset=utf-8", v: hash(CSS) },
  "/app.js": { body: CLIENT_JS, type: "text/javascript; charset=utf-8", v: hash(CLIENT_JS) },
};
export const assetUrl = (path) => `${path}?v=${ASSETS[path].v}`;

// The current version is cached for a year; any other request (no ?v, or a
// stale one) must revalidate.
export function serveAsset(path, url) {
  const a = ASSETS[path];
  if (!a) return null;
  const current = url.searchParams.get("v") === a.v;
  return new Response(a.body, {
    headers: { "content-type": a.type, "cache-control": current ? "public, max-age=31536000, immutable" : "no-cache" },
  });
}
