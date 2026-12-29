/**
 * Fetches a hero's page from OverFast and reads its kit and facts.
 */
import { slugOf } from "../../../lib/text.js";
import type { OwHeroRow, OwPerkRow } from "../rows.js";
import { OVERFAST_BASE_URI, type OverfastHeroAbility, type OverfastHeroPage, type OverfastHeroPerk } from "./api.ts";
import { text } from "./fields.ts";

/** A power, or what an ability or perk has in common with one */
interface KitItem {
  name: string;
  description: string | null;
  icon: string | null;
}

interface KitAbility extends KitItem {
  thumbnail: string | null;
  mp4: string | null;
  webm: string | null;
}

interface KitPerk extends KitItem {
  tier: OwPerkRow["tier"];
}

export interface Kit {
  abilities: Array<KitAbility>;
  perks: Array<KitPerk>;
  powers: Array<KitItem>;
}

export type HeroFacts = Partial<Pick<OwHeroRow, "description" | "location" | "birthday" | "age" | "health" | "armor" | "shields" | "backgrounds" | "story">>;

/** One hero's page. Throws on an HTTP error. */
export async function fetchHeroPage(
  key: string,
  doFetch: typeof globalThis.fetch
): Promise<OverfastHeroPage> {
  const res = await doFetch(`${OVERFAST_BASE_URI}/heroes/${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json<OverfastHeroPage>();
}

/** The abilities, perks and Stadium powers on a hero's page. Entries with no usable name are skipped. */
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
 * The hero's own facts, as ow_heroes columns. What the page leaves out is left
 * out here too, so a thin answer never blanks a column.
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
