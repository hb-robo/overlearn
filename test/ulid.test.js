import { test } from "node:test";
import assert from "node:assert/strict";
import { ulid, stableUlid } from "../scripts/lib/ulid.mts";

test("stableUlid is deterministic per key", () => {
  const ms = Date.UTC(2026, 10, 20);
  assert.equal(stableUlid(ms, "owdb:matches:1"), stableUlid(ms, "owdb:matches:1"));
  assert.notEqual(stableUlid(ms, "owdb:matches:1"), stableUlid(ms, "owdb:matches:2"));
});

test("ulids are 26 chars and sort by time", () => {
  const a = stableUlid(1000, "k");
  const b = stableUlid(2000, "k");
  assert.equal(a.length, 26);
  assert.ok(a < b);
  assert.match(ulid(), /^[0-9A-HJKMNP-TV-Z]{26}$/);
});
