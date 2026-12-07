// The coach profile as students see it. One renderer for every place it
// shows (profile banner line, Coaching tab, invite page), so they can't
// drift apart.
import { html, raw } from "../lib/html.js";
import { ROLE_ICONS } from "../icons.js";
import { linkLabel } from "../data/coaching.js";
import { slotFace, tok } from "./layout.js";

const cap = (s) => s[0].toUpperCase() + s.slice(1);
const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

// "Gold to Master", "Gold and up", "Up to Master", or null.
export function rankRange(cp) {
  const lo = cp.rank_low && cap(cp.rank_low), hi = cp.rank_high && cap(cp.rank_high);
  if (lo && hi) return lo === hi ? lo : `${lo} to ${hi}`;
  if (lo) return `${lo} and up`;
  if (hi) return `Up to ${hi}`;
  return null;
}

// Roles the coach's picks cover, in the game's role order: a hero's role,
// a role group itself, a curated group's members' roles.
function roles(ref, cp, order) {
  const have = new Set();
  for (const p of cp.picks) {
    if (p.kind === "hero") have.add(ref.roleOf.get(p.id));
    else if (p.kind === "role") have.add(p.name);
    else for (const m of ref.members) if (m.group_id === p.id && !m.only_when) have.add(ref.roleOf.get(m.hero_id));
  }
  return order.filter((r) => have.has(r));
}
const roleChip = (r) => html`<span class="role ${r.toLowerCase()}">${raw(ROLE_ICONS[r.toLowerCase()] ?? "")}${r}</span>`;

// The line under the profile banner.
export function coachLine(ctx, ref, cp) {
  const bits = [
    html`<span><b>Coaching</b> ${ctx.game.name}</span>`,
    html`<span><b>${cp.students}</b> ${cp.students === 1 ? "student" : "students"}</span>`,
    cp.accepting_students ? html`<span class="open">Taking students</span>` : html`<span>Not taking students</span>`,
    ...roles(ref, cp, ctx.gameModule?.roles ?? []).map(roleChip),
    rankRange(cp) && html`<span>${rankRange(cp)}</span>`,
    cp.languages && html`<span>${cp.languages}</span>`,
  ].filter(Boolean);
  return html`<div class="coachline">${bits.map((b, i) => html`${i ? html`<span class="sep" aria-hidden="true"></span>` : ""}${b}`)}</div>`;
}

// Heroes, ranks, languages, links. links: false on the invite page,
// which keeps people on the consent form.
export function coachFacts(ref, cp, { links = true } = {}) {
  const rows = [
    cp.picks.length && ["Heroes", cp.picks.map((p) => tok(slotFace(ref, p.id, "xs"), p.name))],
    rankRange(cp) && ["Ranks", rankRange(cp)],
    cp.languages && ["Languages", cp.languages],
    links && cp.links.length && ["Links", cp.links.map((l) => html`<a href="${l}" rel="noopener nofollow">${linkLabel(l)}</a>`)],
  ].filter(Boolean);
  return rows.length ? html`<dl class="facts">${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>` : "";
}

export const coachBio = (cp, cls = "bio") => (cp.bio ? html`<p class="${cls}">${cp.bio}</p>` : "");

// The profile's Coaching tab. Only the coach sees their own profile, so
// the side box with their students is always theirs.
export function coachingTab(ref, cp) {
  const empty = !cp.bio && !cp.picks.length && !cp.how.length && !rankRange(cp) && !cp.languages && !cp.links.length;
  return html`<div class="ch-cols"><div class="ch-main">
  ${empty ? html`<p class="muted">Nothing here yet. <a href="/settings#coach-profile">Add a bio, heroes and ranks</a> so students know who they're accepting.</p>` : ""}
  ${coachBio(cp)}
  ${coachFacts(ref, cp)}
  ${cp.how.length ? html`<div class="panel"><div class="panel-h"><h2>How I coach</h2></div>
  <ul class="how">${cp.how.map((h) => html`<li><b>${h.title}</b>${h.detail ? html`<span>${h.detail}</span>` : ""}</li>`)}</ul></div>` : ""}
</div>
<aside class="ch-side">
  <div class="side-box">
    <span class="eyebrow">Your students</span>
    <span class="big">${cp.students}</span>
    <span class="small muted">${cp.students ? `${plural(cp.students, "student")} you coach in this game.` : "Nobody yet."}</span>
    <div class="row"><a class="btn sm" href="/coach">Open Students</a></div>
  </div>
  <span class="small faint">Only you see this box.</span>
</aside></div>`;
}
