// /reference/facts: every Overwatch fact table the site keeps, readable by
// anyone and editable by an admin (whole-page forms like the heroes editor).
// Facts the game's art source refreshes (kit descriptions and icons, rank
// images, season starts) remember a hand edit, so a refresh leaves it alone.
import { html, raw } from "../lib/html.js";
import { readForm, redirect, HttpError } from "../lib/http.js";
import { fmtDateTime, fromLocalInput, toLocalInput } from "../lib/time.js";
import { ADD_ROWS, FACTS, factEnv, loadFacts, saveFacts } from "../data/fact-edits.js";
import { seasons as syncSeasons } from "../data/patches.js";
import { errorBox, page, portrait } from "./layout.js";
import { formActions } from "./form-bits.js";
import { refTabs } from "./reference.js";

// Screens that already existed, listed beside the new ones so the index is the whole picture.
const OLD = [
  ["Heroes, roles and art keys", "/reference/heroes", "/reference/heroes/edit"],
  ["Hero groups", "/reference/heroes#groups", "/reference/heroes/groups/new"],
  ["Maps and their parts (sections, sub-maps, Flashpoint points)", "/reference/maps", "/reference/maps/edit"],
  ["Modes and queue formats (names)", "/reference/modes", "/reference/modes/edit"],
  ["Patches", "/reference/patches", "/reference/patches"],
];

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
  const rows = await Promise.all(Object.entries(FACTS).map(async ([key, d]) => {
    const n = await ctx.db.prepare(`SELECT COUNT(*) AS n FROM ${d.table} WHERE ${d.scope.replace("?1", "?")}`).bind(ctx.game.id).first("n");
    return { key, d, n };
  }));
  const hand = await ctx.db.prepare("SELECT table_name, COUNT(*) AS n FROM ow_fact_edits GROUP BY table_name").all();
  const handBy = new Map(hand.results.map((r) => [r.table_name, r.n]));
  const kit = await ctx.db.prepare("SELECT COUNT(*) AS n, MAX(synced_at) AS last, SUM(error IS NOT NULL) AS bad FROM ow_kit_sync").first();
  const admin = !!ctx.user?.is_admin;
  const body = html`${refTabs(ctx.url.pathname)}<p class="sub u-m0">Every fact the site keeps about ${ctx.game?.name ?? "the game"}. ${admin ? "Open any table to edit it." : "Admins can edit them."} Facts that refresh automatically remember what an admin sets by hand.</p>
<section class="panel"><div class="panel-h"><h2>Fact tables</h2></div>
<table><thead><tr><th>Table</th><th class="r">Rows</th><th class="r">Edited by hand</th><th></th></tr></thead><tbody>${rows.map(({ key, d, n }) => html`<tr>
  <td><a href="/reference/facts/${key}">${d.title}</a></td><td class="r">${n}</td><td class="r">${handBy.get(d.table) ?? ""}</td>
  <td class="r">${admin ? html`<a class="btn sm" href="/reference/facts/${key}/edit${d.byHero ? "" : ""}">Edit</a>` : ""}</td></tr>`)}
${OLD.map(([title, view, edit]) => html`<tr><td><a href="${view}">${title}</a></td><td></td><td></td><td class="r">${admin ? html`<a class="btn sm" href="${edit}">Edit</a>` : ""}</td></tr>`)}</tbody></table></section>
<section class="panel"><div class="panel-h"><h2>Kit refresh</h2></div>
<p class="small muted u-m0">${kit?.n ?? 0} heroes read${kit?.last ? html`, last at ${fmtDateTime(kit.last, ctx.user?.tz ?? "UTC")}` : ""}${kit?.bad ? html`, ${kit.bad} with an error (retried after six hours)` : ""}. The refresh only adds and updates; nothing is ever deleted, and fields you set by hand are skipped.</p></section>`;
  return page(ctx, { title: "Game data · Reference", heading: "Game data", eyebrow: `${ctx.game?.name ?? ""} · reference`, body });
}

export async function view(ctx) {
  const d = def(ctx);
  const ref = await ctx.ref();
  const env = await factEnv(ctx.db, ctx.game.id);
  const hero = await heroFor(ctx, d, env);
  const rows = !d.byHero || hero ? await loadFacts(ctx.db, d, ctx.game.id, hero?.id) : [];
  const tz = ctx.user?.tz ?? "UTC";
  const saved = ctx.url.searchParams.get("saved") && ctx.user?.is_admin ? html`<div class="notice ok" role="status">Saved.</div>` : "";
  const editHref = `/reference/facts/${ctx.params.id}/edit${hero ? `?hero=${hero.slug}` : ""}`;
  const body = html`${refTabs("/reference/facts")}${saved}<p class="sub u-m0">${d.intro}</p>
${ctx.user?.is_admin && (!d.byHero || hero) ? html`<div class="row u-jc-end"><a class="btn sm" href="${editHref}">Edit ${d.title.toLowerCase()}</a></div>` : ""}
${d.byHero ? picker(ctx, ref, d, env, hero, `/reference/facts/${ctx.params.id}`) : ""}
${d.byHero && !hero ? html`<p class="sub">Pick a hero.</p>` : html`<section class="panel"><div class="panel-h"><h2>${d.title}${hero ? html` · ${hero.name}` : ""}</h2><span class="aside">${rows.length}</span></div>
<table><thead><tr>${d.cols.map((c) => html`<th>${c.label}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${d.cols.map((c) => html`<td>${cell(c, r, env, tz)}${handTag(r, c)}</td>`)}</tr>`)}</tbody></table></section>`}
<p class="small"><a href="/reference/facts">All game data</a></p>`;
  return page(ctx, { title: `${d.title} · Reference`, heading: d.title, eyebrow: `${ctx.game?.name ?? ""} · reference`, body });
}

