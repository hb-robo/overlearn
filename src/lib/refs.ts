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
