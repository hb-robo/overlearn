// ULIDs for new rows: 48-bit ms time + 80 random bits, Crockford base32.
// Same format as scripts/lib/ulid.mts, but WebCrypto only (no node:crypto).
const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function ulid(ms = Date.now()) {
  const rnd = crypto.getRandomValues(new Uint8Array(10));
  let n = BigInt(ms);
  for (const b of rnd) n = (n << 8n) | BigInt(b);
  let s = "";
  for (let i = 0; i < 26; i++) {
    s = B32[Number(n & 31n)] + s;
    n >>= 5n;
  }
  return s;
}
