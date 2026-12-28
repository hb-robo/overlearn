// /reference/heroes/edit, /reference/maps/edit, /reference/modes/edit: whole
// page editors for the game's reference data. Admin only. Each page is one
// form holding every row, so a pass of fixes is one save. Rows keep their
// ids; see src/data/ow/reference-editor.js for what can and can't change.
import { html, raw } from "../lib/html.js";
import { readForm, redirect } from "../lib/http.js";
import { ROLE_ICONS } from "../icons.js";
import { FORMAT_QUEUES, saveHeroes, saveMaps, saveModes } from "../data/ow/reference-editor.js";
import { checkNames, cleanAliases, cleanArtKey, NAME_MAX } from "../data/reference-rows.ts";
import { handEditedRows } from "../data/ow/fact-keep.js";
import { slugOf } from "../lib/text.js";
import { errorBox, mapImage, portrait } from "./layout.js";
import { refPage } from "./reference.js";
import { formActions } from "./form-bits.js";

const NEW_ROWS = 4;
const SLUG_OK = /^[a-z0-9-]+$/;
const csv = (s) => String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const text = (f, k) => String(f?.get(k) ?? "").trim();
// A field's value: what was just posted (after an error), else the saved one.
const val = (f, k, saved) => (f && f.get(k) !== null && f.get(k) !== undefined ? String(f.get(k)) : (saved ?? ""));

function shell(ctx, title, backHref, intro, inner, { errors = [], status = 200 } = {}) {
  const body = html`${errorBox(errors)}<form method="post" action="${ctx.url.pathname}" class="bld-form">${inner}${formActions("Save changes", backHref)}</form>`;
  return refPage(ctx, { title, intro, body, editing: true, status });
}

// On a row with a field set by hand: says so, and offers to hand it back.
const handBack = (edited, id) => (edited.has(id) ? html`<div class="tiny"><span class="tag late">by hand</span> <label class="muted"><input type="checkbox" name="u_${id}" value="1"> use OverFast's</label></div>` : "");

const roles = (ctx, ref) => ref.roles;
const roleSelect = (name, rs, value) => html`<select class="inp sm" name="${name}" aria-label="Role">${rs.map((r) => html`<option value="${r.id}"${r.id === value ? raw(" selected") : ""}>${r.name}</option>`)}</select>`;

// ---- heroes ----------------------------------------------------------

const heroHead = html`<thead><tr><th></th><th>Name</th><th>Short name</th><th>Nicknames</th><th>Art key</th><th>Role</th></tr></thead>`;

