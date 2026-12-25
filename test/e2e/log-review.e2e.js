/* global document -- runs inside the page via page.evaluate */
// Browser smoke test for src/client.js (served as /app.js): the log form's
// pickers, chips and inline cue grading, then the review form. Run with
// `npm run e2e` (needs Chromium: `npx playwright install chromium`). The
// Worker runs on in-memory SQLite, so nothing here touches Cloudflare.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startApp } from "./server.js";
import { heroId } from "../../scripts/lib/ref.mjs";

let app, browser, page;
const errors = [];

async function post(path, form) {
  const res = await fetch(app.origin + path, { method: "POST", headers: { origin: app.origin, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form), redirect: "manual" });
  assert.equal(res.status, 303, `${path}: ${res.status}`);
  return res.headers.get("location");
}

before(async () => {
  app = await startApp();
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  page = await (await browser.newContext()).newPage();
  // Missing art answers 404 on purpose here; only script errors matter.
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await post("/goals/new", { title: "Path to high ground", scope: "", target_pct: "80", status: "active" });
  await post("/cues/new", { then_text: "Wait it out", me_ref: heroId("Wuyang"), enemy_ref: heroId("Orisa"), map_id: "", ally_ref: "", part_id: "", state: "learning" });
});
after(async () => {
  await browser?.close();
  await app?.close();
});

test("log: pickers, chips and inline cue grading save a game", async () => {
  await page.goto(app.origin + "/log");
  assert.equal(await page.evaluate(() => document.documentElement.classList.contains("js")), true, "app.js ran");

  await page.locator("#map").fill("bus");
  await page.getByRole("option", { name: /Busan/ }).click();
  assert.equal(await page.locator("#map").inputValue(), "Busan");

  await page.locator("input[name=hero_0]").fill("wu");
  await page.getByRole("option", { name: /Wuyang/ }).first().click();
  assert.match(await page.locator("input[name=hero_0]").inputValue(), /Wuyang/);

  await page.locator("summary", { hasText: "Add detail" }).click(); // the lobby folds away
  await page.locator("#enemies").fill("ori");
  await page.getByRole("option", { name: /Orisa/ }).first().click();

  // The cue that fits this game shows up to grade while it's fresh.
  const cues = page.locator("[data-log-cues]");
  await cues.waitFor({ state: "visible" });
  assert.match(await cues.innerText(), /Wait it out/);
  await cues.locator("input[value=applied]").first().check({ force: true }); // the grade icon sits over the radio

  await page.getByRole("button", { name: /save|log/i }).last().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/log"));
  const games = app.db.prepare("SELECT id FROM matches").all();
  assert.equal(games.length, 1, "the game was saved");
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM cue_grades").get().n, 1, "the cue grade was saved with it");
  assert.deepEqual(errors, []);
});

test("review: goal tallies, the lesson box and the Mark reviewed gate", async () => {
  const id = app.db.prepare("SELECT id FROM matches").get().id;
  await page.goto(`${app.origin}/games/${id}/review`);
  const hint = page.locator("[data-finish-hint]");
  assert.match(await hint.innerText(), /Still needed/, "nothing counted yet");

  const row = page.locator("[data-goal-row]").first();
  await row.locator("[data-tally=hit]").click();
  await row.locator("[data-tally=hit]").click();
  await row.locator("[data-tally=miss]").click();
  assert.equal(await row.locator("[data-c]").inputValue(), "2");
  assert.equal(await row.locator("[data-t]").inputValue(), "3");
  await row.locator("[data-tally=undo]").click();
  assert.equal(await row.locator("[data-t]").inputValue(), "2", "undo walks back the last tap");

  await page.locator("[data-no-lesson]").check();
  assert.match(await hint.innerText(), /Ready to save/, "the gate opens once goals, cues and a lesson answer are in");

  await page.locator("[data-finish]").click();
  await page.waitForURL((u) => !u.pathname.endsWith("/review"));
  assert.ok(app.db.prepare("SELECT reviewed_at FROM matches WHERE id = ?").get(id).reviewed_at, "marked reviewed");
  const counts = app.db.prepare("SELECT correct, total FROM goal_counts").get();
  assert.deepEqual({ ...counts }, { correct: 2, total: 2 });
  assert.deepEqual(errors, []);
});

