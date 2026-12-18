// /reference/heroes/edit, /reference/maps/edit, /reference/modes/edit: whole
// page editors for the game's reference data. Admin only. Each page is one
// form holding every row, so a pass of fixes is one save. Rows keep their
// ids; see src/data/reference-edit.js for what can and can't change.
import { html, raw } from "../lib/html.js";
import { readForm, redirect } from "../lib/http.js";
import { ROLE_ICONS } from "../icons.js";
import { checkNames, cleanAliases, cleanArtKey, NAME_MAX, saveHeroes, saveMaps, saveModes, slugify } from "../data/reference-edit.js";
import { errorBox, mapImage, page, portrait } from "./layout.js";
import { formActions } from "./form-bits.js";

const NEW_ROWS = 4;
const csv = (s) => String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const text = (f, k) => String(f?.get(k) ?? "").trim();
// A field's value: what was just posted (after an error), else the saved one.
const val = (f, k, saved) => (f && f.get(k) !== null && f.get(k) !== undefined ? String(f.get(k)) : (saved ?? ""));

function shell(ctx, title, backHref, intro, inner, { errors = [], status = 200 } = {}) {
  const body = html`${errorBox(errors)}<p class="sub" style="margin:0">${intro}</p>
<form method="post" action="${ctx.url.pathname}" class="bld-form">${inner}${formActions("Save changes", backHref)}</form>`;
  return page(ctx, { title: `Edit ${title.toLowerCase()} · Reference`, heading: `Edit ${title.toLowerCase()}`, eyebrow: `${ctx.game?.name ?? ""} · reference`, body, status });
}

const roles = (ctx, ref) => {
  const order = ctx.gameModule?.roles ?? [];
  return ref.groups.filter((g) => g.kind === "role").sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
};
const roleSelect = (name, rs, value) => html`<select class="inp sm" name="${name}" aria-label="Role">${rs.map((r) => html`<option value="${r.id}"${r.id === value ? raw(" selected") : ""}>${r.name}</option>`)}</select>`;

// ---- heroes ----------------------------------------------------------

function heroesForm(ctx, ref, f, errors = [], status = 200) {
  const rs = roles(ctx, ref);
  const body = html`${rs.map((r) => {
    const key = r.name.toLowerCase();
    const list = ref.heroes.filter((h) => ref.roleOf.get(h.id) === r.name);
    return html`<section class="panel">
  <div class="panel-h"><h2 class="role ${key}">${raw(ROLE_ICONS[key] ?? "")}${r.name}</h2><span class="aside">${list.length}</span></div>
  <table class="bld"><thead><tr><th></th><th>Name</th><th>Short name</th><th>Shorthand</th><th>Art key</th><th>Role</th></tr></thead><tbody>${list.map((h) => html`<tr>
    <td>${portrait(ref, h.id, "sm")}</td>
    <td><input class="inp sm" style="width:200px" name="n_${h.id}" value="${val(f, `n_${h.id}`, h.name)}" maxlength="${NAME_MAX}" required aria-label="Name"></td>
    <td><input class="inp sm mono" style="width:190px" name="s_${h.id}" value="${val(f, `s_${h.id}`, h.slug)}" maxlength="${NAME_MAX}" required aria-label="Short name"></td>
    <td><input class="inp sm" style="width:150px" name="a_${h.id}" value="${val(f, `a_${h.id}`, ref.aliasList(h).join(", "))}" maxlength="80" aria-label="Shorthand"></td>
    <td><input class="inp sm mono" style="width:110px" name="k_${h.id}" value="${val(f, `k_${h.id}`, h.art_key)}" maxlength="${NAME_MAX}" placeholder="same" aria-label="Art key"></td>
    <td>${roleSelect(`r_${h.id}`, rs, val(f, `r_${h.id}`, r.id))}</td></tr>`)}</tbody></table>
</section>`;
  })}
<section class="panel">
  <div class="panel-h"><h2>New heroes</h2><span class="aside">leave blank to skip</span></div>
  <table class="bld"><tbody>${Array.from({ length: NEW_ROWS }, (_, i) => html`<tr>
    <td><input class="inp sm" style="width:200px" name="nn_${i}" value="${val(f, `nn_${i}`)}" maxlength="${NAME_MAX}" placeholder="Name" aria-label="New hero name"></td>
    <td>${roleSelect(`nr_${i}`, rs, val(f, `nr_${i}`, rs[0]?.id))}</td></tr>`)}</tbody></table>
</section>`;
  return shell(ctx, "Heroes", "/reference/heroes", "Rename heroes, move one to another role, or add a new one. Shorthand is what else the quick log accepts for the hero (comma separated). The short name is the hero's slug; the art key is the name the art source (OverFast) uses for them, and only needs filling in when it differs from the short name. Heroes can't be deleted, because games and cues point at them. Hero groups are edited on the Heroes page.", body, { errors, status });
}

