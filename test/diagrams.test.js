// The generated data-model diagrams must match the migrations. A new table needs
// a group in docs/data-model/dbml-meta.json; then run `npm run diagrams`.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

for (const script of ["gen-dbml", "gen-er"])
  test(`${script} output is current`, () => {
    try {
      execFileSync("node", ["--no-warnings", `scripts/diagrams/${script}.mjs`, "--check"], { stdio: "pipe", encoding: "utf8" });
    } catch (e) {
      assert.fail(`${e.stderr || e.message}`);
    }
  });
