-- The last readers of these views moved to the real tables in #219:
--   * map_groups, map_group_members: entity_groups (member_kind 'map'),
--     entity_group_members and ow_map_group_modes.
--   * ow_part_order: the pick-part query orders by ow_map_parts.ordinal and
--     ow_situations.ordinal + 100 itself.
-- IF EXISTS so the order against other view-dropping migrations doesn't matter.
DROP VIEW IF EXISTS map_groups;
DROP VIEW IF EXISTS map_group_members;
DROP VIEW IF EXISTS ow_part_order;
