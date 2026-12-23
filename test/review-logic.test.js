import { test } from "node:test";
import assert from "node:assert/strict";
import { goalPct, hitsTarget, ifBits, isGoalLesson, missingForFinish, narrowShown, previewText, tally } from "../src/client/review-logic.js";

test("tally buttons: hit, miss and undo", () => {
  assert.deepEqual(tally(0, 0, "hit"), { c: 1, t: 1 });
  assert.deepEqual(tally(1, 1, "miss"), { c: 1, t: 2 });
  assert.deepEqual(tally(2, 3, "undo", "hit"), { c: 1, t: 2 });
  assert.deepEqual(tally(2, 3, "undo", "miss"), { c: 2, t: 2 });
  assert.deepEqual(tally(0, 0, "undo", "hit"), { c: 0, t: 0 }, "never below zero");
  assert.equal(tally(2, 3, "undo", undefined), null, "nothing to undo");
  assert.deepEqual(tally(5, 5, "undo", "miss"), { c: 5, t: 5 }, "typed numbers can't drop total below correct");
});

test("goal percent and the target mark", () => {
  assert.equal(goalPct(0, 0), 0);
  assert.equal(goalPct(2, 3), 67);
  assert.equal(hitsTarget(4, 5, "80"), true);
  assert.equal(hitsTarget(3, 5, "80"), false);
  assert.equal(hitsTarget(0, 0, "0"), false, "no games counted is not a hit");
});

test("the lesson preview reads like the server's scope phrase", () => {
  assert.equal(ifBits({ me: "Ana", map: "Busan", part: "Attack", ally: "", enemy: "vs Winston" }), "as Ana, Busan (Attack), vs. Winston");
  assert.equal(ifBits({ me: "", map: "", part: "", ally: "", enemy: "" }), "");
  assert.equal(previewText("as Ana, Busan", "hold sleep"), "As Ana, Busan, hold sleep.");
  assert.equal(previewText("", ""), "…, ….");
});

test("a lesson with only the hero set saves as a goal", () => {
  assert.equal(isGoalLesson("new", { me: "Ana", map: "", part: "", ally: "", enemy: "" }), true);
  assert.equal(isGoalLesson("new", { me: "Ana", map: "Busan", part: "", ally: "", enemy: "" }), false);
  assert.equal(isGoalLesson("sharpen", { me: "Ana", map: "", part: "", ally: "", enemy: "" }), false);
  assert.equal(isGoalLesson("new", { me: "", map: "", part: "", ally: "", enemy: "" }), false);
});

test("what's still needed before Mark reviewed", () => {
  const ok = { goalsOk: true, checksOk: true, cuesOk: true, hasLesson: false, mode: undefined, sharpenPicked: false, then: "", slots: {}, bits: "", noLessonTicked: false };
  assert.deepEqual(missingForFinish(ok), ["a lesson, or tick Nothing new this game"]);
  assert.deepEqual(missingForFinish({ ...ok, noLessonTicked: true }), []);
  assert.deepEqual(missingForFinish({ ...ok, hasLesson: true }), [], "a lesson already saved counts");
  assert.deepEqual(missingForFinish({ ...ok, goalsOk: false, checksOk: false, cuesOk: false, noLessonTicked: true }), ["goal counts", "the spot check", "a grade on every cue"]);
  const newCue = { ...ok, mode: "new", then: "hold sleep", bits: "as Ana, Busan", slots: { me: "Ana", map: "Busan" } };
  assert.deepEqual(missingForFinish(newCue), []);
  assert.equal(missingForFinish({ ...newCue, then: "" }).length, 1, "a new lesson needs its Then");
  assert.equal(missingForFinish({ ...newCue, bits: "" }).length, 1, "and an If");
  const sharpen = { ...ok, mode: "sharpen", sharpenPicked: true, then: "wait", slots: { map: "Busan" } };
  assert.deepEqual(missingForFinish(sharpen), []);
  assert.equal(missingForFinish({ ...sharpen, slots: { me: "Ana" } }).length, 1, "a sharpened cue needs a map, ally or enemy in its If");
  assert.equal(missingForFinish({ ...sharpen, sharpenPicked: false }).length, 1);
});

test("the narrow-it strip shows for cues that rarely come up", () => {
  assert.equal(narrowShown("not_seen", false, 5, 1), true);
  assert.equal(narrowShown("not_seen", false, 4, 0), false, "needs 5 sightings");
  assert.equal(narrowShown("not_seen", false, 8, 3), false, "came up more than a quarter of the time");
  assert.equal(narrowShown("not_seen", true, 8, 1), false, "a partial cue is already narrow");
  assert.equal(narrowShown("applied", false, 8, 1), false);
});