async function heroesForm(ctx, ref, f, errors = [], status = 200) {
  const edited = await handEditedRows(ctx.db, "ow_heroes");
  const rs = roles(ctx, ref);
  const body = html`${rs.map((r) => {
    const key = r.name.toLowerCase();
    const list = ref.heroes.filter((h) => ref.roleOf.get(h.id) === r.name);
    return html`<section class="panel">
  <div class="panel-h"><h2 class="role ${key}">${raw(ROLE_ICONS[key] ?? "")}${r.name}</h2><span class="aside">${list.length}</span></div>
  <table class="bld">${heroHead}<tbody>${list.map((h) => html`<tr>
    <td>${portrait(ref, h.id, "sm")}</td>
    <td><input class="inp sm u-w200" name="n_${h.id}" value="${val(f, `n_${h.id}`, h.name)}" maxlength="${NAME_MAX}" required aria-label="Name">${handBack(edited, h.id)}</td>
    <td><input class="inp sm mono u-w190" name="s_${h.id}" value="${val(f, `s_${h.id}`, h.slug)}" maxlength="${NAME_MAX}" required aria-label="Short name"></td>
    <td><input class="inp sm u-w150" name="a_${h.id}" value="${val(f, `a_${h.id}`, ref.aliasList(h).join(", "))}" maxlength="80" aria-label="Nicknames"></td>
    <td><input class="inp sm mono u-w110" name="k_${h.id}" value="${val(f, `k_${h.id}`, h.art_key)}" maxlength="${NAME_MAX}" placeholder="same" aria-label="Art key"></td>
    <td>${roleSelect(`r_${h.id}`, rs, val(f, `r_${h.id}`, r.id))}</td></tr>`)}</tbody></table>
</section>`;
  })}
<section class="panel">
  <div class="panel-h"><h2>New heroes</h2><span class="aside">leave blank to skip</span></div>
  <table class="bld">${heroHead}<tbody>${Array.from({ length: NEW_ROWS }, (_, i) => html`<tr>
    <td></td>
    <td><input class="inp sm u-w200" name="nn_${i}" value="${val(f, `nn_${i}`)}" maxlength="${NAME_MAX}" placeholder="Name" aria-label="New hero name"></td>
    <td><input class="inp sm mono u-w190" name="ns_${i}" value="${val(f, `ns_${i}`)}" maxlength="${NAME_MAX}" placeholder="from the name" aria-label="New hero short name"></td>
    <td><input class="inp sm u-w150" name="na_${i}" value="${val(f, `na_${i}`)}" maxlength="80" aria-label="New hero nicknames"></td>
    <td><input class="inp sm mono u-w110" name="nk_${i}" value="${val(f, `nk_${i}`)}" maxlength="${NAME_MAX}" placeholder="same" aria-label="New hero art key"></td>
    <td>${roleSelect(`nr_${i}`, rs, val(f, `nr_${i}`, rs[0]?.id))}</td></tr>`)}</tbody></table>
</section>`;
  return shell(ctx, "Heroes", "/reference/heroes", "Names and roles follow OverFast; one you change here stays as you set it until you tick \"use OverFast's\". Rename heroes, move one to another role, or add a new one; a new hero has the same fields as an existing one. Nicknames are what else the quick log accepts for the hero (comma separated). The short name is the hero's slug (filled in from the name when left blank on a new hero); the art key is the name the art source (OverFast) uses for them, and only needs filling in when it differs from the short name. Heroes can't be deleted, because games and cues point at them. A hero's sub-role is set on the Hero sub-roles table, and hero groups on the Heroes page.", body, { errors, status });
}

export async function heroesShow(ctx) { return heroesForm(ctx, await ctx.ref(), null); }

export async function heroesSave(ctx) {
  const ref = await ctx.ref();
  const f = await readForm(ctx.request);
  const rs = roles(ctx, ref);
  const okRole = (id) => rs.some((r) => r.id === id);
  const rows = ref.heroes.map((h) => ({ id: h.id, unlock: !!f.get(`u_${h.id}`), name: text(f, `n_${h.id}`), slug: text(f, `s_${h.id}`).toLowerCase(), role_id: text(f, `r_${h.id}`), aliases: cleanAliases(f.get(`a_${h.id}`)), art_key: cleanArtKey(f.get(`k_${h.id}`)).value }));
  const added = [];
  for (let i = 0; i < NEW_ROWS; i++) {
    const name = text(f, `nn_${i}`);
    if (name) added.push({ name, slug: text(f, `ns_${i}`).toLowerCase() || slugOf(name), role_id: text(f, `nr_${i}`), aliases: cleanAliases(f.get(`na_${i}`)), art_key: cleanArtKey(f.get(`nk_${i}`)).value });
  }
  const errors = checkNames([...rows, ...added], "hero");
  if ([...rows, ...added].some((r) => !okRole(r.role_id))) errors.push("Pick a role for every hero.");
  for (const h of ref.heroes) if (!cleanArtKey(f.get(`k_${h.id}`)).ok) errors.push(`${text(f, `n_${h.id}`)}: the art key can only use letters, numbers and hyphens.`);
  for (let i = 0; i < NEW_ROWS; i++) if (text(f, `nn_${i}`) && !cleanArtKey(f.get(`nk_${i}`)).ok) errors.push(`${text(f, `nn_${i}`)}: the art key can only use letters, numbers and hyphens.`);
  if (errors.length) return heroesForm(ctx, ref, f, errors, 400);
  await saveHeroes(ctx.db, rows, added, ctx.user.id);
  return redirect("/reference/heroes?saved=heroes");
}

// ---- maps ------------------------------------------------------------

