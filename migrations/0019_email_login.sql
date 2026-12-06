-- Multi-user accounts, step 2: email-code login (docs/plans, accounts and
-- first-run plan). One row per code sent. The code and the link token are
-- stored only as SHA-256 hashes (salted per row), like session tokens.
-- Rows double as the send log the rate limits count.
CREATE TABLE login_codes (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL COLLATE NOCASE,
  code_hash TEXT NOT NULL,
  link_hash TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  ip TEXT,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX login_codes_email_idx ON login_codes (email, created_at);
CREATE INDEX login_codes_ip_idx ON login_codes (ip, created_at);

-- When the account finished sign-up (picked a handle). New accounts are
-- sent to /welcome until it's set; accounts from before this are done.
ALTER TABLE users ADD COLUMN setup_at TEXT;
UPDATE users SET setup_at = created_at;