export async function heroesShow(ctx) { return heroesForm(ctx, await ctx.ref(), null); }

export async function heroesSave(ctx) {
  const ref = await ctx.ref();
  const f = await readForm(ctx.request);
  const rs = roles(ctx, ref);
  const okRole = (id) => rs.some((r) => r.id === id);
  const rows = ref.heroes.map((h) => ({ id: h.id, name: text(f, `n_${h.id}`), slug: text(f, `s_${h.id}`).toLowerCase(), role_id: text(f, `r_${h.id}`), aliases: cleanAliases(f.get(`a_${h.id}`)), art_key: cleanArtKey(f.get(`k_${h.id}`)).value }));
  const added = [];
  for (let i = 0; i < NEW_ROWS; i++) {
    const name = text(f, `nn_${i}`);
    if (name) added.push({ name, slug: slugify(name), role_id: text(f, `nr_${i}`) });
  }
  const errors = checkNames([...rows, ...added], "hero");
  if ([...rows, ...added].some((r) => !okRole(r.role_id))) errors.push("Pick a role for every hero.");
  for (const h of ref.heroes) if (!cleanArtKey(f.get(`k_${h.id}`)).ok) errors.push(`${text(f, `n_${h.id}`)}: the art key can only use letters, numbers and hyphens.`);
  if (errors.length) return heroesForm(ctx, ref, f, errors, 400);
  await saveHeroes(ctx.db, ctx.game.id, rows, added);
  return redirect("/reference/heroes?saved=heroes");
}

// ---- maps ------------------------------------------------------------

function mapsForm(ctx, ref, f, errors = [], status = 200) {
  const modes = ref.modes.filter((m) => ref.maps.some((x) => x.mode_id === m.id));
  const modeSelect = (name, value) => html`<select class="inp sm" name="${name}" aria-label="Mode">${ref.modes.map((m) => html`<option value="${m.id}"${m.id === value ? raw(" selected") : ""}>${m.name}</option>`)}</select>`;
  const body = html`${modes.map((mode) => html`<section class="panel">
  <div class="panel-h"><h2>${mode.name}</h2><span class="aside">${ref.maps.filter((x) => x.mode_id === mode.id).length} maps</span></div>
  <table class="bld"><thead><tr><th></th><th>Name</th><th>Short name</th><th>Shorthand</th><th>Art key</th><th>Mode</th><th>Parts</th></tr></thead><tbody>${ref.maps.filter((x) => x.mode_id === mode.id).map((m) => html`<tr>
    <td><span class="thumb">${mapImage(ref, m.id)}</span></td>
    <td><input class="inp sm" style="width:170px" name="n_${m.id}" value="${val(f, `n_${m.id}`, m.name)}" maxlength="${NAME_MAX}" required aria-label="Name"></td>
    <td><input class="inp sm mono" style="width:190px" name="s_${m.id}" value="${val(f, `s_${m.id}`, m.slug)}" maxlength="${NAME_MAX}" required aria-label="Short name"></td>
    <td><input class="inp sm" style="width:130px" name="a_${m.id}" value="${val(f, `a_${m.id}`, ref.aliasList(m).join(", "))}" maxlength="80" aria-label="Shorthand"></td>
    <td><input class="inp sm mono" style="width:110px" name="k_${m.id}" value="${val(f, `k_${m.id}`, m.art_key)}" maxlength="${NAME_MAX}" placeholder="same" aria-label="Art key"></td>
    <td>${modeSelect(`m_${m.id}`, val(f, `m_${m.id}`, m.mode_id))}</td>
    <td>${ref.partsFor(m.id, false).map((p) => html`<span class="row" style="gap:6px;margin-bottom:4px"><input class="inp sm" name="pl_${p.id}" value="${val(f, `pl_${p.id}`, p.label)}" maxlength="${NAME_MAX}" aria-label="Part"><label class="small muted"><input type="checkbox" name="pd_${p.id}" value="1"${val(f, `pd_${p.id}`) ? raw(" checked") : ""}> remove</label></span>`)}
      <input class="inp sm" style="width:220px" name="pn_${m.id}" value="${val(f, `pn_${m.id}`)}" placeholder="add parts, comma separated" aria-label="Add parts"></td></tr>`)}</tbody></table>
</section>`)}
<section class="panel">
  <div class="panel-h"><h2>New maps</h2><span class="aside">leave blank to skip</span></div>
  <table class="bld"><tbody>${Array.from({ length: 3 }, (_, i) => html`<tr>
    <td><input class="inp sm" style="width:170px" name="nn_${i}" value="${val(f, `nn_${i}`)}" maxlength="${NAME_MAX}" placeholder="Name" aria-label="New map name"></td>
    <td>${modeSelect(`nm_${i}`, val(f, `nm_${i}`, ref.modes[0]?.id))}</td>
    <td><input class="inp sm" style="width:220px" name="np_${i}" value="${val(f, `np_${i}`)}" placeholder="parts, comma separated" aria-label="Parts"></td></tr>`)}</tbody></table>
</section>`;
  return shell(ctx, "Maps", "/reference/maps", "Rename maps, move one to another mode, edit its parts (sides or sub-maps), or add a map. Shorthand is what else the quick log accepts for the map; the art key is the name the art source uses for its banner, needed only when it differs from the short name. Removing a part works only while no game or cue uses it; otherwise rename it. Stadium rounds (R1 to R7) are on every map and aren't edited here. Maps can't be deleted, because games point at them.", body, { errors, status });
}

