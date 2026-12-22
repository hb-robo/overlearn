// /devlog: short notes about what changed. Anyone can read them and
// subscribe at /devlog/feed.xml (Atom); only admins write, publish and
// delete them (/admin/devlog). Atom over RSS: one date format (RFC 3339,
// the ISO text we already store), required fields are well defined, and
// content can be declared as HTML.
//
// Note body format: Markdown (see renderBody).
import MarkdownIt from "markdown-it";
import { esc, html, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fmtDate } from "../lib/time.js";
import { deleteEntry, getEntry, listEntries, saveEntry } from "../data/changelog.js";
import { errorBox, page } from "./layout.js";

const TITLE_MAX = 120;
const BODY_MAX = 8000;

// Markdown with raw HTML switched off, so the only tags that can appear are
// the ones the parser itself emits. Links and images must be https: or a path
// on this site; anything else (javascript:, data:, http:) is dropped to text.
// Headings shift down two levels because the entry title is the page's h2.
const md = new MarkdownIt({ html: false, linkify: true, breaks: true });
md.disable(["table", "html_block", "html_inline"]);
const okUrl = (u) => /^https:\/\//i.test(u) || /^\/(?!\/)/.test(u);
md.core.ruler.push("overlearn_safe", (state) => {
  const base = state.env.base ?? "";
  for (const t of state.tokens) {
    if (t.type === "heading_open") t.tag = `h${Math.min(6, Number(t.tag[1]) + 2)}`;
    if (t.type === "heading_close") t.tag = `h${Math.min(6, Number(t.tag[1]) + 2)}`;
    for (const c of t.children ?? []) {
      const attr = c.type === "link_open" ? "href" : c.type === "image" ? "src" : null;
      if (!attr) continue;
      const u = c.attrGet(attr) ?? "";
      if (!okUrl(u)) { c.attrSet(attr, "#"); continue; }
      if (u.startsWith("/")) c.attrSet(attr, base + u);
      if (c.type === "link_open") c.attrSet("rel", "noopener");
    }
  }
});

// Note text -> safe HTML string. Pass the site origin for the Atom feed so
// relative links and images resolve inside feed readers.
export function renderBody(text, { base = "" } = {}) {
  return raw(`<div class="cl-body">${md.render(text.replace(/\r\n?/g, "\n").trim(), { base })}</div>`);
}

const origin = (ctx) => ctx.env.APP_ORIGIN || ctx.url.origin;

function entryHtml(ctx, e, { link = true } = {}) {
  return html`<article class="panel cl-entry" id="${e.id}">
  <div class="small muted">${fmtDate(e.published_at, ctx.user?.tz ?? "UTC")}</div>
  <h2>${link ? html`<a href="/devlog/${e.id}">${e.title}</a>` : e.title}</h2>
  ${renderBody(e.body)}
</article>`;
}

export async function list(ctx) {
  const entries = await listEntries(ctx.db);
  const body = html`
<p class="sub" style="margin:0">A feed of recent changes and design decisions on Overlearn. <a href="/devlog/feed.xml">Atom feed</a>${ctx.user?.is_admin ? html` · <a href="/admin/devlog">Write notes</a>` : ""}</p>
${entries.length ? entries.map((e) => entryHtml(ctx, e)) : html`<div class="card empty">Nothing here yet.</div>`}`;
  return page(ctx, { title: "Devlog", heading: "Devlog", body });
}

export async function show(ctx) {
  const e = await getEntry(ctx.db, ctx.params.id);
  if (!e?.published_at) throw new HttpError(404, "No such note.");
  const body = html`<p class="sub" style="margin:0"><a href="/devlog">All changes</a></p>${entryHtml(ctx, e, { link: false })}`;
  return page(ctx, { title: e.title, heading: "Devlog", body, share: { title: `${e.title} · Overlearn devlog`, description: e.body.replace(/\s+/g, " ").slice(0, 200) } });
}

