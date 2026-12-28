// /reference/facts: every Overwatch fact table the site keeps, readable by
// anyone and editable by an admin (whole-page forms like the heroes editor).
// Facts the game's art source refreshes (kit descriptions and icons, rank
// images, season starts) remember a hand edit, so a refresh leaves it alone.
import { html, raw } from "../lib/html.js";
import { readForm, redirect, HttpError } from "../lib/http.js";
import { fmtDateTime, fromLocalInput, toLocalInput } from "../lib/time.js";
import { ADD_ROWS, FACTS, factEnv, loadFacts, saveFacts } from "../data/ow/fact-editor.js";
import { seasonStmts } from "../data/ow/patches.ts";
import { errorBox, portrait } from "./layout.js";
import { formActions } from "./form-bits.js";
import { refPage } from "./reference.js";

const val = (v) => (v == null ? "" : String(v));

function def(ctx) {
  const d = FACTS[ctx.params.id];
  if (!d) throw new HttpError(404, "No such fact table.");
  return d;
}

async function heroFor(ctx, d, env) {
  if (!d.byHero) return null;
  const slug = ctx.url.searchParams.get("hero");
  return env.heroList.find((h) => h.slug === slug) ?? null;
}

const picker = (ctx, ref, d, env, hero, path) => html`<div class="row u-gap6-mb4 u-wrap" role="group" aria-label="Pick a hero">${env.heroList.map((h) => html`<a class="btn sm${hero?.id === h.id ? " pri" : ""}" href="${path}?hero=${h.slug}" aria-label="${h.name}">${portrait(ref, h.id, "sm")}${h.name}</a>`)}</div>`;

function cell(col, row, env, tz) {
  const v = row[col.k];
  if (col.show) return html`${col.show(row, env) ?? ""}`;
  if (col.type === "datetime") return v ? fmtDateTime(v, tz) : "";
  if (col.type === "url") return v ? html`<a href="${v}" rel="noopener" target="_blank">link</a>` : "";
  if (col.type === "long") return html`<span class="small">${val(v)}</span>`;
  return val(v);
}
const handTag = (row, col) => (row._locked?.includes(col.k) ? html` <span class="tag late" title="Set by hand; refreshes leave it alone">by hand</span>` : "");

