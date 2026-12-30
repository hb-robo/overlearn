// /reference/facts: every Overwatch fact table the site keeps, readable by
// anyone and editable by an admin, plus the edit pages of heroes, maps and
// modes. Each edit page is one form, so a pass of fixes is one save. Facts a
// refresh also writes remember a hand edit, so the refresh leaves it alone.
import { html, raw } from "../lib/html.js";
import { readForm, redirect, HttpError } from "../lib/http.js";
import { fmtDateTime, fromLocalInput, toLocalInput } from "../lib/time.js";
import { ROLE_ICONS } from "../icons.js";
import { addRows, loadFacts, saveFacts } from "../data/fact-editor.js";
import { EDITORS, FACTS, factEnv } from "../data/ow/fact-tables.js";
import { syncCatalog } from "../data/ow/overfast/sync-catalog.ts";
import { syncHeroKits } from "../data/ow/overfast/sync-hero-kits.ts";
import { seasonStmts } from "../data/ow/patches.ts";
import { errorBox, mapImage, portrait } from "./layout.js";
import { formActions } from "./form-bits.js";
import { refPage } from "./reference.js";

const val = (v) => (v == null ? "" : String(v));

function def(ctx) {
  const d = FACTS[ctx.params.id];
  if (!d) throw new HttpError(404, "No such fact table.");
  return d;
}

async function heroFor(ctx, d, env) {
  if (!d.per) return null;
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

// What a manual sync did, from the "changed.heroes.errors" that sync() redirects with.
function syncedNotice(value) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value ?? "");
  if (!m) return "";
  const [, changed, heroes, errors] = m.map(Number);
  const some = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
  const text = `${changed ? `${some(changed, "row")} added or changed` : "Nothing new"} in OverFast's role, hero, map and mode lists. ${some(heroes, "hero page")} read.${errors ? ` ${some(errors, "error")}, see the Worker logs.` : ""}`;
  return html`<div class="notice ${errors ? "due" : "ok"}" role="status">${text}</div>`;
}

// Runs the cron's OverFast list and hero page syncs on demand. Hero pages are read
// only if they are due, 20 at a time.
export async function sync(ctx) {
  let changed = 0, heroes = 0, errors = 0;
  try {
    const catalog = await syncCatalog(ctx.env);
    changed = [catalog.heroesAdded, catalog.subrolesAdded, catalog.modesAdded, catalog.mapsAdded, catalog.rolesMoved, catalog.subrolesMoved, catalog.updated].flat().length;
    const kits = await syncHeroKits(ctx.env);
    heroes = kits.read;
    errors = catalog.errors.length + kits.errors.length;
    console.log(JSON.stringify({ catalogSync: catalog, kitSync: kits }));
  } catch (e) {
    console.error("manual OverFast sync failed", e);
    errors += 1;
  }
  return redirect(`/reference/facts?synced=${[changed, heroes, errors].map((n) => Math.min(n, 999)).join(".")}`);
}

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
  const kit = await ctx.db.prepare("SELECT COUNT(synced_at) AS n, MAX(synced_at) AS last, SUM(error IS NOT NULL) AS bad FROM ow_kit_sync").first();
  const cat = await ctx.db.prepare("SELECT kind, entries, synced_at, error FROM ow_catalog_sync ORDER BY kind").all();
  const row = (r) => html`<tr><td><a href="${r.view}">${r.title}</a>${r.note ? html` <span class="small muted">${r.note}</span>` : ""}</td><td class="r num">${r.n ?? ""}</td><td class="r num">${r.hand ?? html`<span class="muted" title="Refreshes only add rows here, so hand edits are not tracked">–</span>`}</td>${admin ? html`<td class="r">${r.edit ? html`<a class="btn sm" href="${r.edit}">${r.editLabel}</a>` : ""}</td>` : ""}</tr>`;
  const body = html`${sections.map(([title, blurb, rows]) => html`<section class="panel"><div class="panel-h"><h2>${title}</h2><span class="aside">${rows.length}</span></div>