const mapHead = html`<thead><tr><th></th><th>Name</th><th>Short name</th><th>Nicknames</th><th>Art key</th><th>Mode</th><th>Parts</th></tr></thead>`;

async function mapsForm(ctx, ref, f, errors = [], status = 200) {
  const edited = await handEditedRows(ctx.db, "ow_maps");
  const modes = ref.modes.filter((m) => ref.maps.some((x) => x.mode_id === m.id));
  const modeSelect = (name, value) => html`<select class="inp sm" name="${name}" aria-label="Mode">${ref.modes.map((m) => html`<option value="${m.id}"${m.id === value ? raw(" selected") : ""}>${m.name}</option>`)}</select>`;
  const body = html`${modes.map((mode) => html`<section class="panel">
  <div class="panel-h"><h2>${mode.name}</h2><span class="aside">${ref.maps.filter((x) => x.mode_id === mode.id).length} maps</span></div>
  <table class="bld">${mapHead}<tbody>${ref.maps.filter((x) => x.mode_id === mode.id).map((m) => html`<tr>
    <td><span class="thumb">${mapImage(ref, m.id)}</span></td>
    <td><input class="inp sm u-w170" name="n_${m.id}" value="${val(f, `n_${m.id}`, m.name)}" maxlength="${NAME_MAX}" required aria-label="Name">${handBack(edited, m.id)}</td>
    <td><input class="inp sm mono u-w190" name="s_${m.id}" value="${val(f, `s_${m.id}`, m.slug)}" maxlength="${NAME_MAX}" required aria-label="Short name"></td>
    <td><input class="inp sm u-w130" name="a_${m.id}" value="${val(f, `a_${m.id}`, ref.aliasList(m).join(", "))}" maxlength="80" aria-label="Nicknames"></td>
    <td><input class="inp sm mono u-w110" name="k_${m.id}" value="${val(f, `k_${m.id}`, m.art_key)}" maxlength="${NAME_MAX}" placeholder="same" aria-label="Art key"></td>
    <td>${modeSelect(`m_${m.id}`, val(f, `m_${m.id}`, m.mode_id))}</td>
    <td>${ref.partsFor(m.id, false).filter((p) => !p.situation).map((p) => html`<span class="row u-gap6-mb4"><input class="inp sm" name="pl_${p.id}" value="${val(f, `pl_${p.id}`, p.label)}" maxlength="${NAME_MAX}" aria-label="Part"><label class="small muted"><input type="checkbox" name="pd_${p.id}" value="1"${val(f, `pd_${p.id}`) ? raw(" checked") : ""}> remove</label></span>`)}
      <input class="inp sm u-w220" name="pn_${m.id}" value="${val(f, `pn_${m.id}`)}" placeholder="add parts, comma separated" aria-label="Add parts"></td></tr>`)}</tbody></table>
</section>`)}
<section class="panel">
  <div class="panel-h"><h2>New maps</h2><span class="aside">leave blank to skip</span></div>
  <table class="bld">${mapHead}<tbody>${Array.from({ length: 3 }, (_, i) => html`<tr>
    <td></td>
    <td><input class="inp sm u-w170" name="nn_${i}" value="${val(f, `nn_${i}`)}" maxlength="${NAME_MAX}" placeholder="Name" aria-label="New map name"></td>
    <td><input class="inp sm mono u-w190" name="ns_${i}" value="${val(f, `ns_${i}`)}" maxlength="${NAME_MAX}" placeholder="from the name" aria-label="New map short name"></td>
    <td><input class="inp sm u-w130" name="na_${i}" value="${val(f, `na_${i}`)}" maxlength="80" aria-label="New map nicknames"></td>
    <td><input class="inp sm mono u-w110" name="nk_${i}" value="${val(f, `nk_${i}`)}" maxlength="${NAME_MAX}" placeholder="same" aria-label="New map art key"></td>
    <td>${modeSelect(`nm_${i}`, val(f, `nm_${i}`, ref.modes[0]?.id))}</td>
    <td><input class="inp sm u-w220" name="np_${i}" value="${val(f, `np_${i}`)}" placeholder="parts, comma separated" aria-label="Parts"></td></tr>`)}</tbody></table>
</section>`;
  return shell(ctx, "Maps", "/reference/maps", "Names and modes follow OverFast; one you change here stays as you set it until you tick \"use OverFast's\". Rename maps, move one to another mode, edit its parts (sides or sub-maps), or add a map; a new map has the same fields as an existing one. Nicknames are what else the quick log accepts for the map (the short name is filled in from the name when left blank on a new map); the art key is the name the art source uses for its banner, needed only when it differs from the short name. Removing a part works only while no game or cue uses it; otherwise rename it. Stadium rounds (R1 to R7) are on every map and aren't edited here. Maps can't be deleted, because games point at them.", body, { errors, status });
}

