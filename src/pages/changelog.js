// /changelog: short notes about what changed. Anyone can read them and
// subscribe at /changelog/feed.xml (Atom); only admins write, publish and
// delete them (/admin/changelog). Atom over RSS: one date format (RFC 3339,
// the ISO text we already store), required fields are well defined, and
// content can be declared as HTML.
//
// Note body format: plain text. Blank line = new paragraph; a paragraph whose
// lines all start with "- " is a bullet list; https links become links.
import { esc, html, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fmtDate } from "../lib/time.js";
import { deleteEntry, getEntry, listEntries, saveEntry } from "../data/changelog.js";
import { errorBox, page } from "./layout.js";

const TITLE_MAX = 120;
const BODY_MAX = 8000;

const inline = (s) =>
  esc(s).replace(/https:\/\/[^\s<]+/g, (u) => {
    const [, url, tail] = /^(.*?)([.,;:!?)]*)$/.exec(u);
    return `<a href="${url}" rel="noopener">${url}</a>${tail}`;
  });

// Note text -> safe HTML string (everything is escaped first).
export function renderBody(text) {
  return raw(
    text.replace(/\r\n?/g, "\n").trim().split(/\n{2,}/).map((block) => {
      const lines = block.split("\n");
      if (lines.every((l) => /^- /.test(l))) return `<ul style="margin:6px 0">${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join("")}</ul>`;
      return `<p style="margin:6px 0">${lines.map(inline).join("<br>")}</p>`;
    }).join("\n"),
  );
}

const origin = (ctx) => ctx.env.APP_ORIGIN || ctx.url.origin;

function entryHtml(ctx, e, { link = true } = {}) {
  return html`<article class="panel cl-entry" id="${e.id}">
  <div class="small muted">${fmtDate(e.published_at, ctx.user?.tz ?? "UTC")}</div>
  <h2>${link ? html`<a href="/changelog/${e.id}">${e.title}</a>` : e.title}</h2>
  ${renderBody(e.body)}
</article>`;
}

export async function list(ctx) {
  const entries = await listEntries(ctx.db);
  const body = html`
<p class="sub" style="margin:0">A feed of recent changes and design decisions on Overlearn. <a href="/changelog/feed.xml">Atom feed</a>${ctx.user?.is_admin ? html` · <a href="/admin/changelog">Write notes</a>` : ""}</p>
${entries.length ? entries.map((e) => entryHtml(ctx, e)) : html`<div class="card empty">Nothing here yet.</div>`}`;
  return page(ctx, { title: "Changelog", heading: "Changelog", body });
}

export async function show(ctx) {
  const e = await getEntry(ctx.db, ctx.params.id);
  if (!e?.published_at) throw new HttpError(404, "No such note.");
  const body = html`<p class="sub" style="margin:0"><a href="/changelog">All changes</a></p>${entryHtml(ctx, e, { link: false })}`;
  return page(ctx, { title: e.title, heading: "Changelog", body, share: { title: `${e.title} · Overlearn changelog`, description: e.body.replace(/\s+/g, " ").slice(0, 200) } });
}

export async function feed(ctx) {
  const entries = await listEntries(ctx.db, { limit: 30 });
  const o = origin(ctx);
  const updated = entries.reduce((m, e) => (e.updated_at > m ? e.updated_at : m), entries[0]?.published_at ?? "1970-01-01T00:00:00Z");
  const items = entries.map((e) => `<entry>
<id>${o}/changelog/${e.id}</id>
<title>${esc(e.title)}</title>
<link rel="alternate" type="text/html" href="${o}/changelog/${e.id}"/>
<published>${e.published_at}</published>
<updated>${e.updated_at}</updated>
<content type="html">${esc(String(renderBody(e.body)))}</content>
</entry>`).join("\n");
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<id>${o}/changelog</id>
<title>Overlearn changelog</title>
<link rel="self" type="application/atom+xml" href="${o}/changelog/feed.xml"/>
<link rel="alternate" type="text/html" href="${o}/changelog"/>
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
<p class="sub" style="margin:0">Notes are public once published, and so is the <a href="/changelog/feed.xml">Atom feed</a>. Plain text: a blank line starts a paragraph, lines starting with "- " make a list, https links are linked.</p>
<section class="panel">
  <div class="panel-h"><h2>${isNew ? "New note" : "Edit note"}</h2></div>
  <form method="post" action="${isNew ? "/admin/changelog" : `/admin/changelog/${editing.id}`}" class="stack">
    <input class="inp" style="max-width:640px" name="title" value="${editing?.title ?? ""}" maxlength="${TITLE_MAX}" placeholder="Title" aria-label="Title" required>
    <textarea class="inp" name="body" rows="8" style="max-width:640px" maxlength="${BODY_MAX}" placeholder="What changed" aria-label="Note" required>${editing?.body ?? ""}</textarea>
    <div class="row" style="justify-content:flex-start">
      ${live
        ? html`<button class="btn accent" style="flex:none" name="action" value="publish">Save</button><button class="btn" style="flex:none" name="action" value="draft">Unpublish</button>`
        : html`<button class="btn accent" style="flex:none" name="action" value="publish">Publish</button><button class="btn" style="flex:none" name="action" value="draft">Save draft</button>`}
      ${!isNew && html`<a class="btn" href="/admin/changelog">Cancel</a>`}
    </div>
  </form>
</section>
<section class="panel" style="overflow-x:auto"><table>
<thead><tr><th>Note</th><th>Status</th><th></th></tr></thead>
<tbody>${entries.map((e) => html`<tr>
  <td>${e.published_at ? html`<a href="/changelog/${e.id}">${e.title}</a>` : e.title}</td>
  <td class="small">${e.published_at ? html`Published ${fmtDate(e.published_at, tz)}` : html`<span class="faint">Draft</span>`}</td>
  <td class="r"><a class="btn sm" href="/admin/changelog/${e.id}/edit">Edit</a>
    <form method="post" action="/admin/changelog/${e.id}/delete" style="display:inline"><button class="btn sm">Delete</button></form></td>
</tr>`)}</tbody></table></section>`;
  return page(ctx, { title: "Changelog · Admin", heading: "Write changelog", eyebrow: "Admin", body, status });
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
  return redirect("/admin/changelog");
}

export async function remove(ctx) {
  await deleteEntry(ctx.db, ctx.params.id);
  return redirect("/admin/changelog");
}
