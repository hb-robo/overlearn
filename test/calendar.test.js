// The profile's 30-day calendar: day buckets in the player's zone, and the
// markup showing counts only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dayCounts } from "../src/data/stats/calendar.js";
import { calendarBlock as calendarHeatmap } from "../src/pages/calendar-bits.js";
import { d1, migratedDb } from "./helpers/d1.js";

const NOW = Date.parse("2026-12-10T21:00:00Z");

test("calendar shows 30 days, fill by games logged, bar by share reviewed", () => {
  const counts = new Map([["2026-12-09", { n: 4, rev: 2 }], ["2026-12-10", { n: 1, rev: 0 }]]);
  const out = String(calendarHeatmap(counts, { tz: "UTC", nowMs: NOW }));
  assert.equal((out.match(/class="cal-c l\d/g) ?? []).length, 30);
  assert.match(out, /9 Dec: 4 games · 2 reviewed/);
  assert.match(out, /width:50%/);
  assert.match(out, /4 logged · 2 reviewed|5 logged · 2 reviewed/);
  assert.match(out, /cal-c l1 today/);
  assert.match(out, /Dec 1/);
  assert.doesNotMatch(out, /win|loss|check-?in/i);
});

test("dayCounts buckets by the player's local day", async () => {
  const db = d1(migratedDb());
  const q = (sql, ...a) => db.prepare(sql).bind(...a).run();
  const g = await db.prepare("SELECT id FROM games LIMIT 1").first();
  const m = await db.prepare("SELECT id, mode_id FROM ow_maps LIMIT 1").first();
  await q("INSERT INTO users (id, email, display_name) VALUES ('U1', 'a@b.c', 'U')");
  const ins = (id, at, rev) => q("INSERT INTO ow_match_log (id, user_id, game_id, played_at, map_id, mode_id, reviewed_at) VALUES (?, 'U1', ?, ?, ?, ?, ?)", id, g.id, at, m.id, m.mode_id, rev);
  // 02:00Z on the 10th is still the 9th in New York.
  await ins("M1", "2026-12-10T02:00:00Z", "2026-12-10T03:00:00Z");
  await ins("M2", "2026-12-09T20:00:00Z", null);
  await ins("M3", "2026-10-01T20:00:00Z", null);
  const c = await dayCounts(db, "U1", g.id, "America/New_York", null, "2026-12-10T21:00:00Z");
  assert.deepEqual(c.get("2026-12-09"), { n: 2, rev: 1 });
  assert.equal(c.size, 1);
});
