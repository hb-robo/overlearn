-- Hero groups split by who owns the truth. Groups people make (curated by the
-- admin, or custom per player) and their members live in custom_hero_* tables.
-- Roles and sub-roles are Blizzard facts (ow_roles, ow_subroles, ow_hero_roles),
-- so their groups are no longer stored: the hero_groups and hero_group_members
-- views add them to the custom rows. Write to custom_hero_*, read either.

-- Drop the stored copies of role and sub-role groups; the views derive them.
DELETE FROM hero_group_members
WHERE group_id IN (SELECT id FROM hero_groups WHERE kind = 'role')
  OR group_id IN (SELECT id FROM ow_subroles);
DELETE FROM hero_groups
WHERE kind = 'role' OR id IN (SELECT id FROM ow_subroles);

ALTER TABLE hero_groups RENAME TO custom_hero_groups;
ALTER TABLE hero_group_members RENAME TO custom_hero_group_members;

CREATE VIEW hero_groups AS
SELECT id, owner_id, game_id, kind, name, archived_at, created_at, updated_at
FROM custom_hero_groups
UNION ALL
SELECT id, NULL, game_id, 'role', name, NULL, '1970-01-01T00:00:00Z', '1970-01-01T00:00:00Z'
FROM ow_roles
UNION ALL
SELECT id, NULL, game_id, 'subrole', name, NULL, '1970-01-01T00:00:00Z', '1970-01-01T00:00:00Z'
FROM ow_subroles;

-- valid_until is when the membership ended (the hero moved role or sub-role);
-- NULL = still a member. Custom members never end.
CREATE VIEW hero_group_members AS
SELECT group_id, hero_id, valid_from, only_when, NULL AS valid_until
FROM custom_hero_group_members
UNION ALL
SELECT role_id, hero_id, valid_from, NULL,
  LEAD(valid_from) OVER (PARTITION BY hero_id ORDER BY valid_from)
FROM ow_hero_roles
UNION ALL
SELECT subrole_id, hero_id, valid_from, NULL,
  LEAD(valid_from) OVER (PARTITION BY hero_id ORDER BY valid_from)
FROM ow_hero_roles
WHERE subrole_id IS NOT NULL;

-- The rename above repointed scope_refs (used by the goal/cue game-consistency
-- triggers) at the custom table; scope checks must see role groups too.
DROP VIEW scope_refs;
CREATE VIEW scope_refs AS
SELECT id, game_id, 'hero' AS kind FROM ow_heroes
UNION ALL
SELECT id, game_id, 'group' AS kind FROM hero_groups;
