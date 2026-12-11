// /admin/users: User management. Every account with its status (Admin,
// Coach), the badges an admin hands out (src/data/badges.js), and account
// deletion. Admin only.
import { html, raw } from "../lib/html.js";
import { readForm, redirect } from "../lib/http.js";
import { fmtDate } from "../lib/time.js";
import { BADGES, GRANTABLE, findByUsername, grantBadge, listUsers, revokeBadge } from "../data/badges.js";
import { fallbackUsername } from "../lib/textcheck.js";
import { BADGE_ICONS } from "../icons.js";
import { grantCoach, revokeCoach } from "../data/coaching.js";
import { deleteAccount } from "../data/account.js";
import { hasEmail } from "../lib/password.js";
import { errorBox, page } from "./layout.js";

const NOTE_MAX = 120;
const handle = (u) => u.username ?? fallbackUsername(u);
const MSG = {
  granted: "Badge granted.", revoked: "Badge removed.", coach: "Coach status turned on.",
  uncoach: "Coach status turned off and their coaching links ended.", deleted: "Account deleted.",
};

export const toUsers = () => redirect("/admin/users");

export async function users(ctx, { errors = [], v = {}, status = 200 } = {}) {
  const rows = await listUsers(ctx.db);
  const saved = MSG[ctx.url.searchParams.get("saved")];
  const body = html`
${saved && html`<div class="notice ok" role="status">${saved}</div>`}
${errorBox(errors)}
<p class="sub" style="margin:0">Coach is a status: it turns on coaching for the account (the Students page and the coaching line on their profile). Badges show under the @handle. Deleting an account removes everything it owns and can't be undone.</p>
<section class="panel">
  <div class="panel-h"><h2>Give a badge</h2></div>
  <form method="post" action="/admin/users/badge" class="row" style="flex-wrap:wrap">
    <input class="inp mono" name="username" value="${v.username ?? ""}" placeholder="username" aria-label="Username" required autocomplete="off" spellcheck="false">
    <select class="inp" name="badge" aria-label="Badge">${GRANTABLE.map((k) => html`<option value="${k}"${v.badge === k ? raw(" selected") : ""}>${BADGES[k].label}</option>`)}</select>
    <input class="inp grow" name="note" value="${v.note ?? ""}" maxlength="${NOTE_MAX}" placeholder="Note for admins (optional)" aria-label="Note">
    <button class="btn accent">Give badge</button>
  </form>
  <ul class="small muted" style="margin:10px 0 0;padding-left:18px">${GRANTABLE.map((k) => html`<li><b>${BADGES[k].label}</b>: ${BADGES[k].about}</li>`)}</ul>
</section>
<section class="panel" style="overflow-x:auto"><table>
<thead><tr><th>Player</th><th>Status</th><th>Badges</th><th>Joined</th><th></th></tr></thead>
<tbody>${rows.map((u) => html`<tr>
  <td>@${handle(u)} <span class="faint">${u.display_name}</span><div class="small faint">${hasEmail(u) ? u.email : "no email (password)"}</div></td>
  <td class="small">${[u.is_admin ? "Admin" : "", u.is_coach ? "Coach" : ""].filter(Boolean).join(", ") || html`<span class="faint">Player</span>`}
    <form method="post" action="/admin/users/coach" style="margin-top:4px"><input type="hidden" name="user_id" value="${u.id}"><input type="hidden" name="on" value="${u.is_coach ? "0" : "1"}"><button class="btn sm" style="white-space:nowrap">${u.is_coach ? "End coach status" : "Make coach"}</button></form></td>
  <td>${u.badges.map((b) => html`<form method="post" action="/admin/users/revoke" class="row" style="gap:4px;margin-bottom:4px" title="${b.note ?? ""}"><span class="bdg bdg-${BADGES[b.badge].tone}">${raw(BADGE_ICONS[BADGES[b.badge].icon])}<span>${BADGES[b.badge].label}</span></span><input type="hidden" name="user_id" value="${u.id}"><input type="hidden" name="badge" value="${b.badge}"><button class="btn sm">Remove</button>${b.note ? html`<span class="small muted">${b.note}${b.granted_by_name ? html` <span class="faint">(by @${b.granted_by_name})</span>` : ""}</span>` : ""}</form>`)}</td>
  <td class="num">${u.created_at ? fmtDate(u.created_at, ctx.user.tz) : ""}</td>
  <td class="r">${u.id === ctx.user.id || u.is_admin ? html`<span class="small faint">${u.id === ctx.user.id ? "You" : "Admin"}</span>` : html`<details><summary class="btn sm">Delete</summary>
    <form method="post" action="/admin/users/delete" class="stack" style="margin-top:6px">
      <input type="hidden" name="user_id" value="${u.id}">
      <label class="small muted">Type <b>${handle(u)}</b> to delete this account and all its data</label>
      <input class="inp mono" name="confirm" autocomplete="off" spellcheck="false" aria-label="Type the handle to confirm">
      <button class="btn">Delete account</button></form></details>`}</td>
</tr>`)}</tbody></table></section>`;
  return page(ctx, { title: "User management · Admin", heading: "User management", eyebrow: "Admin", body, status });
}

export async function grant(ctx) {
  const f = await readForm(ctx.request);
  const v = { username: f.get("username").replace(/^@/, ""), badge: f.get("badge"), note: f.get("note") };
  const errors = [];
  if (!GRANTABLE.includes(v.badge)) errors.push("Pick a badge from the list.");
  if (v.note.length > NOTE_MAX) errors.push(`Keep the note under ${NOTE_MAX} characters.`);
  const user = v.username ? await findByUsername(ctx.db, v.username) : null;
  if (!user) errors.push(`No player has the username @${v.username}.`);
  if (errors.length) return users(ctx, { errors, v, status: 400 });
  await grantBadge(ctx.db, { userId: user.id, badge: v.badge, note: v.note, by: ctx.user.id });
  return redirect("/admin/users?saved=granted");
}

export async function revoke(ctx) {
  const f = await readForm(ctx.request);
  if (GRANTABLE.includes(f.get("badge"))) await revokeBadge(ctx.db, f.get("user_id"), f.get("badge"));
  return redirect("/admin/users?saved=revoked");
}

export async function setCoach(ctx) {
  const f = await readForm(ctx.request);
  const id = f.get("user_id");
  if (!(await ctx.db.prepare("SELECT 1 AS y FROM users WHERE id = ?").bind(id).first())) return users(ctx, { errors: ["No such account."], status: 400 });
  if (f.get("on") === "1") await grantCoach(ctx.db, id);
  else await revokeCoach(ctx.db, id);
  return redirect(`/admin/users?saved=${f.get("on") === "1" ? "coach" : "uncoach"}`);
}

// Admins can't be deleted here (yours goes through Settings, which also
// guards the last admin); the typed handle must match.
export async function remove(ctx) {
  const f = await readForm(ctx.request);
  const target = await ctx.db.prepare("SELECT * FROM users WHERE id = ?").bind(f.get("user_id")).first();
  if (!target) return users(ctx, { errors: ["No such account."], status: 400 });
  if (target.is_admin || target.id === ctx.user.id) return users(ctx, { errors: ["Admin accounts can't be deleted here."], status: 400 });
  const typed = String(f.get("confirm") ?? "").trim().replace(/^@/, "").toLowerCase();
  if (typed !== handle(target).toLowerCase()) return users(ctx, { errors: [`Type @${handle(target)} exactly to delete that account.`], status: 400 });
  await deleteAccount(ctx.db, target);
  return redirect("/admin/users?saved=deleted");
}
