// Passwords for accounts that signed up without an email. PBKDF2-SHA256 from
// WebCrypto; Workers cap the iteration count at 100,000. Stored as
// "pbkdf2$<iterations>$<salt b64url>$<hash b64url>".
const ITER = 100_000;
export const MIN_LEN = 10;
export const MAX_LEN = 200;

const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

async function derive(password, salt, iter) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iter }, key, 256);
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITER}$${b64(salt)}$${b64(await derive(password, salt, ITER))}`;
}

// Compares in constant time. A missing stored hash is checked against a
// dummy one, so "no such handle" costs the same time as "wrong password".
let dummy;
export async function verifyPassword(password, stored) {
  if (!stored) stored = dummy ??= await hashPassword("dummy-password");
  const [scheme, iter, salt, hash] = stored.split("$");
  if (scheme !== "pbkdf2" || !hash) return false;
  const got = new Uint8Array(await derive(password, unb64(salt), Number(iter)));
  const want = unb64(hash);
  let diff = got.length ^ want.length;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ (want[i] ?? 0);
  return diff === 0 && stored !== dummy;
}

// null when fine, else what's wrong.
export function checkPassword(pw) {
  if (pw.length < MIN_LEN) return `Use at least ${MIN_LEN} characters. A few random words works well.`;
  if (pw.length > MAX_LEN) return `Keep it under ${MAX_LEN} characters.`;
  return null;
}

// Accounts without an email hold this placeholder; nothing is ever sent to it.
export const NO_EMAIL_SUFFIX = "@no-email.invalid";
export const noEmail = (id) => `${id.toLowerCase()}${NO_EMAIL_SUFFIX}`;
export const hasEmail = (user) => !String(user?.email ?? "").endsWith(NO_EMAIL_SUFFIX);
