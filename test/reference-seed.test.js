import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { partsSeedSql, referenceSeedSql } from "../scripts/gen-reference-seed.mjs";
import { slugify } from "../scripts/lib/ref.mjs";

test("committed seed migration matches the generator", () => {
  const committed = readFileSync(new URL("../migrations/0007_seed_ow2_reference.sql", import.meta.url), "utf8");
  assert.equal(committed, referenceSeedSql(), "re-run: node scripts/gen-reference-seed.mjs > migrations/0007_seed_ow2_reference.sql");
});

test("committed map parts migration matches the generator", () => {
  const committed = readFileSync(new URL("../migrations/0010_seed_ow2_map_parts.sql", import.meta.url), "utf8");
  assert.equal(committed, partsSeedSql(), "re-run: node scripts/gen-reference-seed.mjs --parts > migrations/0010_seed_ow2_map_parts.sql");
});

test("slugify", () => {
  assert.equal(slugify("King's Row"), "kings-row");
  assert.equal(slugify("Soldier: 76"), "soldier-76");
  assert.equal(slugify("Watchpoint: Gibraltar"), "watchpoint-gibraltar");
  assert.equal(slugify("Lúcio"), "lucio");
});
