-- Modes the game no longer queues (Assault, Capture the Flag, Elimination...).
-- The OverFast catalog sync adds them with their maps so the data is there if
-- Blizzard brings them back; the log and cue map pickers hide maps of a
-- retired mode (a map already picked still shows). An admin flips the flag on
-- the Game data page.
ALTER TABLE ow_game_modes ADD COLUMN retired INTEGER NOT NULL DEFAULT 0 CHECK (retired IN (0, 1));
