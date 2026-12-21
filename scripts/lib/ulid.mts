// ULIDs: 48-bit millisecond time + 80 bits, Crockford base32, 26 chars.
// stableUlid derives the 80 bits from a key, so the same old row always maps
// to the same new id (used by the player-zero import to make reruns no-ops).
// TODO: vet this ^

import { createHash, randomBytes } from "node:crypto";

const B32: string = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

function encode(ms: number, randHex: string) {
	let n = (BigInt(ms) << 80n) | BigInt(`0x${randHex}`);
	let s = "";
	for (let i = 0; i < 26; i++) {
		s = B32[Number(n & 31n)] + s;
		n >>= 5n;
	}
	return s;
}

export function ulid(ms = Date.now()) {
	return encode(ms, randomBytes(10).toString("hex"));
}

export function stableUlid(ms: number, key: string) {
	const hex: string = createHash("sha256")
		.update(key)
		.digest("hex")
		.slice(0, 20);
	return encode(ms, hex);
}
