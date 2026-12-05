// Owner password check. The secret OWNER_PASSWORD_HASH holds a PBKDF2 hash,
// never the password: "pbkdf2-sha256$<iterations>$<salt b64>$<hash b64>".
// Set it with `npm run set-password -- <env>`. 100k iterations is the most the
// Workers runtime allows for PBKDF2.
const ITERATIONS = 100_000;
const enc = new TextEncoder();

const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return new Uint8Array(bits);
}

export async function hashPassword(password, iterations = ITERATIONS) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${iterations}$${b64(salt)}$${b64(await derive(password, salt, iterations))}`;
}

// Compares every byte whatever the input, so timing doesn't reveal how much
// of the hash matched.
export function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function verifyPassword(password, stored) {
  const m = /^pbkdf2-sha256\$(\d+)\$([^$]+)\$([^$]+)$/.exec(stored || "");
  if (!m || !password) return false;
  const actual = await derive(password, unb64(m[2]), Number(m[1]));
  return constantTimeEqual(actual, unb64(m[3]));
}