<p class="small muted u-m0">${blurb}</p>
<table class="idx"><thead><tr><th>Table</th><th class="r">Rows</th><th class="r">Edited by hand</th>${admin ? html`<th></th>` : ""}</tr></thead><tbody>${rows.map(row)}</tbody></table></section>`)}
<p class="small muted u-m0">Rows is every row in the table, the same number its own page shows. Edited by hand counts fields an admin changed that a refresh would otherwise write; a dash means refreshes only add new rows to that table and never change one, so there is nothing to track.</p>
<section class="panel"><div class="panel-h"><h2>OverFast refresh</h2></div>
<p class="small muted u-m0"><strong>Lists:</strong> ${cat.results.length ? cat.results.map((c, i) => html`${i ? "; " : ""}${c.entries} ${c.kind}${c.synced_at ? html`, last at ${fmtDateTime(c.synced_at, ctx.user?.tz ?? "UTC")}` : ""}${c.error ? " (the latest try failed)" : ""}`) : "not read yet"}.</p>
<p class="small muted u-m0"><strong>Hero kits:</strong> ${kit?.n ?? 0} heroes read${kit?.last ? html`, last at ${fmtDateTime(kit.last, ctx.user?.tz ?? "UTC")}` : ""}${kit?.bad ? html`, ${kit.bad} with an error (retried after six hours)` : ""}. The refresh only adds and updates; nothing is ever deleted, and fields you set by hand are skipped.</p></section>`;
  return refPage(ctx, { title: "Game data", intro: `Everything the site keeps about ${ctx.game?.name ?? "the game"}. ${admin ? "Open a table to see it, or Edit to change it." : "Open a table to see it; only admins can edit."} Facts that refresh automatically remember what an admin sets by hand.`, body,
    actions: html`<form method="post" action="/reference/facts/sync"><button class="btn sm">Sync OverFast now</button></form>`,
    notice: admin ? syncedNotice(ctx.url.searchParams.get("synced")) : "" });
}

export async function view(ctx) {
  const d = def(ctx);
  const ref = await ctx.ref();
  const env = await factEnv(ctx.db);
  const hero = await heroFor(ctx, d, env);
  const rows = !d.per || hero ? await loadFacts(ctx.db, d, hero?.id) : [];
  const tz = ctx.user?.tz ?? "UTC";
  const editHref = !d.readOnly && (!d.per || hero) ? `/reference/facts/${ctx.params.id}/edit${hero ? `?hero=${hero.slug}` : ""}` : null;
  const body = html`${d.per ? picker(ctx, ref, d, env, hero, `/reference/facts/${ctx.params.id}`) : ""}
${d.per && !hero ? html`<p class="sub">Pick a hero.</p>` : html`<section class="panel"><div class="panel-h"><h2>${d.title}${hero ? html` · ${hero.name}` : ""}</h2><span class="aside">${rows.length}</span></div>
<div class="tscroll"><table><thead><tr>${d.cols.map((c) => html`<th>${c.label}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${d.cols.map((c) => html`<td>${cell(c, r, env, tz)}${handTag(r, c)}</td>`)}</tr>`)}</tbody></table></div></section>`}`;
  return refPage(ctx, { title: d.title, intro: d.intro, body, edit: editHref, saved: ctx.url.searchParams.get("saved") ? "Saved." : "" });
}