export async function mapsShow(ctx) { return mapsForm(ctx, await ctx.ref(), null); }

export async function mapsSave(ctx) {
  const ref = await ctx.ref();
  const f = await readForm(ctx.request);
  const okMode = (id) => ref.modes.some((m) => m.id === id);
  const rows = ref.maps.map((m) => {
    const all = ref.parts.filter((p) => p.map_id === m.id);
    const parts = ref.partsFor(m.id, false).filter((p) => !p.situation).map((p) => ({ id: p.id, label: text(f, `pl_${p.id}`), remove: !!f.get(`pd_${p.id}`) }));
    return { id: m.id, unlock: !!f.get(`u_${m.id}`), name: text(f, `n_${m.id}`), slug: text(f, `s_${m.id}`).toLowerCase(), mode_id: text(f, `m_${m.id}`), aliases: cleanAliases(f.get(`a_${m.id}`)), art_key: cleanArtKey(f.get(`k_${m.id}`)).value, parts, newParts: csv(f.get(`pn_${m.id}`)),
      nextOrdinal: 100 + all.length, partSlugs: all.map((p) => p.slug) };
  });
  const added = [];
  for (let i = 0; i < 3; i++) {
    const name = text(f, `nn_${i}`);
    if (name) added.push({ name, slug: text(f, `ns_${i}`).toLowerCase() || slugOf(name), mode_id: text(f, `nm_${i}`), aliases: cleanAliases(f.get(`na_${i}`)), art_key: cleanArtKey(f.get(`nk_${i}`)).value, newParts: csv(f.get(`np_${i}`)) });
  }
  const errors = checkNames([...rows, ...added], "map");
  for (const m of ref.maps) if (!cleanArtKey(f.get(`k_${m.id}`)).ok) errors.push(`${text(f, `n_${m.id}`)}: the art key can only use letters, numbers and hyphens.`);
  for (let i = 0; i < 3; i++) if (text(f, `nn_${i}`) && !cleanArtKey(f.get(`nk_${i}`)).ok) errors.push(`${text(f, `nn_${i}`)}: the art key can only use letters, numbers and hyphens.`);
  if ([...rows, ...added].some((r) => !okMode(r.mode_id))) errors.push("Pick a mode for every map.");
  for (const r of rows) {
    const live = r.parts.filter((p) => !p.remove);
    if (live.some((p) => !p.label)) errors.push(`${r.name}: a part needs a name, or tick remove.`);
    const labels = [...live.map((p) => p.label), ...r.newParts].map((l) => l.toLowerCase());
    if (new Set(labels).size !== labels.length) errors.push(`${r.name}: two parts have the same name.`);
  }
  if (errors.length) return mapsForm(ctx, ref, f, errors, 400);
  try {
    await saveMaps(ctx.db, rows, added, ctx.user.id);
  } catch (e) {
    if (!/FOREIGN KEY/i.test(String(e?.message))) throw e;
    return mapsForm(ctx, ref, f, ["A part you removed is still used by a game or a cue. Rename it instead; nothing was saved."], 400);
  }
  return redirect("/reference/maps?saved=maps");
}

// ---- modes and formats -------------------------------------------------

