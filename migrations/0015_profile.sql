-- The profile page and /settings. A player shows under a game account
-- (an Overwatch BattleTag) with its icon, namecard and current ranks, and
-- their site username as a small @handle beneath it.
--
-- username: lowercase letters, digits, underscores. NULL until set; pages
-- fall back to the display name.
-- banner_goal: one plain line on the profile banner, checked in code
-- (60 chars, no links or @handles, profanity filter).
-- twitch: a channel name only, not verified.
ALTER TABLE users ADD COLUMN username TEXT;
ALTER TABLE users ADD COLUMN banner_goal TEXT;
ALTER TABLE users ADD COLUMN twitch TEXT;
CREATE UNIQUE INDEX users_username_idx ON users (username COLLATE NOCASE) WHERE username IS NOT NULL;

-- In-game identities, typed in by the player. verified stays 0 until
-- Battle.net sign-in lands (planned for the prod launch), which will set
-- provider_id from linked_accounts. One account per game is shown on the
-- profile. profile_json caches what the game's public profile source
-- returned (OW: OverFast's player summary): icon and namecard URLs, title,
-- current-season ranks. fetch_status is ok, private, not_found or error.
CREATE TABLE game_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  game_id TEXT NOT NULL REFERENCES games (id),
  handle TEXT NOT NULL,
  shown INTEGER NOT NULL DEFAULT 0 CHECK (shown IN (0, 1)),
  verified INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
  profile_json TEXT,
  fetch_status TEXT,
  fetched_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  UNIQUE (user_id, game_id, handle)
);
CREATE UNIQUE INDEX game_accounts_shown_idx ON game_accounts (user_id, game_id) WHERE shown = 1;