// A field of the form. new rows pass row = {}.
function input(col, row, env, tz, name, value, adding = false) {
  const label = col.label;
  if (col.type === "ro") return cell(col, row, env, tz);
  if (col.type === "long") return html`<textarea class="inp sm" name="${name}" rows="3" maxlength="${col.max}" aria-label="${label}">${value ?? ""}</textarea>`;
  if (col.type === "datetime") return html`<input class="inp sm mono" type="datetime-local" name="${name}" value="${value ? toLocalInput(value, tz) : ""}"${col.nullable || adding ? "" : raw(" required")} aria-label="${label}">`;
  if (col.type === "int") return html`<input class="inp sm u-w80" inputmode="numeric" name="${name}" value="${val(value)}" placeholder="${col.placeholder ?? ""}" aria-label="${label}">`;
  if (col.type === "select") {
    const options = col.options(row, env);
    // Nothing saved yet: say so, rather than let the first choice be saved unseen.
    const blank = col.nullable ? (col.blank ?? "none") : val(value) || adding ? null : "pick one";
    const picked = val(value) || (blank === null ? options[0]?.[0] : "");
    return html`<select class="inp sm" name="${name}" aria-label="${label}">${blank === null ? "" : html`<option value="">${blank}</option>`}${options.map(([v, t]) => html`<option value="${v}"${String(v) === picked ? raw(" selected") : ""}>${t}</option>`)}</select>`;
  }
  const cls = col.cls ?? (col.type === "url" ? "u-w220" : "u-w170");
  return html`<input class="inp sm ${cls}" name="${name}" value="${val(value)}" maxlength="${col.type === "list" ? 500 : (col.max ?? 500)}" placeholder="${col.placeholder ?? (col.type === "url" ? "https://" : "")}" aria-label="${label}"${col.type === "url" ? raw(' inputmode="url"') : ""}${col.nullable || adding ? "" : raw(" required")}>`;
}

const FACES = {
  hero: (ref, id) => portrait(ref, id, "sm"),
  map: (ref, id) => html`<span class="thumb">${mapImage(ref, id)}</span>`,
};

// A list kept in another table (a map's parts): a name and a remove tick each,
// and a box for new ones.
function childInputs(col, row, posted) {
  const { child, k } = col;
  return html`${row[k].filter(child.shown).map((c) => html`<span class="row u-gap6-mb4"><input class="inp sm" name="${k}_label_${c.id}" value="${posted(`${k}_label_${c.id}`, c.label)}" maxlength="${child.max}" aria-label="${col.label}"><label class="small muted"><input type="checkbox" name="${k}_remove_${c.id}" value="1"${posted(`${k}_remove_${c.id}`, "") ? raw(" checked") : ""}> remove</label></span>`)}
      <input class="inp sm u-w220" name="${k}_new_${row._id}" value="${posted(`${k}_new_${row._id}`, "")}" placeholder="add ${child.what}s, comma separated" aria-label="Add ${child.what}s">`;
}

function editCell(col, row, { ref, env, tz, posted }) {
  if (col.type === "face") return html`<td>${FACES[col.face](ref, row._id)}</td>`;
  if (col.type === "ro") return html`<td class="${col.cls ?? ""}">${cell(col, row, env, tz)}</td>`;
  if (col.type === "children") return html`<td>${childInputs(col, row, posted)}</td>`;
  const name = `${col.k}_${row._id}`;
  const handBack = col.sync && row._locked.includes(col.k)
    ? html`<div class="tiny"><span class="tag late">by hand</span> <label class="muted"><input type="checkbox" name="rs_${name}" value="1"> use synced</label></div>` : "";
  return html`<td>${input(col, row, env, tz, name, posted(name, row[col.k]))}${handBack}</td>`;
}

const head = (cols) => html`<thead><tr>${cols.map((c) => html`<th>${c.label}</th>`)}</tr></thead>`;

