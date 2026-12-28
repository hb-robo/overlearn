import { html } from "../lib/html.js";
import { updateSettings } from "../data/social/user-settings.js";
import { readForm, redirect } from "../lib/http.js";
import { fmtDate } from "../lib/time.js";
import { fallbackUsername } from "../lib/textcheck.js";
import { assignedWhat, listNotifications, markAllRead } from "../data/social/notifications.js";
import { page } from "./layout.js";

// Where an assignment lands: the practice plan holds both.
const target = (n) => (n.kind === "suggested" ? "/plan#suggestions" : "/plan");

export async function list(ctx) {
  const rows = await listNotifications(ctx.db, ctx.user.id);
  const unread = new Set(rows.filter((r) => !r.read_at).map((r) => r.id));
  await markAllRead(ctx.db, ctx.user.id);
  const body = rows.length
    ? html`<div class="notes">${rows.map((n) => html`<a class="note-row${unread.has(n.id) ? " new" : ""}" href="${target(n)}">
      ${n.kind === "suggested"
        ? html`<span><b>@${n.username ?? fallbackUsername({ id: n.uid, display_name: n.display_name })}</b> suggested a ${n.goals_n ? "goal" : "cue"}.<span class="small muted"> It waits on your Practice plan until you accept or dismiss it.</span></span>`
        : html`<span><b>Coach @${n.username ?? fallbackUsername({ id: n.uid, display_name: n.display_name })}</b> assigned you ${assignedWhat(n)}.<span class="small muted"> It's already on your list, tagged "From coach".</span></span>`}
      <span class="small faint">${fmtDate(n.created_at, ctx.user.tz)}${unread.has(n.id) ? " · new" : ""}</span></a>`)}</div>`
    : html`<p class="sub lg">Nothing yet. When a coach assigns you goals or cues, or a player suggests one, you'll see it here and get an email.</p>`;
  return page(ctx, { title: "Notifications", heading: "Notifications", eyebrow: "Account", body });
}

export async function saveEmail(ctx) {
  const f = await readForm(ctx.request);
  await updateSettings(ctx.db, ctx.user.id, { notify_email: f.get("notify_email") === "1" ? 1 : 0 }).run();
  return redirect("/settings/privacy?saved=notifications#notifications");
}