export async function index(ctx) {
  const ref = await ctx.ref();
  const admin = !!ctx.user?.is_admin;
  const hand = await ctx.db.prepare("SELECT CASE field WHEN 'subrole_id' THEN 'hero-roles' ELSE table_name END AS t, COUNT(*) AS n FROM ow_fact_edits GROUP BY t").all();
  const handBy = new Map(hand.results.map((r) => [r.t, r.n]));
  const count = async (d) => ctx.db.prepare(d.count ?? `SELECT COUNT(*) AS n FROM ${d.table}${d.where ? ` WHERE ${d.where}` : ""}`).first("n");
  // One list, grouped by topic. Screens with their own page (heroes, maps,
  // modes, patches) and the fact tables sit side by side; every line has a count.
  const own = (title, view, edit, n, editLabel = "Edit") => ({ title, view, edit, n, editLabel, hand: null });
  const synced = (table, r) => ({ ...r, hand: handBy.get(table) ?? 0 });
  const fact = async (key) => { const d = FACTS[key]; return { title: d.title, view: `/reference/facts/${key}`, edit: d.readOnly ? null : `/reference/facts/${key}/edit`, n: await count(d), editLabel: "Edit", hand: d.cols.some((c) => c.sync) ? (handBy.get(d.editTable ? key : d.table) ?? 0) : null }; };
  const note = (r, text) => ({ ...r, note: text });
  const OVERFAST = html`<a href="https://github.com/TeKrop/overfast-api" rel="noopener">OverFast</a>`;
  const sections = [
    ["From OverFast", html`An unofficial API over Blizzard's public pages (${OVERFAST}). Every 3 hours the site reads its role, hero, map and mode lists and makes ours match; hero pages are read again after each patch. A field an admin set by hand is left alone, and nothing is deleted.`, [
      note(synced("ow_heroes", own("Heroes and art keys", "/reference/heroes", "/reference/heroes/edit", ref.heroes.length)), "names, roles, portraits, hit points and story; short names and nicknames are ours"),
      note(await fact("roles"), "the three roles, with icons and descriptions"),
      note(await fact("subroles"), "a new sub-role appears with its first hero"),
      note(await fact("hero-roles"), "each hero's role and sub-role, with history"),
      note(synced("ow_maps", own("Maps", "/reference/maps", "/reference/maps/edit", ref.maps.length)), "names, modes, banners, location and where each is played"),
      note(synced("ow_game_modes", own("Modes", "/reference/modes", "/reference/modes/edit", ref.modes.length)), "names, icons, descriptions and whether each is in the queue"),
      note(await fact("abilities"), "hero kits"),
      note(await fact("perks"), "hero kits"),
      note(await fact("stadium-powers"), "hero kits"),
      note(await fact("hero-stats"), "pick, win and ban rates, read weekly; the count is the latest reading"),
      note(await fact("ranks"), "rank images; the ranks themselves are curated"),
      note(await fact("rank-divisions"), "division images; the divisions themselves are curated"),
    ]],
    ["Curated by hand", html`Not in OverFast: written by us from the game and edited here. Flashpoint point names follow the Overwatch wiki, and hero groups are our own reading of the game.`, [
      own("Hero groups", "/reference/heroes#groups", "/reference/heroes/groups/new", ref.groups.filter((g) => g.kind === "curated").length, "New group"),
      own("Map parts (sub-maps and points)", "/reference/maps", "/reference/maps/edit", await ctx.db.prepare("SELECT COUNT(*) AS n FROM ow_map_parts WHERE kind <> 'round'").first("n")),
      note(own("Stadium rounds (R1 to R7 on every map)", "/reference/maps#rounds", null, await ctx.db.prepare("SELECT COUNT(*) AS n FROM ow_map_parts WHERE kind = 'round'").first("n")), "seeded with each map; not edited"),
      own("Map groups", "/reference/maps#groups", "/reference/maps/groups/new", ref.mapGroups.length, "New group"),
      await fact("situations"),
      own("Queue formats", "/reference/modes#formats", "/reference/modes/edit", ref.formats.length),
    ]],
    ["From Blizzard's patch notes", html`Read every 3 hours from <a href="https://overwatch.blizzard.com/en-us/news/patch-notes/" rel="noopener">Blizzard's patch notes</a>. Rows are only added; seasons come from "Season N" patch titles.`, [
      await fact("seasons"),
      own("Patches", "/reference/patches", "/reference/patches/new", await ctx.db.prepare("SELECT COUNT(*) AS n FROM ow_game_patches").first("n"), "Add"),
    ]],
  ];
  const kit = await ctx.db.prepare("SELECT COUNT(*) AS n, MAX(synced_at) AS last, SUM(error IS NOT NULL) AS bad FROM ow_kit_sync").first();
  const cat = await ctx.db.prepare("SELECT kind, entries, synced_at, error FROM ow_catalog_sync ORDER BY kind").all();
  const row = (r) => html`<tr><td><a href="${r.view}">${r.title}</a>${r.note ? html` <span class="small muted">${r.note}</span>` : ""}</td><td class="r num">${r.n ?? ""}</td><td class="r num">${r.hand ?? html`<span class="muted" title="Refreshes only add rows here, so hand edits are not tracked">–</span>`}</td>${admin ? html`<td class="r">${r.edit ? html`<a class="btn sm" href="${r.edit}">${r.editLabel}</a>` : ""}</td>` : ""}</tr>`;
  const body = html`${sections.map(([title, blurb, rows]) => html`<section class="panel"><div class="panel-h"><h2>${title}</h2><span class="aside">${rows.length}</span></div>
<p class="small muted u-m0">${blurb}</p>
<table class="idx"><thead><tr><th>Table</th><th class="r">Rows</th><th class="r">Edited by hand</th>${admin ? html`<th></th>` : ""}</tr></thead><tbody>${rows.map(row)}</tbody></table></section>`)}
<p class="small muted u-m0">Rows is every row in the table, the same number its own page shows. Edited by hand counts fields an admin changed that a refresh would otherwise write; a dash means refreshes only add new rows to that table and never change one, so there is nothing to track.</p>
<section class="panel"><div class="panel-h"><h2>OverFast refresh</h2></div>
<p class="small muted u-m0"><strong>Lists:</strong> ${cat.results.length ? cat.results.map((c, i) => html`${i ? "; " : ""}${c.entries} ${c.kind}${c.synced_at ? html`, last at ${fmtDateTime(c.synced_at, ctx.user?.tz ?? "UTC")}` : ""}${c.error ? " (the latest try failed)" : ""}`) : "not read yet"}.</p>
<p class="small muted u-m0"><strong>Hero kits:</strong> ${kit?.n ?? 0} heroes read${kit?.last ? html`, last at ${fmtDateTime(kit.last, ctx.user?.tz ?? "UTC")}` : ""}${kit?.bad ? html`, ${kit.bad} with an error (retried after six hours)` : ""}. The refresh only adds and updates; nothing is ever deleted, and fields you set by hand are skipped.</p></section>`;
  return refPage(ctx, { title: "Game data", intro: `Everything the site keeps about ${ctx.game?.name ?? "the game"}. ${admin ? "Open a table to see it, or Edit to change it." : "Open a table to see it; only admins can edit."} Facts that refresh automatically remember what an admin sets by hand.`, body });
}