test("cue form: the searchable picker filters, picks and sets the real select", async () => {
  await page.goto(`${app.origin}/cues/new`);
  const root = page.locator("[data-pick]").first();
  const select = root.locator("select");
  assert.equal(await select.isHidden(), true, "the native select is hidden behind the picker");
  await root.locator(".sp-btn").click();
  await root.locator(".sp-q").fill("d.va");
  const shown = await root.locator(".sp-o:not([hidden])").allInnerTexts();
  assert.ok(shown.length > 0 && shown.every((t) => /d\.?\s?va/i.test(t)), `search narrows to D.Va: ${shown}`);
  await root.locator(".sp-q").press("Enter");
  assert.match(await select.evaluate((s) => s.selectedOptions[0].textContent), /D\.?Va/i, "Enter picks the top match");
  assert.match(await root.locator(".sp-btn").innerText(), /D\.?Va/i, "the button shows the pick");
  assert.equal(await root.locator(".sp-pop").isHidden(), false, "a multi picker stays open for the next pick");
  await root.locator(".sp-q").press("Enter");
  assert.equal(await select.evaluate((s) => s.selectedOptions.length), 0, "picking it again unticks it");
  assert.deepEqual(errors, []);
});

test("play page: the Log a game dialog opens the real form, and the reminder runs", async () => {
  await page.goto(`${app.origin}/`);
  await page.locator('a[href="/log"]').first().click();
  const dlg = page.locator("dialog[open]");
  await dlg.waitFor();
  await dlg.locator("form[data-log] #map").waitFor();
  assert.equal(page.url(), `${app.origin}/`, "the page underneath stays put");
  await dlg.locator("[data-ld-close]").click();
  assert.equal(await page.locator("dialog[open]").count(), 0, "Close closes it");

  const go = page.locator("[data-r-go]");
  assert.equal(await go.innerText(), "Start beeping");
  await go.click();
  assert.equal(await go.innerText(), "Stop");
  assert.match(await page.locator("[data-r-title]").innerText(), /^\d+:\d\d$|Paused/, "the clock shows m:ss");
  assert.equal(await page.locator("[data-r-goal]").innerText(), await page.locator(".gp-goals .ti a").first().innerText(), "the running card names the goal the panel shows");
  await go.click();
  assert.match(await page.locator("[data-r-state]").innerText(), /^off · every 20 seconds$/);
  assert.equal(await go.innerText(), "Start beeping");
  assert.deepEqual(errors, []);
});

test("log form: swapped-hero rows come and go, and Stadium locks the format to 5v5", async () => {
  await page.goto(`${app.origin}/log`);
  const rows = page.locator("[data-hero-row]:not([hidden])");
  const before = await rows.count();
  await page.locator("[data-add-row]").click();
  assert.equal(await rows.count(), before + 1, "a spare hero row appears");
  await rows.last().locator("[data-remove-row]").click();
  assert.equal(await rows.count(), before, "and goes again");

  await page.locator("details:has(input[name=queue])").evaluateAll((ds) => ds.forEach((d) => (d.open = true)));
  await page.locator("label:has(input[name=queue][value=stadium])").click();
  const formats = await page.locator("input[name=format_id]").evaluateAll((els) => els.map((e) => ({ text: e.parentElement.textContent, disabled: e.disabled, checked: e.checked })));
  assert.ok(formats.length > 0);
  for (const f of formats) {
    if (/5v5/i.test(f.text)) assert.equal(f.checked, true, "5v5 is picked");
    else assert.equal(f.disabled, true, `${f.text.trim()} is off in Stadium`);
  }
  assert.deepEqual(errors, []);
});