export async function mapsShow(ctx) { return mapsForm(ctx, await ctx.ref(), null); }

export async function mapsSave(ctx) {
  const ref = await ctx.ref();
  const f = await readForm(ctx.request);
  const okMode = (id) => ref.modes.some((m) => m.id === id);
  const rows = ref.maps.map((m) => {
    const all = ref.parts.filter((p) => p.map_id === m.id);
    const parts = ref.partsFor(m.id, false).map((p) => ({ id: p.id, label: text(f, `pl_${p.id}`), remove: !!f.get(`pd_${p.id}`) }));
    return { id: m.id, name: text(f, `n_${m.id}`), slug: text(f, `s_${m.id}`).toLowerCase(), mode_id: text(f, `m_${m.id}`), aliases: cleanAliases(f.get(`a_${m.id}`)), art_key: cleanArtKey(f.get(`k_${m.id}`)).value, parts, newParts: csv(f.get(`pn_${m.id}`)),
      nextOrdinal: 100 + all.length, partSlugs: all.map((p) => p.slug) };
  });
  const added = [];
  for (let i = 0; i < 3; i++) {
    const name = text(f, `nn_${i}`);
    if (name) added.push({ name, slug: slugify(name), mode_id: text(f, `nm_${i}`), newParts: csv(f.get(`np_${i}`)) });
  }
  const errors = checkNames([...rows, ...added], "map");
  for (const m of ref.maps) if (!cleanArtKey(f.get(`k_${m.id}`)).ok) errors.push(`${text(f, `n_${m.id}`)}: the art key can only use letters, numbers and hyphens.`);
  if ([...rows, ...added].some((r) => !okMode(r.mode_id))) errors.push("Pick a mode for every map.");
  for (const r of rows) {
    const live = r.parts.filter((p) => !p.remove);
    if (live.some((p) => !p.label)) errors.push(`${r.name}: a part needs a name, or tick remove.`);
    const labels = [...live.map((p) => p.label), ...r.newParts].map((l) => l.toLowerCase());
    if (new Set(labels).size !== labels.length) errors.push(`${r.name}: two parts have the same name.`);
  }
  if (errors.length) return mapsForm(ctx, ref, f, errors, 400);
  try {
    await saveMaps(ctx.db, ctx.game.id, rows, added);
  } catch (e) {
    if (!/FOREIGN KEY/i.test(String(e?.message))) throw e;
    return mapsForm(ctx, ref, f, ["A part you removed is still used by a game or a cue. Rename it instead; nothing was saved."], 400);
  }
  return redirect("/reference/maps?saved=maps");
}

