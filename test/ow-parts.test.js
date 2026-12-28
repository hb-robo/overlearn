import { test } from "node:test";
import assert from "node:assert/strict";
import { heroCredit } from "../src/data/practice/plan.js";

const r = (match_id, hero_id, part_id = null, dim = "stage", mh_id = hero_id) => ({ match_id, hero_id, part_id, dim, mh_id });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} vs ${b}`);

test("goal credit splits a game over stages and sides, and ignores the OT swap", () => {
  // A on Attack, B on Defense: each gets half the game.
  let c = heroCredit([r("g", "A", "att", "side"), r("g", "B", "def", "side")]);
  near(c.credit.get("A"), 0.5);
  near(c.credit.get("B"), 0.5);
  // The OT swap is not a stretch of the game: a hero logged only OT counts as the whole game.
  c = heroCredit([r("g", "A", "ot", "swap"), r("g", "B")]);
  near(c.credit.get("A"), 0.5);
  near(c.credit.get("B"), 0.5);
  // A played the 1st section on Attack; B played the rest on both sides. Cells: (1st,att) (1st,def) (2nd,att) (2nd,def).
  c = heroCredit([r("g", "A", "s1", "stage"), r("g", "A", "att", "side"), r("g", "B", "s2", "stage"), r("g", "C", "def", "side")]);
  // 1st+att: A only (B is not on 1st) = 1/4 to A. 1st+def: C only (A is not on def; B not on 1st) -> nobody but C? C has no stage so whole in stage: A is not on def, so C = 1/4.
  near(c.credit.get("A"), 1 / 4);
  near(c.credit.get("C"), 1 / 4 + 1 / 4 * 0.5);
  // The credits of a game sum to the cells somebody covered.
  const total = [...c.credit.values()].reduce((a, b) => a + b, 0);
  assert.ok(total <= 1 + 1e-9);
});

test("a part with no dimension counts as a stage, as before", () => {
  const c = heroCredit([{ match_id: "g", hero_id: "A", part_id: "p1", mh_id: "a" }, { match_id: "g", hero_id: "A", part_id: "p2", mh_id: "a" }, { match_id: "g", hero_id: "B", part_id: "p2", mh_id: "b" }]);
  near(c.credit.get("A"), 0.5 + 0.25);
  near(c.credit.get("B"), 0.25);
});
