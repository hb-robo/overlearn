// Registry of per-game modules. Everything game-specific (modes, formats,
// positions, replay policy) lives in these modules and the lookup rows seeded
// from them; the practice tables stay shared.
import ow2 from "./ow2.js";

export const GAMES = { [ow2.slug]: ow2 };

export function game(slug) {
  const g = GAMES[slug];
  if (!g) throw new Error(`unknown game "${slug}"`);
  return g;
}
