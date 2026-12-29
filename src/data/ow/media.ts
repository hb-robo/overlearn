// Map banners, hero portraits, and mode and role icons, passed through from
// the addresses the syncs saved on the rows (overfast/sync-catalog.ts). Pages
// link /media/<kind>/<slug>, so the CSP stays 'self' and only slugs in the
// reference tables can be fetched: this is not an open proxy. A row with no
// saved address has no image until a sync fills it in.
//
// Caching: see proxyImage.
import type { Env } from "../../env.js";
import { proxyImage } from "../../lib/proxy-image.js";
import type { OwGameModeRow, OwHeroRow, OwMapRow } from "./rows.js";

/** The parts of loadRef()'s answer an image is found by */
interface MediaRef {
  heroes: Array<Pick<OwHeroRow, "slug" | "portrait_url">>;
  maps: Array<Pick<OwMapRow, "slug" | "screenshot_url">>;
  modes: Array<Pick<OwGameModeRow, "slug" | "icon_url">>;
  roles: Array<{ name: string; icon_url: string | null }>;
}

function savedUrl(ref: MediaRef, kind: string, slug: string) {
  switch (kind) {
    case "heroes": return ref.heroes.find((r) => r.slug === slug)?.portrait_url;
    case "maps": return ref.maps.find((r) => r.slug === slug)?.screenshot_url;
    case "modes": return ref.modes.find((r) => r.slug === slug)?.icon_url;
    case "roles": return ref.roles.find((r) => r.name.toLowerCase() === slug)?.icon_url;
    default: return null;
  }
}

// kind is "heroes", "maps", "modes" or "roles"; slug is ours (heroes.slug /
// maps.slug / the role's name, lowercased).
export async function refImage(env: Pick<Env, "FETCH">, ref: MediaRef, kind: string, slug: string) {
  const src = savedUrl(ref, kind, slug);
  if (!src) return null;
  try {
    return await proxyImage(src, env.FETCH ?? fetch);
  } catch {
    return null;
  }
}
