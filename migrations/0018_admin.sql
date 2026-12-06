-- Multi-user accounts, step 1: an admin flag for game-wide data (the patch
-- list). Every account that exists when this runs is the single owner from
-- the password-login era, so it becomes the admin.
ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0 CHECK (is_admin IN (0, 1));
UPDATE users SET is_admin = 1;