function input(col, row, env, tz, name, value) {
  const label = col.label;
  if (col.type === "ro") return cell(col, row, env, tz);
  if (col.type === "long") return html`<textarea class="inp sm" name="${name}" rows="3" maxlength="${col.max}" aria-label="${label}">${value ?? ""}</textarea>`;
  if (col.type === "datetime") return html`<input class="inp sm mono" type="datetime-local" name="${name}" value="${value ? toLocalInput(value, tz) : ""}"${col.nullable ? "" : raw(" required")} aria-label="${label}">`;
  if (col.type === "int") return html`<input class="inp sm u-w80" inputmode="numeric" name="${name}" value="${val(value)}" aria-label="${label}">`;
  if (col.type === "select") return html`<select class="inp sm" name="${name}" aria-label="${label}">${col.nullable ? html`<option value="">none</option>` : ""}${col.options(row, env).map(([v, t]) => html`<option value="${v}"${v === value ? raw(" selected") : ""}>${t}</option>`)}</select>`;
  return html`<input class="inp sm${col.type === "url" ? " u-w220" : " u-w170"}" name="${name}" value="${val(value)}" maxlength="${col.max ?? 500}" aria-label="${label}"${col.type === "url" ? raw(' inputmode="url" placeholder="https://"') : ""}>`;
}

async function editPage(ctx, d, { errors = [], status = 200, form = null } = {}) {
  const ref = await ctx.ref();
  const env = await factEnv(ctx.db, ctx.game.id);
  const hero = await heroFor(ctx, d, env);
  const tz = ctx.user.tz;
  const rows = !d.byHero || hero ? await loadFacts(ctx.db, d, ctx.game.id, hero?.id) : [];
  const path = `/reference/facts/${ctx.params.id}`;
  const post = (k, id, saved) => (form?.has(`${k}_${id}`) ? form.get(`${k}_${id}`) : saved);
  const body = html`${errorBox(errors)}<p class="sub u-m0">${d.intro}</p>
${d.byHero ? picker(ctx, ref, d, env, hero, `${path}/edit`) : ""}
${d.byHero && !hero ? html`<p class="sub">Pick a hero.</p>` : html`<form method="post" action="${ctx.url.pathname}${hero ? `?hero=${hero.slug}` : ""}" class="bld-form">
<section class="panel"><div class="panel-h"><h2>${d.title}${hero ? html` · ${hero.name}` : ""}</h2><span class="aside">${rows.length}</span></div>
<table class="bld"><thead><tr>${d.cols.map((c) => html`<th>${c.label}</th>`)}</tr></thead><tbody>${rows.map((r) => html`<tr>${d.cols.map((c) => html`<td>${input(c, r, env, tz, `${c.k}_${r._id}`, post(c.k, r._id, r[c.k]))}${c.sync && r._locked.includes(c.k) ? html`<div class="tiny"><span class="tag late">by hand</span> <label class="muted"><input type="checkbox" name="rs_${c.k}_${r._id}" value="1"> use synced</label></div>` : ""}</td>`)}</tr>`)}</tbody></table></section>
${d.add ? html`<section class="panel"><div class="panel-h"><h2>Add</h2><span class="aside">leave blank to skip</span></div>
<table class="bld"><thead><tr>${d.add.cols.map((c) => html`<th>${c.label}</th>`)}</tr></thead><tbody>${Array.from({ length: ADD_ROWS }, (_, i) => html`<tr>${d.add.cols.map((c) => html`<td>${input(c, {}, env, tz, `new_${c.k}_${i}`, form?.get(`new_${c.k}_${i}`) ?? "")}</td>`)}</tr>`)}</tbody></table></section>` : ""}
${formActions("Save changes", `${path}${hero ? `?hero=${hero.slug}` : ""}`)}</form>`}`;
  return page(ctx, { title: `Edit ${d.title.toLowerCase()} · Reference`, heading: `Edit ${d.title.toLowerCase()}`, eyebrow: `${ctx.game?.name ?? ""} · reference`, body, status });
}

export async function editShow(ctx) { return editPage(ctx, def(ctx)); }

export async function editSave(ctx) {
  const d = def(ctx);
  const env = await factEnv(ctx.db, ctx.game.id);
  const hero = await heroFor(ctx, d, env);
  if (d.byHero && !hero) throw new HttpError(400, "Pick a hero first.");
  const form = await readForm(ctx.request);
  const res = await saveFacts(ctx.db, d, { gameId: ctx.game.id, userId: ctx.user.id, form, env, tz: ctx.user.tz, fromLocal: fromLocalInput, heroId: hero?.id ?? null });
  if (res.errors) return editPage(ctx, d, { errors: res.errors, status: 400, form });
  // A season's start moves the patches that belong to it.
  if (ctx.params.id === "seasons") await ctx.db.batch(syncSeasons(ctx.db, ctx.game.id));
  return redirect(`/reference/facts/${ctx.params.id}?saved=1${hero ? `&hero=${hero.slug}` : ""}`);
}
