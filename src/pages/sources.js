// Sources (Hayden, 2026-12-20): link an outside resource, then list what you
// took from it as goals, cues and notes. Each goal and cue carries a tag back
// here (originTag). Notes are context only. Others who may open your profile
// can open the source and copy a goal or cue into their own plan.
import { html } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fmtDate } from "../lib/time.js";
import { addNote, adoptItem, deleteNote, deleteSource, linkItem, listSources, ownedSource, saveSource, sourceItems, unlinkedItems, viewableSource } from "../data/sources.js";
import { fetchPreview } from "../lib/link-preview.js";
import { cueLine } from "./cue-bits.js";
import { goalScopeCell } from "./goal-bits.js";
import { formActions, formRow } from "./form-bits.js";
import { errorBox, page } from "./layout.js";

// The owner's source named by ?source= on a new goal/cue form, or by the
// hidden source_id it posts. null when absent or not theirs.
export async function linkedSource(ctx, id = ctx.url.searchParams.get("source")) {
  if (!id || !/^[0-9A-Z]{26}$/.test(id)) return null;
  return ownedSource(ctx.db, ctx.user.id, id);
}

export const countText = (s) => [[s.goals, "goal"], [s.cues, "cue"], [s.notes, "note"]].filter(([n]) => n).map(([n, w]) => `${n} ${w}${n === 1 ? "" : "s"}`).join(", ") || "nothing linked yet";

const urlLink = (u) => (u ? html`<a href="${u}" target="_blank" rel="noopener noreferrer">${u} ↗</a>` : "");

export async function list(ctx) {
  const rows = await listSources(ctx.db, ctx.user.id, ctx.game.id);
  const body = html`${rows.length ? html`<table class="sources-table"><thead><tr><th>Source</th><th class="r">Goals</th><th class="r">Cues</th><th class="r">Notes</th><th>Added</th></tr></thead>
<tbody>${rows.map((s) => html`<tr><td><a href="/sources/${s.id}">${s.title}</a></td><td class="r num">${s.goals}</td><td class="r num">${s.cues}</td><td class="r num">${s.notes}</td><td class="muted">${fmtDate(s.created_at, ctx.user.tz)}</td></tr>`)}</tbody></table>`
  : html`<div class="empty">No sources yet. Add a VOD review, a guide or a video you learned from, then list what you took from it.</div>`}`;
  return page(ctx, { title: "Sources", heading: "Sources", crumb: [["/plan", "Plan"]], actions: html`<a class="btn accent" href="/sources/new">+ New source</a>`, body });
}

function sourceForm(ctx, { v, action, title, errors }) {
  const body = html`<form class="form-page" method="post" action="${action}">
${errorBox(errors)}
<div class="lp">
  ${formRow(html`<label for="s-title">Name</label>`, "how it shows on tags", html`<input class="field" id="s-title" name="title" value="${v.title}" required maxlength="120" placeholder="Tale's VOD review, Dec 14">`)}
  ${formRow(html`<label for="s-url">Link</label>`, "optional", html`<input class="field" id="s-url" name="url" value="${v.url}" maxlength="500" inputmode="url" placeholder="https://">`)}
</div>
${formActions(v.id ? "Save changes" : "Save source", v.id ? `/sources/${v.id}` : "/sources")}
</form>`;
  return page(ctx, { title, heading: title, crumb: [["/sources", "Sources"]], body, status: errors?.length ? 400 : 200 });
}

export async function form(ctx) {
  if (!ctx.params.id) return sourceForm(ctx, { v: { title: "", url: "" }, action: "/sources/new", title: "New source" });
  const s = await own(ctx);
  return sourceForm(ctx, { v: { id: s.id, title: s.title, url: s.url ?? "" }, action: `/sources/${s.id}/edit`, title: "Edit source" });
}

async function own(ctx) {
  const s = await ownedSource(ctx.db, ctx.user.id, ctx.params.id);
  if (!s || s.game_id !== ctx.game.id) throw new HttpError(404, "No such source.");
  return s;
}