// ---- modes and formats -------------------------------------------------

function modesForm(ctx, ref, f, errors = [], status = 200) {
  const body = html`<div class="grid2">
  <section class="panel"><div class="panel-h"><h2>Modes</h2></div>
    <table class="bld"><tbody>${ref.modes.map((m) => html`<tr><td><span class="thumb">${mapImage(ref, m.id)}</span></td>
      <td><input class="inp sm" style="width:200px" name="n_${m.id}" value="${val(f, `n_${m.id}`, m.name)}" maxlength="${NAME_MAX}" required aria-label="Mode name"></td>
      <td class="tiny mono muted">${m.slug}</td>
      <td><input class="inp sm mono" style="width:110px" name="k_${m.id}" value="${val(f, `k_${m.id}`, m.art_key)}" maxlength="${NAME_MAX}" placeholder="art key" aria-label="Art key"></td></tr>`)}
      ${Array.from({ length: 2 }, (_, i) => html`<tr><td></td><td><input class="inp sm" style="width:200px" name="nm_${i}" value="${val(f, `nm_${i}`)}" maxlength="${NAME_MAX}" placeholder="New mode" aria-label="New mode name"></td><td></td></tr>`)}</tbody></table></section>
  <section class="panel"><div class="panel-h"><h2>Queue formats</h2></div>
    <table class="bld"><tbody>${ref.formats.map((m) => html`<tr>
      <td><input class="inp sm" style="width:200px" name="f_${m.id}" value="${val(f, `f_${m.id}`, m.name)}" maxlength="${NAME_MAX}" required aria-label="Format name"></td>
      <td class="tiny mono muted">${m.slug}</td></tr>`)}
      ${Array.from({ length: 2 }, (_, i) => html`<tr><td><input class="inp sm" style="width:200px" name="nf_${i}" value="${val(f, `nf_${i}`)}" maxlength="${NAME_MAX}" placeholder="New format" aria-label="New format name"></td><td></td></tr>`)}</tbody></table></section>
</div>`;
  return shell(ctx, "Modes and formats", "/reference/modes", "Rename modes and queue formats or add one. A mode's icon comes from the game's art source by its short name, or by the art key if you set one. Modes and formats can't be deleted, because games point at them.", body, { errors, status });
}

export async function modesShow(ctx) { return modesForm(ctx, await ctx.ref(), null); }

export async function modesSave(ctx) {
  const ref = await ctx.ref();
  const f = await readForm(ctx.request);
  const modes = ref.modes.map((m) => ({ id: m.id, name: text(f, `n_${m.id}`), art_key: cleanArtKey(f.get(`k_${m.id}`)).value }));
  const formats = ref.formats.map((m) => ({ id: m.id, name: text(f, `f_${m.id}`) }));
  const pick = (k, n) => Array.from({ length: n }, (_, i) => text(f, `${k}_${i}`)).filter(Boolean).map((name) => ({ name, slug: slugify(name) }));
  const newModes = pick("nm", 2);
  const newFormats = pick("nf", 2);
  const errors = [
    ...checkNames([...modes, ...newModes], "mode"),
    ...checkNames([...formats, ...newFormats], "format"),
  ];
  for (const m of ref.modes) if (!cleanArtKey(f.get(`k_${m.id}`)).ok) errors.push(`${text(f, `n_${m.id}`)}: the art key can only use letters, numbers and hyphens.`);
  const have = (list, slug) => list.some((x) => x.slug === slug);
  for (const m of newModes) if (!m.slug || have(ref.modes, m.slug)) errors.push(`${m.name}: pick a name that isn't an existing mode's.`);
  for (const m of newFormats) if (!m.slug || have(ref.formats, m.slug)) errors.push(`${m.name}: pick a name that isn't an existing format's.`);
  if (errors.length) return modesForm(ctx, ref, f, errors, 400);
  await saveModes(ctx.db, ctx.game.id, modes, formats, newModes, newFormats);
  return redirect("/reference/modes?saved=modes");
}
