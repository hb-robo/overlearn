// A cue's scope is four lists of ids (me, ally, enemy, map): any of the ids in
// a slot fits. It lives in the item_scope table and comes back on each cue as
// cue.scope = { me: [], ally: [], enemy: [], map: [] }. Comma-separated text
// only appears at the edges: HTML form fields, URLs, and the suggestions table.
// ULIDs never contain commas.
export const splitRefs = (s) => (Array.isArray(s) ? s : String(s ?? "").split(",")).map((x) => String(x).trim()).filter(Boolean);
export const joinRefs = (ids) => [...new Set(ids)].join(",");
export const SLOTS = ["me", "ally", "enemy", "map"];
export const emptyScope = () => ({ me: [], ally: [], enemy: [], map: [] });
// A cue's scope as four deduplicated lists, whatever shape it arrives in
// (a list, comma text, or missing).
export const toScope = (s) => Object.fromEntries(SLOTS.map((k) => [k, [...new Set(splitRefs(s?.[k]))]]));
// The four lists of a cue (or any object with a scope), empty when it has none.
export const scopeOf = (c) => toScope(c?.scope);
// The map list of a cue, or [] when it plays on any map.
export const cueMap = (c) => scopeOf(c).map;
// Stable text for comparing two scopes (duplicate checks).
export const scopeKey = (s) => SLOTS.map((k) => `${k}:${[...splitRefs(s?.[k])].sort().join(",")}`).join("|");