const NEW_MODES = 2;
const NEW_FORMATS = 2;
const queueSelect = (name, value, blank) => html`<select class="inp sm" name="${name}" aria-label="Queue">${blank ? html`<option value="">${blank}</option>` : ""}${FORMAT_QUEUES.map((q) => html`<option value="${q}"${q === value ? raw(" selected") : ""}>${q}</option>`)}</select>`;
const retiredSelect = (name, value) => html`<select class="inp sm" name="${name}" aria-label="In the queue"><option value="0"${String(value) !== "1" ? raw(" selected") : ""}>In the queue</option><option value="1"${String(value) === "1" ? raw(" selected") : ""}>Retired</option></select>`;

async function modesForm(ctx, ref, f, errors = [], status = 200) {
  const edited = await handEditedRows(ctx.db, "ow_game_modes");
  const body = html`<section class="panel"><div class="panel-h"><h2>Modes</h2><span class="aside">${ref.modes.length}</span></div>
    <table class="bld"><thead><tr><th></th><th>Name</th><th>Short name</th><th>Art key</th><th>Queue</th></tr></thead><tbody>${ref.modes.map((m) => html`<tr><td><span class="thumb">${mapImage(ref, m.id)}</span></td>
      <td><input class="inp sm u-w200" name="n_${m.id}" value="${val(f, `n_${m.id}`, m.name)}" maxlength="${NAME_MAX}" required aria-label="Mode name">${handBack(edited, m.id)}</td>
      <td class="tiny mono muted">${m.slug}</td>
      <td><input class="inp sm mono u-w110" name="k_${m.id}" value="${val(f, `k_${m.id}`, m.art_key)}" maxlength="${NAME_MAX}" placeholder="same" aria-label="Art key"></td>
      <td>${retiredSelect(`r_${m.id}`, val(f, `r_${m.id}`, m.retired))}</td></tr>`)}
      ${Array.from({ length: NEW_MODES }, (_, i) => html`<tr><td></td>
        <td><input class="inp sm u-w200" name="nm_${i}" value="${val(f, `nm_${i}`)}" maxlength="${NAME_MAX}" placeholder="New mode" aria-label="New mode name"></td>
        <td><input class="inp sm mono u-w110" name="ns_${i}" value="${val(f, `ns_${i}`)}" maxlength="${NAME_MAX}" placeholder="from the name" aria-label="New mode short name"></td>
        <td><input class="inp sm mono u-w110" name="nk_${i}" value="${val(f, `nk_${i}`)}" maxlength="${NAME_MAX}" placeholder="same" aria-label="New mode art key"></td>
        <td>${retiredSelect(`nr_${i}`, val(f, `nr_${i}`, "0"))}</td></tr>`)}</tbody></table></section>
  <section class="panel"><div class="panel-h"><h2>Queue formats</h2><span class="aside">${ref.formats.length}</span></div>
    <table class="bld"><thead><tr><th>Name</th><th>Short name</th><th>Team size</th><th>Queue</th></tr></thead><tbody>${ref.formats.map((m) => html`<tr>
      <td><input class="inp sm u-w200" name="f_${m.id}" value="${val(f, `f_${m.id}`, m.name)}" maxlength="${NAME_MAX}" required aria-label="Format name"></td>
      <td class="tiny mono muted">${m.slug}</td>
      <td><input class="inp sm u-w80" inputmode="numeric" name="fs_${m.id}" value="${val(f, `fs_${m.id}`, m.team_size)}" required aria-label="Team size"></td>
      <td>${queueSelect(`fq_${m.id}`, val(f, `fq_${m.id}`, m.queue), "none")}</td></tr>`)}
      ${Array.from({ length: NEW_FORMATS }, (_, i) => html`<tr>
        <td><input class="inp sm u-w200" name="nf_${i}" value="${val(f, `nf_${i}`)}" maxlength="${NAME_MAX}" placeholder="New format" aria-label="New format name"></td>
        <td><input class="inp sm mono u-w110" name="nfs_${i}" value="${val(f, `nfs_${i}`)}" maxlength="${NAME_MAX}" placeholder="from the name" aria-label="New format short name"></td>
        <td><input class="inp sm u-w80" inputmode="numeric" name="nft_${i}" value="${val(f, `nft_${i}`)}" placeholder="from the name" aria-label="New format team size"></td>
        <td>${queueSelect(`nfq_${i}`, val(f, `nfq_${i}`), "from the name")}</td></tr>`)}</tbody></table></section>`;
  return shell(ctx, "Modes and formats", "/reference/modes", "A mode's name and whether it is in the queue follow OverFast; one you change here stays as you set it until you tick \"use OverFast's\". Rename modes and queue formats, set whether a mode is in the queue now, or add one; a new row has the same fields as an existing one. A retired mode keeps its maps for the day it returns, but they are left out of the log and cue map pickers. A mode's icon comes from the game's art source by its short name, or by the art key if you set one. Team size and queue drive the summary filters; a new format's team size and queue come from its name (5v5_role) when left blank. Modes and formats can't be deleted, because games point at them.", body, { errors, status });
}