test("review: the lesson builder previews the cue and a hero-only lesson saves as a goal", async () => {
  const res = await fetch(app.origin + "/log", {
    method: "POST",
    headers: { origin: app.origin, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ queue: "competitive", format_id: "", map: "busan", hero: "wu", allies: "", enemies: "ori", played_at: "2026-12-03T21:15" }),
    redirect: "manual",
  });
  assert.equal(res.status, 303);
  const id = app.db.prepare("SELECT id FROM matches ORDER BY played_at DESC, id DESC LIMIT 1").get().id;
  await page.goto(`${app.origin}/games/${id}/review`);
  await page.locator(".lesson > details").evaluate((d) => (d.open = true));
  await page.locator("input[name=lesson_mode][value=new]").check({ force: true });
  const preview = page.locator("[data-preview]");
  await page.locator("input[name=then]").fill("hold sleep");
  assert.match(await preview.innerText(), /hold sleep/, "the Then shows in the preview");
  const chip = page.locator("input[name=if_me]").first();
  await chip.check({ force: true });
  assert.equal(await preview.innerText(), "As Wuyang, on Busan, hold sleep.", "the If reads like the server's scope phrase");
  assert.equal(await page.locator("[data-if-summary]").innerText(), "As Wuyang, on Busan", "the folded If reads as one line");
  await page.locator(".if-d summary").click(); // Change opens the chips
  await page.locator("label:has(input[name=if_map]:checked)").click();
  assert.equal(await page.locator("[data-if-summary]").innerText(), "As Wuyang", "and follows the picks");
  assert.match(await preview.innerText(), /^New goal for Wuyang: hold sleep/, "only a hero set means it saves as a goal");
  assert.match(await page.locator("[data-finish]").innerText(), /Save as goal/);
  assert.deepEqual(errors, []);
});

test("log form: side toggles follow the map from the server, keep ticks, and a failed refresh still saves every side", async () => {
  await page.goto(`${app.origin}/log`);
  const toggles = (i) => page.locator(`[data-hero-row] input[name=parts_${i}]`);
  await page.locator("[data-add-row]").click(); // a swapped hero row gets toggles too

  await page.locator("#map").fill("hollywood");
  await page.locator("#map").blur();
  await toggles(0).first().waitFor({ state: "attached" });
  assert.equal(await toggles(0).count(), 6, "three sections and the sides and OT for the first hero");
  assert.equal(await toggles(1).count(), 6, "and the swapped hero");
  // Escort and Hybrid start on the full game with the chips hidden; "Some of game" shows them.
  assert.equal(await page.locator("input[name=pm_0][value=full]").isChecked(), true);
  assert.equal(await toggles(0).first().isVisible(), false, "chips hidden for the full game");
  await page.locator("input[name=pm_0][value=some]").evaluate((e) => e.scrollIntoView({ block: "center" })); // clear of the sticky Save bar
  await page.locator("label:has(input[name=pm_0][value=some])").click();
  assert.equal(await toggles(0).first().isVisible(), true, "Some of game shows the chips");

  // Ticks stay when the choices don't change (same map confirmed again).
  await page.waitForTimeout(300);
  await toggles(0).first().check({ force: true });
  await page.locator("#map").fill("Hollywood");
  await page.locator("#map").blur();
  await page.waitForTimeout(300);
  assert.equal(await toggles(0).first().isChecked(), true, "a ticked section stays ticked");
  assert.equal(await page.locator("input[name=pm_0][value=some]").isChecked(), true, "and Some of game stays picked");

  // Quick Play is one side for the whole game: the side is asked once and the side chips go away.
  await page.locator("details:has(input[name=queue])").evaluateAll((ds) => ds.forEach((d) => (d.open = true)));
  await page.locator("label:has(input[name=queue][value=quickplay])").click();
  await page.locator("input[name=side][value=attack]").waitFor({ state: "attached" });
  assert.equal(await page.locator("input[name=parts_0][value=attack]").count(), 0, "no side chips in Quick Play");

  // New choices (Stadium rounds) start with every box on.
  await page.locator("details:has(input[name=queue])").evaluateAll((ds) => ds.forEach((d) => (d.open = true)));
  await page.locator("label:has(input[name=queue][value=stadium])").click();
  await page.locator("input[name=parts_0][value=r1]").waitFor({ state: "attached" });
  assert.equal(await page.locator("input[name=parts_0]:checked").count(), await toggles(0).count(), "rounds start all on");
  await page.locator("label:has(input[name=queue][value=competitive])").click();
  await page.locator("input[name=parts_0][value=attack]").waitFor({ state: "attached" });

  // The refresh fails right as the player saves: the old map's boxes must not
  // be saved; the hero counts for the full game.
  await page.route("**/log/parts", (r) => r.abort());
  await page.locator("#map").fill("busan");
  await page.locator("#map").blur();
  await page.locator("input[name=hero_0]").fill("wu");
  await page.locator("input[name=hero_0]").blur();
  const before = app.db.prepare("SELECT id FROM matches").all().length;
  await page.getByRole("button", { name: /save|log/i }).last().click();
  await page.waitForURL((u) => !u.pathname.startsWith("/log"), { timeout: 15000 });
  await page.unroute("**/log/parts");
  const rows = app.db.prepare("SELECT id FROM matches").all();
  assert.equal(rows.length, before + 1);
  const saved = app.db.prepare("SELECT COUNT(*) AS n FROM ow_pick_parts hp JOIN match_picks mh ON mh.id = hp.pick_id WHERE mh.slot = 'me' AND mh.match_id = ?").get(rows.at(-1).id).n;
  // Full game: the old map's ticked boxes (Hollywood's) are not carried onto Busan.
  assert.equal(saved, 0, `Busan saved as the full game (${saved} parts)`);
});