export async function view(ctx) {
  const d = def(ctx);
  const ref = await ctx.ref();
  const env = await factEnv(ctx.db);
  const hero = await heroFor(ctx, d, env);
  const rows = !d.byHero || hero ? await loadFacts(ctx.db, d, hero?.id) : [];
  const tz = ctx.user?.tz ?? "UTC";
  const editHref = !d.readOnly && (!d.byHero || hero) ? `/reference/facts/${ctx.params.id}/edit${hero ? `?hero=${hero.slug}` : ""}` : null;
  const body = html`${d.byHero ? picker(ctx, ref, d, env, hero, `/reference/facts/${ctx.params.id}`) : ""}
${d.byHero && !hero ? html`<p class="sub">Pick a hero.</p>` : html`<section class="panel"><div class="panel-h"><h2>${d.title}${hero ? html` · ${hero.name}` : ""}</h2><span class="aside">${rows.length}</span></div>
<div class="tscroll"><table><thead><tr>${d.cols.map((c) => html`<th>${c.label}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${d.cols.map((c) => html`<td>${cell(c, r, env, tz)}${handTag(r, c)}</td>`)}</tr>`)}</tbody></table></div></section>`}`;
  return refPage(ctx, { title: d.title, intro: d.intro, body, edit: editHref, saved: ctx.url.searchParams.get("saved") ? "Saved." : "" });
}

function input(col, row, env, tz, name, value, adding = false) {
  const label = col.label;
  if (col.type === "ro") return cell(col, row, env, tz);
  if (col.type === "long") return html`<textarea class="inp sm" name="${name}" rows="3" maxlength="${col.max}" aria-label="${label}">${value ?? ""}</textarea>`;
  if (col.type === "datetime") return html`<input class="inp sm mono" type="datetime-local" name="${name}" value="${value ? toLocalInput(value, tz) : ""}"${col.nullable || adding ? "" : raw(" required")} aria-label="${label}">`;
  if (col.type === "int") return html`<input class="inp sm u-w80" inputmode="numeric" name="${name}" value="${val(value)}" aria-label="${label}">`;
  if (col.type === "select") return html`<select class="inp sm" name="${name}" aria-label="${label}">${col.nullable ? html`<option value="">none</option>` : ""}${col.options(row, env).map(([v, t]) => html`<option value="${v}"${String(v) === String(value) ? raw(" selected") : ""}>${t}</option>`)}</select>`;
  return html`<input class="inp sm${col.type === "url" ? " u-w220" : " u-w170"}" name="${name}" value="${val(value)}" maxlength="${col.max ?? 500}" aria-label="${label}"${col.type === "url" ? raw(' inputmode="url" placeholder="https://"') : ""}>`;
}