export async function modesShow(ctx) { return modesForm(ctx, await ctx.ref(), null); }

export async function modesSave(ctx) {
  const ref = await ctx.ref();
  const f = await readForm(ctx.request);
  const modes = ref.modes.map((m) => ({ id: m.id, unlock: !!f.get(`u_${m.id}`), name: text(f, `n_${m.id}`), art_key: cleanArtKey(f.get(`k_${m.id}`)).value, retired: text(f, `r_${m.id}`) === "1" }));
  const size = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 12 ? n : NaN; };
  const formats = ref.formats.map((m) => ({ id: m.id, name: text(f, `f_${m.id}`), team_size: size(text(f, `fs_${m.id}`)), queue: FORMAT_QUEUES.includes(text(f, `fq_${m.id}`)) ? text(f, `fq_${m.id}`) : null }));
  const newModes = Array.from({ length: NEW_MODES }, (_, i) => ({ name: text(f, `nm_${i}`), key: i })).filter((m) => m.name).map((m) => ({ name: m.name, slug: text(f, `ns_${m.key}`).toLowerCase() || slugOf(m.name), art_key: cleanArtKey(f.get(`nk_${m.key}`)).value, retired: text(f, `nr_${m.key}`) === "1" }));
  const newFormats = Array.from({ length: NEW_FORMATS }, (_, i) => ({ name: text(f, `nf_${i}`), key: i })).filter((m) => m.name).map((m) => {
    const slug = text(f, `nfs_${m.key}`).toLowerCase() || slugOf(m.name);
    const rawSize = text(f, `nft_${m.key}`);
    const q = text(f, `nfq_${m.key}`);
    return { name: m.name, slug, team_size: rawSize ? size(rawSize) : null, queue: FORMAT_QUEUES.includes(q) ? q : null };
  });
  const errors = [
    ...checkNames([...modes, ...newModes], "mode"),
    ...checkNames([...formats, ...newFormats], "format"),
  ];
  for (const m of ref.modes) if (!cleanArtKey(f.get(`k_${m.id}`)).ok) errors.push(`${text(f, `n_${m.id}`)}: the art key can only use letters, numbers and hyphens.`);
  for (const m of newModes) if (!SLUG_OK.test(m.slug)) errors.push(`${m.name}: the short name can only use letters, numbers and hyphens.`);
  const have = (list, slug) => list.some((x) => x.slug === slug);
  for (const m of newModes) if (!m.slug || have(ref.modes, m.slug)) errors.push(`${m.name}: pick a name that isn't an existing mode's.`);
  for (const m of newFormats) if (!m.slug || have(ref.formats, m.slug)) errors.push(`${m.name}: pick a name that isn't an existing format's.`);
  for (const m of [...formats, ...newFormats]) if (Number.isNaN(m.team_size)) errors.push(`${m.name}: team size is a whole number from 1 to 12.`);
  for (const m of formats) if (m.team_size == null) errors.push(`${m.name}: team size is a whole number from 1 to 12.`);
  if (errors.length) return modesForm(ctx, ref, f, errors, 400);
  await saveModes(ctx.db, modes, formats, newModes, newFormats, ctx.user.id);
  return redirect("/reference/modes?saved=modes");
}
