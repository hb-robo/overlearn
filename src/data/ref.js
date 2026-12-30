// Matches what a goal or cue is scoped to against a game's picks. `ref` is the
// game's reference data (ow/ref.js).
import { memberAt } from "../lib/member-at.js";
import { splitRefs } from "../lib/refs.js";

// A scope ref (hero id or group id) matches a set of hero ids. Group
// membership counts from valid_from until valid_until, so old games keep their old groups.
// full: only members that always count, not partial ones (only_when set:
// Kiriko is a speed support only during her ult).
export function refMatches(ref, scopeRef, heroIds, at, { full = false } = {}) {
  const ids = splitRefs(scopeRef);
  if (!ids.length) return true;
  return ids.some(
    (one) => heroIds.includes(one) || ref.members.some((m) => m.group_id === one && heroIds.includes(m.hero_id) && memberAt(m, at) && !(full && m.only_when)),
  );
}

// Does a cue's map scope (a map, a map group, or a list of them) fit this map?
export function mapMatches(ref, mapScope, mapId) {
  const ids = splitRefs(mapScope);
  if (!ids.length) return true;
  return ids.some((one) => one === mapId || ref.mapGroupMaps?.get(one)?.includes(mapId));
}

// Do two hero-or-group refs share a hero? Either alone (a hero id, or a
// group id) works; null/empty overlaps nothing.
export function refsOverlap(ref, a, b) {
  if (!splitRefs(a).length || !splitRefs(b).length) return false;
  const heroes = (list) => splitRefs(list).flatMap((id) => (ref.heroes.some((h) => h.id === id) ? [id] : ref.members.filter((m) => m.group_id === id).map((m) => m.hero_id)));
  const want = new Set(heroes(a));
  return heroes(b).some((h) => want.has(h));
}

// The partial members of a group among heroIds, as { hero_id, only_when }.
export function partialMembers(ref, scopeRef, heroIds, at) {
  const ids = splitRefs(scopeRef);
  if (!ids.length) return [];
  return ref.members.filter((m) => ids.includes(m.group_id) && m.only_when && heroIds.includes(m.hero_id) && memberAt(m, at));
}

// "Kiriko (ult)": a partial member as the pages show it.
export const partialLabel = (ref, m) => `${ref.name(m.hero_id)} (${m.only_when})`;
