import { test } from "node:test";
import assert from "node:assert/strict";
import { addName, finishTyped, splitNames, step, suggest } from "../src/client/pick-logic.js";

const heroes = [
  { name: "Wuyang", tag: "Support", aliases: ["wu"] },
  { name: "Orisa", tag: "Tank", aliases: [] },
  { name: "Ana", tag: "Support", aliases: [] },
];

test("suggest lists matches and closes once the full name is typed", () => {
  assert.equal(suggest("wu", heroes)[0].name, "Wuyang");
  assert.deepEqual(suggest("", heroes), []);
  assert.deepEqual(suggest("Orisa", heroes), [], "an exact, only match needs no list");
  assert.deepEqual(suggest("zzzz", heroes), []);
});

test("arrow keys wrap around the list", () => {
  assert.equal(step(0, 3, 1), 1);
  assert.equal(step(2, 3, 1), 0);
  assert.equal(step(0, 3, -1), 2);
  assert.equal(step(0, 1, -1), 0);
});

test("chips: splitting, de-duplicating and finishing half-typed text", () => {
  assert.deepEqual(splitNames(" Wuyang, ,Orisa ,"), ["Wuyang", "Orisa"]);
  assert.deepEqual(splitNames(""), []);
  assert.deepEqual(addName(["Ana"], "Orisa"), ["Ana", "Orisa"]);
  assert.deepEqual(addName(["Ana"], "Ana"), ["Ana"], "no doubles");
  assert.deepEqual(addName(["Ana"], ""), ["Ana"], "no empties");
  assert.equal(finishTyped("wu", heroes, { keepUnmatched: true }), "Wuyang");
  assert.equal(finishTyped("  ", heroes, { keepUnmatched: true }), null);
  assert.equal(finishTyped("zzzz", heroes, { keepUnmatched: true }), "zzzz", "on send, unknown text still counts");
  assert.equal(finishTyped("zzzz", heroes, { keepUnmatched: false }), null, "Enter takes a match only");
});

test("picker search ignores case, accents, dots, spaces and hyphens", async () => {
  const { matchesQuery, normKey, stepClamped } = await import("../src/client/pick-logic.js");
  assert.equal(normKey("D.Va"), "dva");
  assert.equal(normKey("Lúcio"), "lucio");
  assert.equal(normKey("Soldier: 76"), "soldier:76");
  assert.equal(normKey("King's Row"), "kingsrow");
  assert.equal(normKey("Wrecking-Ball"), "wreckingball");
  assert.equal(matchesQuery(normKey("D.Va"), normKey("d va")), true);
  assert.equal(matchesQuery(normKey("Ana"), normKey("zz")), false);
  assert.equal(matchesQuery(normKey("Ana"), ""), true, "an empty search shows everything");
  assert.equal(stepClamped(-1, 3, 1), 0, "down from nothing lands on the first row");
  assert.equal(stepClamped(2, 3, 1), 2, "down stops at the last row");
  assert.equal(stepClamped(0, 3, -1), 0, "up stops at the first row");
  assert.equal(stepClamped(2, 3, -1), 1);
});
