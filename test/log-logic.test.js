import { test } from "node:test";
import assert from "node:assert/strict";
import { isFiveVFive, localInputValue, partsFor, partsKey, renumber } from "../src/client/log-logic.js";
import { ARO, VAL, moodName, parseMood, tiltSpike } from "../src/client/mood-logic.js";

test("hero rows offer the picked map's sides, or Stadium's rounds once a map is in", () => {
  const attackDefense = [{ slug: "attack", label: "Attack" }, { slug: "defense", label: "Defense" }];
  const rounds = [{ slug: "r1", label: "Round 1" }];
  assert.deepEqual(partsFor({ stadium: false, map: { parts: attackDefense }, rounds }), attackDefense);
  assert.deepEqual(partsFor({ stadium: false, map: null, rounds }), [], "no map, nothing to pick");
  assert.deepEqual(partsFor({ stadium: true, map: { parts: attackDefense }, rounds }), rounds);
  assert.deepEqual(partsFor({ stadium: true, map: null, rounds }), []);
  assert.equal(partsKey(attackDefense), "attack,defense");
  assert.equal(partsKey([]), "");
});

test("rows are renumbered in the order they show", () => {
  assert.equal(renumber("hero_3", 1), "hero_1");
  assert.equal(renumber("parts_2", 0), "parts_0");
  assert.equal(renumber("pv_0", 2), "pv_2");
  assert.equal(renumber("allies", 2), "allies", "other fields keep their names");
  assert.equal(renumber("hero_10x", 1), "hero_10x");
});

test("Stadium only allows 5v5 formats", () => {
  assert.equal(isFiveVFive(" 5v5 Role Queue "), true);
  assert.equal(isFiveVFive("6v6 Open Queue"), false);
});

test("the Played field value is the wall clock in the account's time zone", () => {
  const at = new Date("2026-12-23T03:30:00Z");
  assert.equal(localInputValue(at, "UTC"), "2026-12-23T03:30");
  assert.equal(localInputValue(at, "America/New_York"), "2026-12-22T22:30");
  assert.equal(localInputValue(new Date("2026-12-23T00:05:00Z"), "UTC"), "2026-12-23T00:05", "midnight is 00, not 24");
});

test("mood words and the tilt rule", () => {
  assert.deepEqual(parseMood("1,-2"), { v: 1, a: -2 });
  assert.equal(parseMood(""), null);
  assert.equal(parseMood("1"), null);
  assert.equal(parseMood("a,b"), null);
  assert.equal(moodName(parseMood("-2,2")), `${VAL[0]}, ${ARO[4]}`);
  assert.equal(moodName(null), "Not recorded");
  const start = parseMood("1,0");
  assert.equal(tiltSpike(parseMood("-1,0"), start), true, "two steps down, energy held");
  assert.equal(tiltSpike(parseMood("-1,1"), start), true, "energy rising counts");
  assert.equal(tiltSpike(parseMood("0,0"), start), false, "one step is not a spike");
  assert.equal(tiltSpike(parseMood("-1,-1"), start), false, "energy dropped with it");
  assert.equal(tiltSpike(null, start), false);
  assert.equal(tiltSpike(parseMood("-2,2"), null), false, "no start to compare to");
});
