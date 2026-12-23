import { test } from "node:test";
import assert from "node:assert/strict";
import { beepTimes, clockText, volumeGain, wedgeDash } from "../src/client/reminder-logic.js";
import { isPlainClick, wasSaved } from "../src/client/log-dialog-logic.js";

test("volume: silent at 0, 0.6 at most, finer at the low end", () => {
  assert.equal(volumeGain(0), 0);
  assert.equal(volumeGain(100), 0.6);
  assert.ok(volumeGain(50) < 0.3, "half the slider is well under half the gain");
});

test("beeps fill the horizon one step apart and say where to resume", () => {
  const { times, next } = beepTimes(20, 0, 20, 100);
  assert.deepEqual(times, [20, 40, 60, 80], "the horizon is exclusive");
  assert.equal(next, 100);
  assert.deepEqual(beepTimes(100, 10, 20, 100).times, [100], "a refill only adds what's missing");
  assert.deepEqual(beepTimes(500, 0, 20, 100), { times: [], next: 500 }, "already scheduled far enough");
});

test("the clock shows m:ss, rounded up", () => {
  assert.equal(clockText(0), "0:00");
  assert.equal(clockText(0.2), "0:01");
  assert.equal(clockText(59.4), "1:00");
  assert.equal(clockText(125), "2:05");
});

test("the pie drains with the time left and never overfills", () => {
  assert.equal(wedgeDash(10, 20, 50), "25.00 50");
  assert.equal(wedgeDash(20, 20, 50), "50.00 50");
  assert.equal(wedgeDash(25, 20, 50), "50.00 50");
  assert.equal(wedgeDash(0, 20, 50), "0.00 50");
});

test("log dialog: what counts as saved, and which clicks open it", () => {
  assert.equal(wasSaved(true, "https://x.test/?saved=1"), true);
  assert.equal(wasSaved(true, "https://x.test/?a=1&saved=1"), true);
  assert.equal(wasSaved(false, "https://x.test/?saved=1"), false, "no redirect means the form came back");
  assert.equal(wasSaved(true, "https://x.test/log"), false);
  assert.equal(isPlainClick({ button: 0 }), true);
  assert.equal(isPlainClick({ button: 0, ctrlKey: true }), false);
  assert.equal(isPlainClick({ button: 1 }), false);
});