async function editPage(ctx, d, { errors = [], status = 200, form = null } = {}) {
  const ref = await ctx.ref();
  const env = await factEnv(ctx.db);
  const hero = await heroFor(ctx, d, env);
  const tz = ctx.user.tz;
  const rows = !d.byHero || hero ? await loadFacts(ctx.db, d, hero?.id) : [];
  const path = `/reference/facts/${ctx.params.id}`;
  const post = (k, id, saved) => (form?.has(`${k}_${id}`) ? form.get(`${k}_${id}`) : saved);
  const body = html`${errorBox(errors)}
${d.byHero ? picker(ctx, ref, d, env, hero, `${path}/edit`) : ""}
${d.byHero && !hero ? html`<p class="sub">Pick a hero.</p>` : html`<form method="post" action="${ctx.url.pathname}${hero ? `?hero=${hero.slug}` : ""}" class="bld-form">
<section class="panel"><div class="panel-h"><h2>${d.title}${hero ? html` · ${hero.name}` : ""}</h2><span class="aside">${rows.length}</span></div>
<table class="bld"><thead><tr>${d.cols.map((c) => html`<th>${c.label}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${d.cols.map((c) => html`<td>${input(c, r, env, tz, `${c.k}_${r._id}`, post(c.k, r._id, r[c.k]))}${c.sync && r._locked.includes(c.k) ? html`<div class="tiny"><span class="tag late">by hand</span> <label class="muted"><input type="checkbox" name="rs_${c.k}_${r._id}" value="1"> use synced</label></div>` : ""}</td>`)}</tr>`)}</tbody></table></section>
${d.add ? html`<section class="panel"><div class="panel-h"><h2>Add</h2><span class="aside">leave blank to skip</span></div>
<table class="bld"><thead><tr>${d.add.cols.map((c) => html`<th>${c.label}</th>`)}</tr></thead><tbody>${Array.from({ length: ADD_ROWS }, (_, i) => html`<tr>${d.add.cols.map((c) => html`<td>${input(c, {}, env, tz, `new_${c.k}_${i}`, form?.get(`new_${c.k}_${i}`) ?? "", true)}</td>`)}</tr>`)}</tbody></table></section>` : ""}
${formActions("Save changes", `${path}${hero ? `?hero=${hero.slug}` : ""}`)}</form>`}`;
  return refPage(ctx, { title: d.title, intro: d.intro, body, status, editing: true });
}

function editableDef(ctx) {
  const d = def(ctx);
  if (d.readOnly) throw new HttpError(404, "This table can't be edited.");
  return d;
}

export async function editShow(ctx) { return editPage(ctx, editableDef(ctx)); }

export async function editSave(ctx) {
  const d = editableDef(ctx);
  const env = await factEnv(ctx.db);
  const hero = await heroFor(ctx, d, env);
  if (d.byHero && !hero) throw new HttpError(400, "Pick a hero first.");
  const form = await readForm(ctx.request);
  const res = await saveFacts(ctx.db, d, { userId: ctx.user.id, form, env, tz: ctx.user.tz, fromLocal: fromLocalInput, heroId: hero?.id ?? null });
  if (res.errors) return editPage(ctx, d, { errors: res.errors, status: 400, form });
  // A season's start moves the patches that belong to it.
  if (ctx.params.id === "seasons") await ctx.db.batch(seasonStmts(ctx.db));
  return redirect(`/reference/facts/${ctx.params.id}?saved=1${hero ? `&hero=${hero.slug}` : ""}`);
}
