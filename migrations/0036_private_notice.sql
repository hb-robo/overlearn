-- Profile page notice "look a little barren? your Overwatch profile might be
-- private". The player closes it with the X and it stays closed.
ALTER TABLE users ADD COLUMN private_notice_dismissed_at TEXT;
