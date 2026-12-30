// Which groups an admin may edit on the Heroes and Maps reference pages, for
// entity-groups.js. where: a condition on entity_groups.
export const HERO_GROUPS = { memberKind: "hero", where: "kind = 'curated'" };

// Not the mode groups: those follow their mode and have a row in ow_map_group_modes.
export const MAP_GROUPS = { memberKind: "map", where: "id NOT IN (SELECT group_id FROM ow_map_group_modes)" };