test("a failed save keeps the log form as typed, and Save works once the server is back", async () => {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  const before = app.db.prepare("SELECT COUNT(*) AS n FROM matches").get().n;
  await p.goto(app.origin + "/log");
  await p.locator("#map").fill("bus");
  await p.getByRole("option", { name: /Busan/ }).click();
  await p.locator("input[name=hero_0]").fill("wu");
  await p.getByRole("option", { name: /Wuyang/ }).first().click();

  // The server errors: the form stays put with a message, nothing is saved.
  await p.route(app.origin + "/log", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 500, body: "boom" }) : r.continue()));
  await p.getByRole("button", { name: "Save, review later" }).click();
  await p.locator("[data-save-fail]").waitFor();
  assert.match(await p.locator("[data-save-fail]").innerText(), /still here/);
  assert.equal(await p.locator("#map").inputValue(), "Busan");
  assert.match(await p.locator("input[name=hero_0]").inputValue(), /Wuyang/);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM matches").get().n, before);

  // Offline gives the same.
  await p.unroute(app.origin + "/log");
  await ctx.setOffline(true);
  await p.getByRole("button", { name: "Save, review later" }).click();
  await p.locator("[data-save-fail]").waitFor();
  assert.equal(await p.locator("#map").inputValue(), "Busan");

  // Back online, the same click saves.
  await ctx.setOffline(false);
  await p.getByRole("button", { name: "Save, review later" }).click();
  await p.waitForURL((u) => u.searchParams.has("saved"));
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM matches").get().n, before + 1);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("a failed review save keeps the review as entered", async () => {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  app.db.prepare("UPDATE matches SET reviewed_at = NULL").run();
  const id = app.db.prepare("SELECT id FROM matches ORDER BY rowid DESC LIMIT 1").get().id;
  await p.goto(`${app.origin}/games/${id}/review`);
  await p.locator("[data-goal-row]").first().locator("[data-tally=hit]").click();
  await p.locator("[data-no-lesson]").check();
  await p.route(`${app.origin}/games/${id}/review`, (r) => (r.request().method() === "POST" ? r.abort() : r.continue()));
  await p.locator("[data-finish]").click();
  await p.locator("[data-save-fail]").waitFor();
  assert.equal(await p.locator("[data-no-lesson]").isChecked(), true, "the ticked box is still ticked");
  await ctx.close();
});

