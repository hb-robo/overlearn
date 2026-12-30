/**
 * Fetches a hero's page from OverFast and reads its kit and facts.
 */
import { getJson } from "../../../lib/fetch-json.ts";
import { slugOf } from "../../../lib/text.js";
import type { HeroFacts, Kit, KitItem, KitPerk } from "../hero-kits.ts";
import { OVERFAST_BASE_URI, type OverfastHeroAbility, type OverfastHeroPage, type OverfastHeroPerk } from "./api.ts";
import { text } from "./fields.ts";

/** Fetches one hero's page. Throws on an HTTP error. */
export async function fetchHeroPage(
  key: string,
  doFetch: typeof globalThis.fetch
): Promise<OverfastHeroPage> {
  return getJson<OverfastHeroPage>(`${OVERFAST_BASE_URI}/heroes/${encodeURIComponent(key)}`, doFetch);
}

/** Reads the abilities, perks and Stadium powers on a hero's page. Skips entries with no usable name. */
export function parseKit(hero: Partial<OverfastHeroPage>): Kit {
  const clean = (e: OverfastHeroPerk): KitItem => ({ name: String(e?.name ?? "").trim(), description: e?.description ? String(e.description) : null, icon: typeof e?.icon === "string" ? e.icon : null });
  const named = (e: KitItem) => !!e.name && !!slugOf(e.name);
  const list = <Item>(v: Array<Item> | null | undefined) => (Array.isArray(v) ? v : []);
  const url = (v: unknown) => (typeof v === "string" ? v : null);
  const abilities = list<OverfastHeroAbility>(hero?.abilities).map((a) => ({ ...clean(a), thumbnail: url(a?.video?.thumbnail), mp4: url(a?.video?.link?.mp4), webm: url(a?.video?.link?.webm) }));
  const perks: Array<KitPerk> = [];
  for (const tier of ["minor", "major"] as const) {
    for (const p of list(hero?.perks?.[tier])) perks.push({ ...clean(p), tier });
  }
  return { abilities: abilities.filter(named), perks: perks.filter(named), powers: list(hero?.stadium_powers).map(clean).filter(named) };
}

/**
 * Reads the hero's own facts as ow_heroes columns. Omits any the page doesn't
 * have, so a thin answer never blanks a column.
 */
export function parseHeroFacts(hero: Partial<OverfastHeroPage>): HeroFacts {
  const int = (v: unknown) => (Number.isInteger(v) ? v : undefined);
  const json = (v: unknown) => (v && typeof v === "object" ? JSON.stringify(v) : undefined);
  const facts = {
    description: text(hero?.description), location: text(hero?.location), birthday: text(hero?.birthday), age: int(hero?.age),
    health: int(hero?.hitpoints?.health), armor: int(hero?.hitpoints?.armor), shields: int(hero?.hitpoints?.shields),
    backgrounds: json(hero?.backgrounds), story: json(hero?.story),
  };
  return Object.fromEntries(Object.entries(facts).filter(([, v]) => v !== undefined));
}
