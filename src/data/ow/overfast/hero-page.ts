/**
 * Fetches a hero's page from OverFast's /heroes/{key} and turns it into the
 * Kit and HeroFacts that ../hero-kits.ts saves to D1.
 */
import { getJson } from "../../../lib/fetch-json.ts";
import { httpsUrl, int, json, list, text } from "../../../lib/json-fields.ts";
import { slugOf } from "../../../lib/text.js";
import type { HeroFacts, Kit, KitItem, KitPerk } from "../hero-kits.ts";
import type { OverfastHeroAbility, OverfastHeroPage, OverfastHeroPerk } from "./api.d.ts";
import { OVERFAST_BASE_URI } from "./base-uri.ts";

/** Fetches one hero's page. Throws on an HTTP error. */
export async function fetchHeroPage(
  key: string,
  fetchFn: typeof globalThis.fetch
): Promise<OverfastHeroPage> {
  return getJson<OverfastHeroPage>(`${OVERFAST_BASE_URI}/heroes/${encodeURIComponent(key)}`, fetchFn);
}

/** Reads the abilities, perks and Stadium powers on a hero's page. Skips entries with no usable name. */
export function parseKit(hero: Partial<OverfastHeroPage>): Kit {
  const clean = (e: OverfastHeroPerk): KitItem => ({ name: String(e?.name ?? "").trim(), description: e?.description ? String(e.description) : null, icon: httpsUrl(e?.icon) ?? null });
  const named = (e: KitItem) => !!e.name && !!slugOf(e.name);
  const abilities = list<OverfastHeroAbility>(hero?.abilities).map((a) => ({ ...clean(a), thumbnail: httpsUrl(a?.video?.thumbnail) ?? null, mp4: httpsUrl(a?.video?.link?.mp4) ?? null, webm: httpsUrl(a?.video?.link?.webm) ?? null }));
  const perks: Array<KitPerk> = [];
  for (const tier of ["minor", "major"] as const) {
    for (const p of list(hero?.perks?.[tier])) perks.push({ ...clean(p), tier });
  }
  return { abilities: abilities.filter(named), perks: perks.filter(named), powers: list(hero?.stadium_powers).map(clean).filter(named) };
}

/**
 * Reads the hero's own facts as ow_heroes columns. Omits any the page doesn't
 * have, so a missing field never blanks a column.
 */
export function parseHeroFacts(hero: Partial<OverfastHeroPage>): HeroFacts {
  const facts = {
    description: text(hero?.description), location: text(hero?.location), birthday: text(hero?.birthday), age: int(hero?.age),
    health: int(hero?.hitpoints?.health), armor: int(hero?.hitpoints?.armor), shields: int(hero?.hitpoints?.shields),
    backgrounds: json(hero?.backgrounds), story: json(hero?.story),
  };
  return Object.fromEntries(Object.entries(facts).filter(([, v]) => v !== undefined));
}
