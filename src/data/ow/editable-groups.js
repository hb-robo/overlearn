// Which groups an admin may edit on the Heroes and Maps reference pages, for
// ../entity-groups.js. where: a condition on entity_groups.
export const HERO_GROUPS = { memberKind: "hero", where: "kind = 'curated'" };

// Leaves out groups with an ow_map_group_modes row: their maps are every map of that mode.
export const MAP_GROUPS = { memberKind: "map", where: "id NOT IN (SELECT group_id FROM ow_map_group_modes)" };