test("log form: Just now / Earlier time row, 6-stack only in 6v6, and sliding across a selector picks", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${app.origin}/log`);
  await page.locator("summary", { hasText: "Add detail" }).click();
  const played = page.locator("input[name=played_at]");
  assert.equal(await played.inputValue(), "", "Just now saves with no time");
  assert.equal(await played.isVisible(), false, "the field stays out of the way");
  await page.getByRole("button", { name: "Earlier" }).click();
  assert.match(await played.inputValue(), /^\d{4}-\d\d-\d\dT\d\d:\d\d$/, "Earlier starts at 30 minutes ago");
  await page.getByRole("button", { name: "1 h", exact: true }).click();
  const hourAgo = Date.parse(await played.inputValue());
  await page.getByRole("button", { name: "15 min", exact: true }).click();
  assert.ok(Date.parse(await played.inputValue()) > hourAgo, "a nearer quick pick is later");
  await page.getByRole("button", { name: "pick another time" }).click();
  assert.equal(await played.isVisible(), true, "the exact field opens");
  await page.getByRole("button", { name: "Just now" }).click();
  assert.equal(await played.inputValue(), "", "back to now clears it");

  // Phone: the group bar shows numbers; 6 is hidden until a 6v6 format is picked.
  await page.locator("details.q-d").evaluateAll((ds) => ds.forEach((d) => (d.open = true))); // the queue folds after a first game
  const six = page.locator("input[name=stack_size][value='6']");
  assert.equal(await six.locator("xpath=..").isVisible(), false);
  await page.locator("label:has(input[name=format_id])").nth(1).click(); // 6v6
  assert.equal(await six.locator("xpath=..").isVisible(), true);
  // Slide from Solo across to the 4 and let go.
  const bar = page.locator(".queue-segs .seg").nth(2);
  const from = await bar.locator("label").first().boundingBox();
  const to = await bar.locator("label").nth(3).boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
  await page.mouse.up();
  assert.equal(await page.locator("input[name=stack_size]:checked").inputValue(), "4", "sliding across picks");
  await page.locator("label:has(input[name=format_id])").first().click(); // back to 5v5
  assert.equal(await page.locator("input[name=stack_size]:checked").inputValue(), "4", "4 survives");
});

test("review: Add lobby opens the chip pickers, and Save lobby brings the matching cue up", async () => {
  const loc = await post("/log", { queue: "competitive", stack_size: "1", map: "Busan", hero: "Wuyang", allies: "", enemies: "", played_at: "2026-12-05T20:00" });
  const id = loc.split("saved=")[1];
  await page.goto(`${app.origin}/games/${id}/review`);
  assert.doesNotMatch(await page.locator("#rv-form").innerText(), /Wait it out/, "no enemy logged, so the cue isn't asked");
  await page.locator(".rv-lobby summary").click();
  await page.locator("#enemies").fill("ori");
  await page.getByRole("option", { name: /Orisa/ }).first().click();
  await page.locator("#allies").fill("zar");
  await page.getByRole("option", { name: /Zarya/ }).first().click();
  await page.getByRole("button", { name: "Save lobby" }).click();
  await page.waitForURL(/lobby=1/);
  assert.match(await page.locator(".notice").innerText(), /Lobby saved\. 1 more cue came up/);
  assert.match(await page.locator("#rv-form").innerText(), /Wait it out/);
  assert.equal(await page.locator(".rv-facts .faces").count(), 2, "both sides show as faces now");
});

test("play page: on a phone the reminder is one line until opened", async () => {
  const p = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await p.goto(`${app.origin}/`);
  assert.equal(await p.locator("[data-r-fold]").evaluate((d) => d.open), false, "folded on a phone");
  assert.equal(await p.locator("[data-r-go]").isVisible(), false);
  await p.locator("[data-r-fold] summary").click();
  assert.equal(await p.locator("[data-r-go]").isVisible(), true, "opens to the controls");
  await p.close();
});
