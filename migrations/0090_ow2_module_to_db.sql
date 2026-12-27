-- Removing src/games/ow2.js: what its code lists held now lives in the database.
--   * entity_groups.ordinal: the order roles show in (Tank, Damage, Support).
--   * games.max_stack: the largest party the game allows (the log caps stack_size).
--   * ow_game_modes.offers_situations: modes whose maps offer Attack, Defense
--     and OT (Escort and Hybrid).
--   * The starter goals: library-status goals owned by a system account that
--     never signs in (no username, setup unfinished, so it is hidden everywhere).
--     /start and /goals/library read them; adding one copies it to the player,
--     tagged "starter". created_at (one second apart) orders them within a section; library goals have no position.

ALTER TABLE entity_groups ADD COLUMN ordinal INTEGER;
UPDATE entity_groups SET ordinal = CASE name WHEN 'Tank' THEN 1 WHEN 'Damage' THEN 2 WHEN 'Support' THEN 3 END WHERE kind = 'role';

ALTER TABLE games ADD COLUMN max_stack INTEGER NOT NULL DEFAULT 6 CHECK (max_stack BETWEEN 1 AND 12);

ALTER TABLE ow_game_modes ADD COLUMN offers_situations INTEGER NOT NULL DEFAULT 0 CHECK (offers_situations IN (0, 1));
UPDATE ow_game_modes SET offers_situations = 1 WHERE slug IN ('escort', 'hybrid');

INSERT INTO users (id, display_name) VALUES ('0000000000000000000STARTER', 'Overlearn starter goals');

WITH v (id, title, success_text, failure_text, created_at) AS (
  VALUES
    ('000000000000000000000STR01', 'Team check before every engagement', 'you looked at where your team was before you took the fight', 'you started or joined a fight without checking', '2026-12-27T00:00:00Z'),
    ('000000000000000000000STR02', 'Healbot during first peeks and power spikes', 'you were healing when the first peek or an enemy power spike hit', 'you were shooting, moving or out of sight when it hit', '2026-12-27T00:00:01Z'),
    ('000000000000000000000STR03', 'Dodge roll towards cover, not to advance', 'the roll ended in or towards cover', 'the roll took you forward into the open', '2026-12-27T00:00:02Z'),
    ('000000000000000000000STR04', 'Stay in reach of a teammate or cover when a fight starts', 'a teammate or cover was within a few steps when the first shot landed', 'you were alone in the open when the fight began', '2026-12-27T00:00:03Z'),
    ('000000000000000000000STR05', 'Check the enemy ult count at every fight', 'you knew which enemy ults were up before committing', 'an enemy ult surprised you', '2026-12-27T00:00:04Z'),
    ('000000000000000000000STR06', 'Get to cover before every reload', 'you reloaded behind cover or out of sight', 'you reloaded in the open', '2026-12-27T00:00:05Z'),
    ('000000000000000000000STR07', 'Take space only when your team can follow', 'your supports and damage were behind you when you advanced', 'you advanced alone', '2026-12-27T00:00:06Z'),
    ('000000000000000000000STR08', 'Use your mitigation on the first big threat, not by habit', 'you used it on the first ult or burst that needed it', 'you used it early or held it through a threat', '2026-12-27T00:00:07Z'),
    ('000000000000000000000STR09', 'Fall back when your cooldowns are gone', 'you pulled back to your team once your defensive cooldowns were spent', 'you stayed in front with nothing left', '2026-12-27T00:00:08Z'),
    ('000000000000000000000STR10', 'Leave the fight to reset instead of dying for one more shot', 'you broke line of sight when low and came back healed or with a plan', 'you stayed in the open and died', '2026-12-27T00:00:09Z'),
    ('000000000000000000000STR11', 'Shoot the target your team is already on', 'you picked up your team''s target or a free kill, not a tank', 'you shot something nobody else was fighting', '2026-12-27T00:00:10Z'),
    ('000000000000000000000STR12', 'Know where your healer is before you peek', 'you could name where a healer was when you peeked', 'you peeked out of range of any healing', '2026-12-27T00:00:11Z'),
    ('000000000000000000000STR13', 'Use your defensive cooldown on the first big threat', 'you used it on the first enemy ult or burst that needed it', 'you held it and it was wasted or too late', '2026-12-27T00:00:12Z'),
    ('000000000000000000000STR14', 'Stay where a teammate can protect you', 'you were next to a tank or cover, away from flank routes', 'you were exposed to a flank with no protection', '2026-12-27T00:00:13Z')
)
INSERT INTO goals (id, user_id, game_id, title, success_text, failure_text, target_pct, status, created_at, updated_at, author_id)
SELECT v.id, '0000000000000000000STARTER', g.id, v.title, v.success_text, v.failure_text, 80, 'library', v.created_at, v.created_at, '0000000000000000000STARTER'
FROM games AS g
CROSS JOIN v
WHERE g.slug = 'ow2';

-- Scopes: no row = any hero; a role is a role group; a hero is its entity.
WITH v (goal_id, role) AS (
  VALUES
    ('000000000000000000000STR02', 'Support'),
    ('000000000000000000000STR07', 'Tank'),
    ('000000000000000000000STR08', 'Tank'),
    ('000000000000000000000STR09', 'Tank'),
    ('000000000000000000000STR10', 'Damage'),
    ('000000000000000000000STR11', 'Damage'),
    ('000000000000000000000STR12', 'Damage'),
    ('000000000000000000000STR13', 'Support'),
    ('000000000000000000000STR14', 'Support')
)
INSERT INTO item_scope (goal_id, slot, position, group_id)
SELECT v.goal_id, 'me', 0, e.id
FROM v
INNER JOIN entity_groups AS e ON e.kind = 'role' AND e.name = v.role;

INSERT INTO item_scope (goal_id, slot, position, entity_id)
SELECT '000000000000000000000STR03', 'me', 0, id FROM ow_heroes WHERE slug = 'cassidy';


