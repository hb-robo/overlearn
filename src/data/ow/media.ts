// Serves map banners, hero portraits, and mode and role icons. Their addresses are
// in D1 (ow_maps.screenshot_url, ow_heroes.portrait_url, ow_game_modes.icon_url and
// ow_role_facts.icon_url), saved by overfast/sync-catalog.ts. Pages link
// /media/<kind>/<slug>, so the CSP stays 'self'. It only fetches addresses from
// those columns, so it is not an open proxy. A row with no address has no image
// until sync-catalog.ts fills it in.
//
// Caching: see proxyImage.
import type { Env } from "../../env.d.ts";
import { proxyImage } from "../../lib/proxy-image.js";
import type { OwGameModeRow, OwHeroRow, OwMapRow } from "./rows.d.ts";

/** The lists from loadRef() (ref.js) that hold image addresses */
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

// kind is "heroes", "maps", "modes" or "roles". slug is ow_heroes.slug, ow_maps.slug,
// ow_game_modes.slug, or the role's entity_groups.name in lowercase. Returns null if
// there is no address or the fetch fails.
export async function refImage(env: Pick<Env, "FETCH">, ref: MediaRef, kind: string, slug: string) {
  const src = savedUrl(ref, kind, slug);
  if (!src) return null;
  try {
    return await proxyImage(src, env.FETCH ?? fetch);
  } catch {
    return null;
  }
}