export async function save(ctx) {
  const existing = ctx.params.id ? await own(ctx) : null;
  const f = await readForm(ctx.request);
  const title = String(f.get("title") ?? "").trim().slice(0, 120);
  let url = String(f.get("url") ?? "").trim().slice(0, 500) || null;
  const errors = [];
  if (!title) errors.push("A source needs a name.");
  if (url) {
    let ok;
    try { ok = /^https?:$/.test(new URL(url).protocol); } catch { ok = false; }
    if (!ok) errors.push("The link has to be a web address starting with http:// or https://.");
  }
  if (errors.length) return sourceForm(ctx, { v: { id: existing?.id, title, url: url ?? "" }, action: existing ? `/sources/${existing.id}/edit` : "/sources/new", title: existing ? "Edit source" : "New source", errors });
  // Read the link's preview when it is new or changed (and clear it when removed).
  const changed = !existing || (existing.url ?? null) !== url;
  const preview = !changed ? undefined : url ? await fetchPreview(ctx.env.FETCH ?? fetch, url) : { image: null, title: null, desc: null };
  const id = await saveSource(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, id: existing?.id, title, url, preview });
  return redirect(`/sources/${id}`);
}

const post = (action, fields, label, cls = "btn sm") => html`<form method="post" action="${action}" class="inline-form">${Object.entries(fields).map(([k, v]) => html`<input type="hidden" name="${k}" value="${v}">`)}<button class="${cls}">${label}</button></form>`;

export async function show(ctx) {
  const s = await viewableSource(ctx.db, ctx.user.id, ctx.params.id);
  if (!s || s.game_id !== ctx.game.id) throw new HttpError(404, "No such source.");
  const mine = s.user_id === ctx.user.id;
  const ref = await ctx.ref();
  const { goals, cues, notes } = await sourceItems(ctx.db, s.id);
  const notice = ctx.url.searchParams.get("added") ? html`<div class="notice ok" role="status">Added to your plan. It keeps the tag, so you can come back here.</div>` : null;
  const free = mine ? await unlinkedItems(ctx.db, ctx.user.id, ctx.game.id) : null;
  const adopt = (kind, id) => (mine ? "" : post(`/sources/${s.id}/adopt`, { kind, item: id }, "Add to my plan"));
  const unlink = (kind, id) => (mine ? post(`/sources/${s.id}/link`, { kind, item: id, unlink: "1" }, "Unlink", "linkish small") : "");
  const body = html`${notice}
<p class="sub">${urlLink(s.url)}${s.url ? " · " : ""}${mine ? "Yours" : html`From <a href="/u/${s.username}">@${s.username}</a>`} · ${fmtDate(s.created_at, ctx.user.tz)}</p>
${mine && html`<div class="row" style="gap:8px;margin:12px 0"><a class="btn sm" href="/goals/new?source=${s.id}">+ Goal</a><a class="btn sm" href="/cues/new?source=${s.id}">+ Cue</a></div>`}
<h2>Goals${goals.length ? html` <span class="count">${goals.length}</span>` : ""}</h2>
${goals.length ? html`<section class="panel">${goals.map((g) => html`<div class="src-row">${goalScopeCell(ref, g)}<div class="grow">${mine ? html`<a href="/goals/${g.id}">${g.title}</a>` : g.title}${g.success_text ? html`<div class="small muted">${g.success_text}</div>` : ""}</div>${mine ? unlink("goal", g.id) : adopt("goal", g.id)}</div>`)}</section>` : html`<p class="faint">No goals from this source yet.</p>`}
<h2>Cues${cues.length ? html` <span class="count">${cues.length}</span>` : ""}</h2>
${cues.length ? html`<section class="panel">${cues.map((c) => html`<div class="src-row"><div class="grow">${mine ? html`<a href="/cues/${c.id}">${cueLine(ref, c)}</a>` : cueLine(ref, c)}</div>${mine ? unlink("cue", c.id) : adopt("cue", c.id)}</div>`)}</section>` : html`<p class="faint">No cues from this source yet.</p>`}
<h2>Notes${notes.length ? html` <span class="count">${notes.length}</span>` : ""}</h2>
${notes.length ? html`<section class="panel">${notes.map((n) => html`<div class="src-row"><div class="grow">${n.body}</div>${mine ? post(`/sources/${s.id}/note/delete`, { note: n.id }, "Remove", "linkish small") : ""}</div>`)}</section>` : html`<p class="faint">No notes. Notes are for context only: nothing is graded or scheduled from them.</p>`}
${mine && html`<form method="post" action="/sources/${s.id}/note" class="row" style="gap:8px;margin-top:10px"><input class="field grow" name="body" maxlength="1000" required aria-label="New note" placeholder="Add a note for context"><button class="btn sm">Add note</button></form>`}
${mine && (free.goals.length || free.cues.length) ? html`<h2>Link something you already have</h2>
<form method="post" action="/sources/${s.id}/link" class="row" style="gap:8px"><select class="field grow" name="pick" aria-label="Goal or cue to link">
${free.goals.map((g) => html`<option value="goal:${g.id}">Goal: ${g.title}</option>`)}${free.cues.map((c) => html`<option value="cue:${c.id}">Cue: ${cueLine(ref, c)}</option>`)}</select><button class="btn sm">Link</button></form>` : ""}
${mine ? html`<div class="small faint" style="margin-top:28px;display:flex;gap:14px;align-items:center;flex-wrap:wrap"><span>Players who can open your profile can open this page and copy a goal or cue into their own plan.</span><a href="/sources/${s.id}/edit">Edit source</a>${post(`/sources/${s.id}/delete`, {}, "Delete source", "linkish small")}</div><p class="tiny faint">Deleting keeps your goals and cues and removes their tag.</p>` : ""}`;
  return page(ctx, { title: s.title, heading: s.title, crumb: [["/sources", "Sources"]], body });
}

