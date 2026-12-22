// Sign-up and sign-in with a handle and password (accounts with no email).
// Attempts are throttled through auth_attempts (migration 0040).
import { updateSettings } from "./user-settings.js";
import { hashPassword, noEmail, verifyPassword } from "../lib/password.js";
import { nowIso } from "../lib/time.js";
import { ulid } from "../lib/ulid.js";
import { PILOT_NOTE } from "./login-codes.js";

export const LIMITS = { signupPerIpHour: 5, failPerHandle: 8, failPerIp: 30, failWindowMs: 15 * 60 * 1000 };

const record = (db, kind, key, ip) =>
  db.prepare("INSERT INTO auth_attempts (id, kind, key, ip) VALUES (?, ?, ?, ?)").bind(ulid(), kind, key, ip ?? null).run();
const count = async (db, kind, col, val, sinceMs) =>
  (await db.prepare(`SELECT COUNT(*) AS n FROM auth_attempts WHERE kind = ? AND ${col} = ? AND created_at > ?`).bind(kind, val, nowIso(Date.now() - sinceMs)).first()).n;

export async function signupBlocked(db, ip) {
  return !!ip && (await count(db, "signup", "ip", ip, 3600_000)) >= LIMITS.signupPerIpHour;
}

// Creates the account: handle taken or not is the caller's check. No
// setup_at yet, so /welcome still runs (handle prefilled).
export async function createPasswordUser(db, { username, password, ip, pilot }) {
  const id = ulid();
  const stmts = [
    db.prepare("INSERT INTO users (id, email, display_name, username, password_hash) VALUES (?, ?, ?, ?, ?)").bind(id, noEmail(id), username, username, await hashPassword(password)),
    updateSettings(db, id, { notify_email: 0 }), // no email to send to
    db.prepare("INSERT INTO auth_attempts (id, kind, key, ip) VALUES (?, 'signup', ?, ?)").bind(ulid(), username, ip ?? null),
  ];
  if (pilot) stmts.push(db.prepare("INSERT INTO user_badges (user_id, badge, note) VALUES (?, 'pilot', ?)").bind(id, PILOT_NOTE));
  await db.batch(stmts);
  return id;
}

export const handleTaken = async (db, username) => !!(await db.prepare("SELECT 1 FROM users WHERE username = ? COLLATE NOCASE").bind(username).first());

// { user } or { error, status }. Same message for unknown handle, an
// email-code account and a wrong password.
export async function passwordSignIn(db, username, password, ip) {
  const key = String(username).toLowerCase();
  if ((await count(db, "password_fail", "key", key, LIMITS.failWindowMs)) >= LIMITS.failPerHandle || (ip && (await count(db, "password_fail", "ip", ip, LIMITS.failWindowMs)) >= LIMITS.failPerIp)) {
    return { error: "Too many wrong tries. Wait 15 minutes and try again.", status: 429 };
  }
  const user = await db.prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE").bind(key).first();
  const ok = await verifyPassword(password, user?.password_hash);
  if (!user || !user.password_hash || !ok) {
    await record(db, "password_fail", key, ip);
    return { error: "That handle and password don't match.", status: 400 };
  }
  return { user };
}
