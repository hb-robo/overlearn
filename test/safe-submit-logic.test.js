import { test } from "node:test";
import assert from "node:assert/strict";
import { keepsForm } from "../src/client/safe-submit-logic.js";

test("a failed or unauthorised save keeps the form; a page or redirect does not", () => {
  for (const s of [500, 502, 503, 401, 403]) assert.equal(keepsForm(s), true, String(s));
  for (const s of [200, 303, 400, 404]) assert.equal(keepsForm(s), false, String(s));
});
