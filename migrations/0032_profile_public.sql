-- Profiles are viewable by any signed-in player at /u/<username>, and
-- findable at /players, unless the player turns this off in Settings
-- (Hayden, 2026-12-09: on by default, opt out). A linked coach can always
-- open their student's profile, whatever this says.
ALTER TABLE users ADD COLUMN profile_public INTEGER NOT NULL DEFAULT 1;
