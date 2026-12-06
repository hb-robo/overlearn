// /admin/badges: who holds which profile badge, and handing out the badges
// that aren't derived from other data (src/data/badges.js). Admin only.
import { html, raw } from "../lib/html.js";
import { readForm, redirect } from "../lib/http.js";
import { fmtDate } from "../lib/time.js";
import { BADGES, GRANTABLE, findByUsername, grantBadge, listBadgeHolders, revokeBadge } from "../data/badges.js";
import { fallbackUsername } from "../lib/textcheck.js";
import { BADGE_ICONS } from "../icons.js";
import { errorBox, page } from "./layout.js";

const NOTE_MAX = 120;
const DERIVED_FROM = { admin: "admin flag", coach: "coach profile" };

export async function badges(ctx, { errors = [], v = {}, status = 200 } = {}) {
  const rows = await listBadgeHolders(ctx.db);
  const saved = { granted: "Badge granted.", revoked: "Badge removed." }[ctx.url.searchParams.get("saved")];
  const who = (r) => `@${r.username ?? fallbackUsername(r)}`;
  const body = html`
${saved && html`<div class="notice ok" role="status">${saved}</div>`}
${errorBox(errors)}
<p class="sub" style="margin:0">Badges show under the @handle on a profile. Admin and Coach follow from the account itself; the others are handed out here.</p>
<section class="panel">
  <div class="panel-h"><h2>Give a badge</h2></div>
  <form method="post" action="/admin/badges" class="row" style="flex-wrap:wrap">
    <input class="inp mono" name="username" value="${v.username ?? ""}" placeholder="username" aria-label="Username" required autocomplete="off" spellcheck="false">
    <select class="inp" name="badge" aria-label="Badge">${GRANTABLE.map((k) => html`<option value="${k}"${v.badge === k ? raw(" selected") : ""}>${BADGES[k].label}</option>`)}</select>
    <input class="inp grow" name="note" value="${v.note ?? ""}" maxlength="${NOTE_MAX}" placeholder="Note for admins (optional)" aria-label="Note">
    <button class="btn accent">Give badge</button>
  </form>
  <ul class="small muted" style="margin:10px 0 0;padding-left:18px">${GRANTABLE.map((k) => html`<li><b>${BADGES[k].label}</b>: ${BADGES[k].about}</li>`)}</ul>
</section>
${rows.length ? html`<section class="panel"><table>
<thead><tr><th>Badge</th><th>Player</th><th>Since</th><th>Note</th><th></th></tr></thead>
<tbody>${rows.map((r) => html`<tr>
  <td><span class="bdg bdg-${BADGES[r.badge].tone}">${raw(BADGE_ICONS[BADGES[r.badge].icon])}<span>${BADGES[r.badge].label}</span></span></td>
  <td>${who(r)} <span class="faint">${r.display_name}</span></td>
  <td class="num">${r.granted_at ? fmtDate(r.granted_at, ctx.user.tz) : ""}</td>
  <td class="small muted">${BADGES[r.badge].derived ? `From the ${DERIVED_FROM[r.badge]}` : html`${r.note ?? ""}${r.granted_by_name ? html` <span class="faint">(by @${r.granted_by_name})</span>` : ""}`}</td>
  <td class="r">${BADGES[r.badge].derived ? "" : html`<form method="post" action="/admin/badges/revoke"><input type="hidden" name="user_id" value="${r.id}"><input type="hidden" name="badge" value="${r.badge}"><button class="btn sm">Remove</button></form>`}</td>
</tr>`)}</tbody></table></section>` : ""}`;
  return page(ctx, { title: "Badges · Admin", heading: "Badges", eyebrow: "Admin", body, status });
}

export async function grant(ctx) {
  const f = await readForm(ctx.request);
  const v = { username: f.get("username").replace(/^@/, ""), badge: f.get("badge"), note: f.get("note") };
  const errors = [];
  if (!GRANTABLE.includes(v.badge)) errors.push("Pick a badge from the list.");
  if (v.note.length > NOTE_MAX) errors.push(`Keep the note under ${NOTE_MAX} characters.`);
  const user = v.username ? await findByUsername(ctx.db, v.username) : null;
  if (!user) errors.push(`No player has the username @${v.username}.`);
  if (errors.length) return badges(ctx, { errors, v, status: 400 });
  await grantBadge(ctx.db, { userId: user.id, badge: v.badge, note: v.note, by: ctx.user.id });
  return redirect("/admin/badges?saved=granted");
}

export async function revoke(ctx) {
  const f = await readForm(ctx.request);
  if (GRANTABLE.includes(f.get("badge"))) await revokeBadge(ctx.db, f.get("user_id"), f.get("badge"));
  return redirect("/admin/badges?saved=revoked");
}