export async function feed(ctx) {
  const entries = await listEntries(ctx.db, { limit: 30 });
  const o = origin(ctx);
  const updated = entries.reduce((m, e) => (e.updated_at > m ? e.updated_at : m), entries[0]?.published_at ?? "1970-01-01T00:00:00Z");
  const items = entries.map((e) => `<entry>
<id>${o}/devlog/${e.id}</id>
<title>${esc(e.title)}</title>
<link rel="alternate" type="text/html" href="${o}/devlog/${e.id}"/>
<published>${e.published_at}</published>
<updated>${e.updated_at}</updated>
<content type="html">${esc(String(renderBody(e.body, { base: o })))}</content>
</entry>`).join("\n");
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<id>${o}/devlog</id>
<title>Overlearn devlog</title>
<link rel="self" type="application/atom+xml" href="${o}/devlog/feed.xml"/>
<link rel="alternate" type="text/html" href="${o}/devlog"/>
<updated>${updated}</updated>
<author><name>Overlearn</name></author>
${items}
</feed>
`;
  return new Response(xml, { headers: { "content-type": "application/atom+xml; charset=utf-8", "cache-control": "public, max-age=300" } });
}

// ---- admin ----

export async function manage(ctx, { errors = [], draft = null, status = 200 } = {}) {
  const entries = await listEntries(ctx.db, { drafts: true });
  const editing = draft ?? (ctx.params.id ? await getEntry(ctx.db, ctx.params.id) : null);
  if (ctx.params.id && !editing) throw new HttpError(404, "No such note.");
  const isNew = !editing?.id;
  const live = !!editing?.published_at;
  const tz = ctx.user.tz;
  const body = html`
${errorBox(errors)}
<p class="sub" style="margin:0">Notes are public once published, and so is the <a href="/devlog/feed.xml">Atom feed</a>. Markdown: **bold**, *italic*, [text](https://…), - lists, ## headings, ![alt](https://…) images, and code in backticks. Raw HTML is not allowed.</p>
<section class="panel">
  <div class="panel-h"><h2>${isNew ? "New note" : "Edit note"}</h2></div>
  <form method="post" action="${isNew ? "/admin/devlog" : `/admin/devlog/${editing.id}`}" class="stack">
    <input class="inp" style="max-width:640px" name="title" value="${editing?.title ?? ""}" maxlength="${TITLE_MAX}" placeholder="Title" aria-label="Title" required>
    <textarea class="inp" name="body" rows="8" style="max-width:640px" maxlength="${BODY_MAX}" placeholder="What changed" aria-label="Note" required>${editing?.body ?? ""}</textarea>
    <div class="row" style="justify-content:flex-start">
      ${live
        ? html`<button class="btn accent" style="flex:none" name="action" value="publish">Save</button><button class="btn" style="flex:none" name="action" value="draft">Unpublish</button>`
        : html`<button class="btn accent" style="flex:none" name="action" value="publish">Publish</button><button class="btn" style="flex:none" name="action" value="draft">Save draft</button>`}
      ${!isNew && html`<a class="btn" href="/admin/devlog">Cancel</a>`}
    </div>
  </form>
</section>
<section class="panel" style="overflow-x:auto"><table>
<thead><tr><th>Note</th><th>Status</th><th></th></tr></thead>
<tbody>${entries.map((e) => html`<tr>
  <td>${e.published_at ? html`<a href="/devlog/${e.id}">${e.title}</a>` : e.title}</td>
  <td class="small">${e.published_at ? html`Published ${fmtDate(e.published_at, tz)}` : html`<span class="faint">Draft</span>`}</td>
  <td class="r"><a class="btn sm" href="/admin/devlog/${e.id}/edit">Edit</a>
    <form method="post" action="/admin/devlog/${e.id}/delete" style="display:inline"><button class="btn sm">Delete</button></form></td>
</tr>`)}</tbody></table></section>`;
  return page(ctx, { title: "Devlog · Admin", heading: "Write devlog", eyebrow: "Admin", body, status });
}

export async function save(ctx) {
  const id = ctx.params.id ?? null;
  if (id && !(await getEntry(ctx.db, id))) throw new HttpError(404, "No such note.");
  const f = await readForm(ctx.request);
  const draft = { id, title: f.get("title"), body: f.get("body").replace(/\r\n?/g, "\n"), published_at: null };
  const errors = [];
  if (!draft.title || draft.title.length > TITLE_MAX) errors.push(`Give a title of up to ${TITLE_MAX} characters.`);
  if (!draft.body || draft.body.length > BODY_MAX) errors.push(`Write the note, up to ${BODY_MAX} characters.`);
  if (errors.length) return manage(ctx, { errors, draft, status: 400 });
  await saveEntry(ctx.db, { id, title: draft.title, body: draft.body, publish: f.get("action") === "publish" });
  return redirect("/admin/devlog");
}

export async function remove(ctx) {
  await deleteEntry(ctx.db, ctx.params.id);
  return redirect("/admin/devlog");
}