// One table's panels: its rows (a panel per group, where it has groups), then blank rows for new ones.
function editPanels(def, rows, at, title = def.title) {
  const groups = def.groups ? def.groups(rows, at.env) : [{ title, rows }];
  const newTitle = def.what ? `New ${def.title.toLowerCase()}` : "Add";
  return html`${groups.map((g) => html`<section class="panel"><div class="panel-h"><h2${g.role ? html` class="role ${g.role}"` : ""}>${g.role ? raw(ROLE_ICONS[g.role] ?? "") : ""}${g.title}</h2><span class="aside">${g.rows.length}</span></div>
<table class="bld">${head(def.cols)}<tbody>${g.rows.map((r) => html`<tr>${def.cols.map((c) => editCell(c, r, at))}</tr>`)}</tbody></table></section>`)}
${def.add ? html`<section class="panel"><div class="panel-h"><h2>${newTitle}</h2><span class="aside">leave blank to skip</span></div>
<table class="bld">${head(def.add.cols)}<tbody>${Array.from({ length: addRows(def) }, (_, i) => html`<tr>${def.add.cols.map((c) => { const name = `new_${def.prefix ?? ""}${c.k}_${i}`; return html`<td>${input(c, {}, at.env, at.tz, name, at.posted(name, ""), true)}</td>`; })}</tr>`)}</tbody></table></section>` : ""}`;
}

// A page that edits one or more tables as a single form. After an error, form
// is what was posted.
async function editPage(ctx, { title, intro, defs, back, hero = null, before = "" }, { errors = [], status = 200, form = null } = {}) {
  const at = { ref: await ctx.ref(), env: await factEnv(ctx.db), tz: ctx.user.tz, posted: (name, saved) => (form?.has(name) ? form.get(name) : form && saved === "" ? "" : saved) };
  const panels = [];
  for (const def of defs) panels.push(editPanels(def, await loadFacts(ctx.db, def, hero?.id), at, hero ? html`${def.title} · ${hero.name}` : def.title));
  const body = html`${errorBox(errors)}${before}<form method="post" action="${ctx.url.pathname}${hero ? `?hero=${hero.slug}` : ""}" class="bld-form">${panels}${formActions("Save changes", back)}</form>`;
  return refPage(ctx, { title, intro, body, status, editing: true });
}

async function savePage(ctx, page, savedHref) {
  const form = await readForm(ctx.request);
  const res = await saveFacts(ctx.db, page.defs, { userId: ctx.user.id, form, env: await factEnv(ctx.db), tz: ctx.user.tz, fromLocal: fromLocalInput, perId: page.hero?.id ?? null });
  if (res.errors) return editPage(ctx, page, { errors: res.errors, status: 400, form });
  await page.after?.();
  return redirect(savedHref);
}

// ---- /reference/facts/<table>/edit ----

async function factPage(ctx) {
  const d = def(ctx);
  if (d.readOnly) throw new HttpError(404, "This table can't be edited.");
  const path = `/reference/facts/${ctx.params.id}`;
  const env = await factEnv(ctx.db);
  const hero = await heroFor(ctx, d, env);
  return {
    title: d.title, intro: d.intro, defs: [d], hero, needsHero: d.per && !hero,
    back: `${path}${hero ? `?hero=${hero.slug}` : ""}`,
    before: d.per ? picker(ctx, await ctx.ref(), d, env, hero, `${path}/edit`) : "",
    // A season's start moves the patches that belong to it.
    after: async () => { if (ctx.params.id === "seasons") await ctx.db.batch(seasonStmts(ctx.db)); },
  };
}

export async function editShow(ctx) {
  const page = await factPage(ctx);
  if (page.needsHero) return refPage(ctx, { title: page.title, intro: page.intro, body: html`${page.before}<p class="sub">Pick a hero.</p>`, editing: true });
  return editPage(ctx, page);
}

export async function editSave(ctx) {
  const page = await factPage(ctx);
  if (page.needsHero) throw new HttpError(400, "Pick a hero first.");
  return savePage(ctx, page, `/reference/facts/${ctx.params.id}?saved=1${page.hero ? `&hero=${page.hero.slug}` : ""}`);
}

// ---- /reference/<heroes|maps|modes>/edit ----

const editorPage = (key) => ({ ...EDITORS[key], back: `/reference/${key}` });
export const editorShow = (key) => (ctx) => editPage(ctx, editorPage(key));
export const editorSave = (key) => (ctx) => savePage(ctx, editorPage(key), `/reference/${key}?saved=${key}`);