export async function note(ctx) {
  const s = await own(ctx);
  const body = String((await readForm(ctx.request)).get("body") ?? "").trim().slice(0, 1000);
  if (body) await addNote(ctx.db, ctx.user.id, s.id, body);
  return redirect(`/sources/${s.id}`);
}

export async function noteDelete(ctx) {
  const s = await own(ctx);
  await deleteNote(ctx.db, ctx.user.id, s.id, String((await readForm(ctx.request)).get("note") ?? ""));
  return redirect(`/sources/${s.id}`);
}

export async function link(ctx) {
  const s = await own(ctx);
  const f = await readForm(ctx.request);
  const [kind, item] = f.get("pick") ? String(f.get("pick")).split(":") : [f.get("kind"), f.get("item")];
  if (["goal", "cue"].includes(kind) && item) await linkItem(ctx.db, ctx.user.id, kind, String(item), f.get("unlink") ? null : s.id);
  return redirect(`/sources/${s.id}`);
}

export async function adopt(ctx) {
  const s = await viewableSource(ctx.db, ctx.user.id, ctx.params.id);
  if (!s || s.game_id !== ctx.game.id) throw new HttpError(404, "No such source.");
  const f = await readForm(ctx.request);
  const kind = f.get("kind") === "cue" ? "cue" : "goal";
  if (s.user_id !== ctx.user.id) await adoptItem(ctx.db, ctx.user.id, ctx.game.id, s, kind, String(f.get("item") ?? ""));
  return redirect(`/sources/${s.id}?added=1`);
}

export async function remove(ctx) {
  await own(ctx);
  await deleteSource(ctx.db, ctx.user.id, ctx.params.id);
  return redirect("/sources");
}

// A source's preview image, served from our own address because pages may
// only load images from themselves (CSP), and so viewers never contact the
// linked site. Raster types only (an SVG could carry script), size-capped.
const IMAGE_TYPES = /^image\/(png|jpe?g|webp|gif)\b/i;
export async function preview(ctx) {
  const s = (await ownedSource(ctx.db, ctx.user.id, ctx.params.id)) ?? (await viewableSource(ctx.db, ctx.user.id, ctx.params.id));
  if (!s || s.game_id !== ctx.game.id || !s.preview_image) throw new HttpError(404, "No preview.");
  let host;
  try { host = new URL(s.preview_image).hostname; } catch { throw new HttpError(404, "No preview."); }
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) throw new HttpError(404, "No preview.");
  let res;
  try {
    res = await (ctx.env.FETCH ?? fetch)(s.preview_image, { signal: AbortSignal.timeout(5000), redirect: "follow", headers: { "user-agent": "OverlearnLinkPreview/1.0" } });
  } catch { throw new HttpError(404, "No preview."); }
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !IMAGE_TYPES.test(type)) throw new HttpError(404, "No preview.");
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength > 3_000_000) throw new HttpError(404, "No preview.");
  return new Response(bytes, { headers: { "content-type": type.split(";")[0], "cache-control": "private, max-age=604800", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" } });
}
