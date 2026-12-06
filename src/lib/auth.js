// Sessions, and the old single-owner password (OWNER_PASSWORD_HASH), which
// signs in as the users row whose email is OWNER_EMAIL, or else the only
// admin. Everyone else signs in with an emailed code (src/pages/login.js).
// Sessions are rows in the `sessions` table from the data
// plan: the cookie holds a random token and the table holds only its SHA-256,
// so a database leak doesn't leak live sessions, and logout really ends one.
import { nowIso } from "./time.js";
import { ulid } from "./ulid.js";

export const COOKIE = "__Host-overlearn-session";
const TTL_MS = 30 * 24 * 60 * 60 * 1000;

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha256 = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

function cookieValue(request, name) {
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

// __Host- cookies must be Secure, Path=/ and have no Domain. Browsers accept
// Secure cookies from http://localhost, so this works under `wrangler dev`.
const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;

export async function ownerUser(env) {
  if (env.OWNER_EMAIL?.trim()) {
    return env.DB.prepare("SELECT * FROM users WHERE email = ? COLLATE NOCASE").bind(env.OWNER_EMAIL.trim()).first();
  }
  const { results } = await env.DB.prepare("SELECT * FROM users WHERE is_admin = 1 LIMIT 2").all();
  return results.length === 1 ? results[0] : null;
}

export async function startSession(env, userId) {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  await env.DB.batch([
    // Opportunistic cleanup instead of a cron.
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(nowIso()),
    env.DB.prepare("INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)").bind(
      ulid(),
      userId,
      await sha256(token),
      nowIso(Date.now() + TTL_MS),
    ),
  ]);
  return cookie(token, TTL_MS / 1000);
}

// The signed-in user row, or null.
export async function currentUser(request, env) {
  const token = cookieValue(request, COOKIE);
  if (!token) return null;
  return env.DB.prepare(
    "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
  )
    .bind(await sha256(token), nowIso())
    .first();
}

export async function endSession(request, env) {
  const token = cookieValue(request, COOKIE);
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  return cookie("", 0);
}
