// The write statements carry the owner themselves: called with the wrong
// user's id (as a future caller that forgot its own check might), they change
// nothing. Only functions that don't look the row up first can show this.
import { test } from "node:test";
import assert from "node:assert/strict";
import { d1, migratedDb } from "./helpers/d1.js";
import { pickProfile, deleteGameAccount, setShownPlatform, showGameAccount } from "../src/data/social/game-accounts.js";
import { createNote, deleteNote, deleteSource } from "../src/data/practice/sources.js";
import { setCredit } from "../src/data/practice/provenance.js";
import { saveReview } from "../src/data/log/review.js";
import { pinGoal } from "../src/data/practice/goals.js";
import { markDone } from "../src/data/practice/goal-checks.js";

const A = "01JAAAAAAAAAAAAAAAAAAAAAAA";
const B = "01JBBBBBBBBBBBBBBBBBBBBBBB";

function setup() {
  const raw = migratedDb();
  for (const [id, n] of [[A, "a"], [B, "b"]]) raw.prepare("INSERT INTO users (id, email, display_name, username, tz) VALUES (?, ?, ?, ?, 'UTC')").run(id, `${n}@e.com`, n, n);
  const game = raw.prepare("SELECT id FROM games LIMIT 1").get().id;
  return { raw, db: d1(raw), game };
}

test("a wrong user can't pick, show, switch or remove another player's account", async () => {
  const { raw, db, game } = setup();
  raw.prepare("INSERT INTO game_accounts (id, user_id, game_id, account_name, shown, candidates_json) VALUES ('ACC', ?, ?, 'x#1', 0, ?)").run(A, game, JSON.stringify([{ blizzard_id: "p" }]));
  const account = { id: "ACC", candidates: [{ blizzard_id: "p" }] };
  assert.equal(await pickProfile(db, B, account, "p"), false);
  assert.equal(raw.prepare("SELECT blizzard_id FROM game_accounts WHERE id = 'ACC'").get().blizzard_id, null);
  assert.equal(await showGameAccount(db, B, "ACC"), false);
  assert.equal(await setShownPlatform(db, B, "ACC", "console"), false);
  assert.equal(await deleteGameAccount(db, B, "ACC"), false);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM game_accounts").get().n, 1);
  assert.equal(await pickProfile(db, A, account, "p"), true);
  assert.equal(raw.prepare("SELECT blizzard_id FROM game_accounts WHERE id = 'ACC'").get().blizzard_id, "p");
});

test("a wrong user can't add or delete notes on, or delete, another player's source", async () => {
  const { raw, db, game } = setup();
  raw.prepare("INSERT INTO sources (id, user_id, game_id, title, url, created_at, updated_at) VALUES ('S', ?, ?, 'T', 'https://e.com', 'x', 'x')").run(A, game);
  raw.prepare("INSERT INTO source_notes (id, source_id, body, created_at) VALUES ('N', 'S', 'keep', 'x')").run();
  await createNote(db, B, "S", "intruder");
  await deleteNote(db, B, "S", "N");
  await deleteSource(db, B, "S");
  assert.deepEqual(raw.prepare("SELECT body FROM source_notes").all().map((r) => r.body), ["keep"]);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM sources").get().n, 1);
  await createNote(db, A, "S", "mine");
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM source_notes").get().n, 2);
  await deleteNote(db, A, "S", "N");
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM source_notes").get().n, 1);
});

test("a wrong user can't change another player's goal or its credit", async () => {
  const { raw, db, game } = setup();
  raw.prepare("INSERT INTO goals (id, user_id, game_id, title, status, position, target_pct) VALUES ('G', ?, ?, 'g', 'live', 1, 80)").run(A, game);
  raw.prepare("INSERT INTO item_provenance (goal_id, kind) VALUES ('G', 'player')").run();
  await markDone(db, B, "G");
  await pinGoal(db, B, game, "G");
  await setCredit(db, { itemKind: "goal", itemId: "G", userId: B, gameId: game, credit: { text: "x", url: null } });
  assert.equal(raw.prepare("SELECT status FROM goals WHERE id = 'G'").get().status, "live");
  assert.equal(raw.prepare("SELECT pinned_at FROM goals WHERE id = 'G'").get().pinned_at, null);
  assert.equal(raw.prepare("SELECT source_id FROM item_provenance WHERE goal_id = 'G'").get().source_id, null);
});

test("saveReview with a match that isn't the user's changes nothing", async () => {
  const { raw, db, game } = setup();
  raw.prepare("INSERT INTO cues (id, user_id, game_id, if_text, then_text) VALUES ('C', ?, ?, 'if', 'then')").run(A, game);
  const map = raw.prepare("SELECT id, mode_id FROM ow_maps LIMIT 1").get();
  const fmt = raw.prepare("SELECT id FROM ow_game_formats LIMIT 1").get().id;
  raw.prepare("INSERT INTO ow_match_log (id, user_id, game_id, played_at, map_id, mode_id, format_id) VALUES ('M', ?, ?, '2026-01-01T00:00:00Z', ?, ?, ?)").run(A, game, map.id, map.mode_id, fmt);
  await saveReview(db, { m: { id: "M", user_id: B, game_id: game, grades: [], reviewed_at: null }, lesson: { kind: "sharpen", cue_id: "C", then_text: "hijacked" }, reviewed: true });
  assert.equal(raw.prepare("SELECT then_text FROM cues WHERE id = 'C'").get().then_text, "then");
});
