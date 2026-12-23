import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { groupsSeedSql, partsSeedSql, referenceSeedSql, rolesSeedSql } from "../scripts/gen-reference-seed.mjs";
import { slugify } from "../scripts/lib/ref.mjs";

test("committed seed migration matches the generator", () => {
  const committed = readFileSync(new URL("../migrations/0007_seed_ow2_reference.sql", import.meta.url), "utf8");
  assert.equal(committed, referenceSeedSql(), "re-run: node scripts/gen-reference-seed.mjs > migrations/0007_seed_ow2_reference.sql");
});

test("committed map parts migration matches the generator", () => {
  const committed = readFileSync(new URL("../migrations/0010_seed_ow2_map_parts.sql", import.meta.url), "utf8");
  assert.equal(committed, partsSeedSql(), "re-run: node scripts/gen-reference-seed.mjs --parts > migrations/0010_seed_ow2_map_parts.sql");
});

test("committed curated groups migration matches the generator", () => {
  const committed = readFileSync(new URL("../migrations/0025_curated_hero_groups.sql", import.meta.url), "utf8");
  assert.equal(committed, groupsSeedSql(), "re-run: node scripts/gen-reference-seed.mjs --groups > migrations/0025_curated_hero_groups.sql");
});

test("curated groups name real heroes, once each", () => {
  assert.throws(() => groupsSeedSql([{ name: "X", heroes: ["not-a-hero"] }]), /no hero not-a-hero/);
  assert.throws(() => groupsSeedSql([{ name: "X", heroes: ["ana"], partial: { ana: "scoped" } }]), /both a full and a partial/);
});

test("slugify", () => {
  assert.equal(slugify("King's Row"), "kings-row");
  assert.equal(slugify("Soldier: 76"), "soldier-76");
  assert.equal(slugify("Watchpoint: Gibraltar"), "watchpoint-gibraltar");
  assert.equal(slugify("Lúcio"), "lucio");
});

test("committed roles migration matches the generator", () => {
  const committed = readFileSync(new URL("../migrations/0057_ow_roles.sql", import.meta.url), "utf8");
  assert.equal(committed, rolesSeedSql(), "re-run: node scripts/gen-reference-seed.mjs --roles > migrations/0057_ow_roles.sql");
});
