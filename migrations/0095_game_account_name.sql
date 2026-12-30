-- game_accounts.handle becomes account_name: the player's name in that game
-- ("Name#1234" for Overwatch). On the site, "handle" means users.username, the
-- @name. SQLite updates the UNIQUE constraint by itself.
--
-- Not additive: until the Worker that goes with it is deployed, the running one
-- fails wherever it reads or writes handle.

ALTER TABLE game_accounts RENAME COLUMN handle TO account_name;
