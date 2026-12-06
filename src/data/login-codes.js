// Email-code login: one row per code sent (migrations/0019). A code is 6
// digits and good for CODE_TTL_MS or MAX_TRIES wrong guesses; the same
// email carries a link token for phones. Both are single use and stored
// only as salted SHA-256.
import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";

export const CODE_TTL_MS = 15 * 60 * 1000;
export const MAX_TRIES = 5;
// Sends allowed: one per email per minute, five per email and twenty per
// IP per hour.
export const LIMITS = { emailGapMs: 60 * 1000, emailPerHour: 5, ipPerHour: 20 };

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const normalEmail = (s) => String(s ?? "").trim().toLowerCase();
// Deliberately loose: one @, a dot in the domain, no spaces. The code
// itself proves the address works.
export const looksLikeEmail = (s) => s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

function sixDigits() {
  // Rejection sampling keeps every code equally likely.
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0] >= 4_294_000_000);
  return String(buf[0] % 1_000_000).padStart(6, "0");
}

// Seconds until this email or IP may be sent another code, or 0.
export async function waitFor(db, email, ip, now = Date.now()) {
  const hourAgo = nowIso(now - 60 * 60 * 1000);
  const { results } = await db
    .prepare("SELECT created_at FROM login_codes WHERE email = ? AND created_at > ? ORDER BY created_at DESC")
    .bind(email, hourAgo)
    .all();
  let wait = 0;
  if (results.length) {
    const last = Date.parse(results[0].created_at);
    wait = Math.max(wait, last + LIMITS.emailGapMs - now);
  }
  if (results.length >= LIMITS.emailPerHour) wait = Math.max(wait, Date.parse(results[LIMITS.emailPerHour - 1].created_at) + 3600_000 - now);
  if (ip) {
    const row = await db.prepare("SELECT COUNT(*) AS n, MIN(created_at) AS first FROM login_codes WHERE ip = ? AND created_at > ?").bind(ip, hourAgo).first();
    if (row.n >= LIMITS.ipPerHour) wait = Math.max(wait, Date.parse(row.first) + 3600_000 - now);
  }
  return Math.ceil(Math.max(0, wait) / 1000);
}

// A new code for this email: { id, code, token } (code and token in the
// clear only here, to go in the email).
export async function createCode(db, email, ip, now = Date.now()) {
  const id = ulid();
  const code = sixDigits();
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const salt = b64url(crypto.getRandomValues(new Uint8Array(16)));
  await db
    .prepare("INSERT INTO login_codes (id, email, code_hash, link_hash, salt, ip, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, email, await sha(`${salt}:${code}`), await sha(token), salt, ip ?? null, nowIso(now + CODE_TTL_MS), nowIso(now))
    .run();
  return { id, code, token };
}

// Checks a typed code against row `id`. Returns { email } on success
// (the row is then used up), or { error }.
export async function useCode(db, id, typed, now = Date.now()) {
  const row = await db.prepare("SELECT * FROM login_codes WHERE id = ?").bind(String(id ?? "")).first();
  if (!row || row.used_at || row.expires_at <= nowIso(now) || row.attempts >= MAX_TRIES) {
    return { error: "That code has expired. Send a new one." };
  }
  const code = String(typed ?? "").replace(/\D/g, "");
  if (code.length !== 6 || (await sha(`${row.salt}:${code}`)) !== row.code_hash) {
    const left = MAX_TRIES - row.attempts - 1;
    await db.prepare("UPDATE login_codes SET attempts = attempts + 1 WHERE id = ?").bind(row.id).run();
    return { error: left > 0 ? `That code doesn't match. ${left} ${left === 1 ? "try" : "tries"} left.` : "Too many wrong tries. Send a new code." };
  }
  return spend(db, row, now);
}

// The emailed link's token. Same result shape as useCode.
export async function useToken(db, token, now = Date.now()) {
  const row = await db.prepare("SELECT * FROM login_codes WHERE link_hash = ?").bind(await sha(String(token ?? ""))).first();
  if (!row || row.used_at || row.expires_at <= nowIso(now)) return { error: "That link has expired or was already used. Send a new code." };
  return spend(db, row, now);
}

export const PILOT_NOTE = "Signed up during the pilot";

async function spend(db, row, now) {
  // The WHERE makes a double submit lose the race instead of signing in twice.
  const r = await db.prepare("UPDATE login_codes SET used_at = ? WHERE id = ? AND used_at IS NULL").bind(nowIso(now), row.id).run();
  if (!r.meta?.changes) return { error: "That code was already used. Send a new one." };
  return { email: row.email };
}

// The account for a verified email, created on first sign-in. New
// accounts have no setup_at until they pick a handle on /welcome.
// pilot: also give the new account the Pilot badge (env PILOT_SIGNUPS).
export async function userForEmail(db, email, { pilot = false } = {}) {
  const found = await db.prepare("SELECT * FROM users WHERE email = ? COLLATE NOCASE").bind(email).first();
  if (found) return found;
  const id = ulid();
  const name = email.split("@")[0].slice(0, 40) || "player";
  const insert = db.prepare("INSERT INTO users (id, email, display_name) VALUES (?, ?, ?)").bind(id, email, name);
  if (pilot) await db.batch([insert, db.prepare(`INSERT INTO user_badges (user_id, badge, note) VALUES (?, 'pilot', '${PILOT_NOTE}')`).bind(id)]);
  else await insert.run();
  return db.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
}
