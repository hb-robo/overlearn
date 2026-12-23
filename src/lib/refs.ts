<<<<<<< HEAD:src/lib/refs.ts
// A cue's hero slots (me_ref, ally_ref, enemy_ref) and map (map_ref) hold one
// id or several, comma-separated: any of them fits. ULIDs never contain commas.
export const splitRefs = (s: string | undefined) =>
	String(s ?? "")
		.split(",")
		.map((x) => x.trim())
		.filter(Boolean);
export const joinRefs = (ids: string[]) => [...new Set(ids)].join(",");
// The map scope of a cue row: a list or group (map_ref), else its one map.
export const cueMap = (c) => c?.map_ref || c?.map_id || null;
// Splits a picked map value into the two columns: one plain map keeps its
// foreign-keyed map_id; anything else goes in map_ref.
export function mapColumns(ref, value) {
	const ids = splitRefs(value);
	if (ids.length === 1 && ref.maps.some((m) => m.id === ids[0]))
		return { map_id: ids[0], map_ref: null };
	return { map_id: null, map_ref: ids.length ? joinRefs(ids) : null };
}
=======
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
>>>>>>> 210162ecae70411c0b35028bebb9853833ed4b3c:src/lib/refs.js
