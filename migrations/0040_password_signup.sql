-- Sign-up without an email: a handle and a password instead. users.email
-- stays NOT NULL UNIQUE (rebuilding users would risk its ON DELETE CASCADE
-- children), so these accounts hold a placeholder address
-- "<id>@no-email.invalid" (src/lib/password.js noEmail()). password_hash is
-- "pbkdf2$<iterations>$<salt>$<hash>"; NULL for email-code accounts.
ALTER TABLE users ADD COLUMN password_hash TEXT;

-- Throttle for sign-ups and wrong passwords. One row per attempt.
CREATE TABLE auth_attempts (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('signup', 'password_fail')),
  key TEXT NOT NULL,
  ip TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX auth_attempts_key_idx ON auth_attempts (kind, key, created_at);
CREATE INDEX auth_attempts_ip_idx ON auth_attempts (kind, ip, created_at);
