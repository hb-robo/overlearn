// The coach profile as students see it. One renderer for every place it
// shows (profile banner line, Coaching tab, invite page), so they can't
// drift apart.
import { cap } from "../lib/text.js";
import { html, raw } from "../lib/html.js";
import { ROLE_ICONS } from "../icons.js";
import { linkLabel } from "../data/social/coaching.js";
import { slotFace, tok } from "./layout.js";

const plural = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

// "Gold to Master", "Gold and up", "Up to Master", or null.
function rankRange(cp) {
  const lo = cp.rank_low && cap(cp.rank_low), hi = cp.rank_high && cap(cp.rank_high);
  if (lo && hi) return lo === hi ? lo : `${lo} to ${hi}`;
  if (lo) return `${lo} and up`;
  if (hi) return `Up to ${hi}`;
  return null;
}

// Roles the coach covers, in the game's role order: the roles they
// picked plus their heroes' roles.
function roles(ref, cp, order) {
  const have = new Set(cp.picks.map((p) => (p.kind === "role" ? p.name : ref.roleOf.get(p.id))));
  return order.filter((r) => have.has(r));
}
const pickedRoles = (cp) => cp.picks.filter((p) => p.kind === "role");
const allRoles = (ref, cp) => ref.roles.length > 1 && pickedRoles(cp).length === ref.roles.length;
const roleChip = (r) => html`<span class="role ${r.toLowerCase()}">${raw(ROLE_ICONS[r.toLowerCase()] ?? "")}${r}</span>`;

// The line under the profile banner: a green band. Left: what they coach
// (game, roles as icons, ranks as the game's own emblems where saved, else
// a coloured badge); right: how many students,
// whether they're taking more, and languages last. Role and rank names stay as
// tooltips and screen-reader text.
const roleIcon = (r) => html`<span class="role ${r.toLowerCase()}" title="${r}">${raw(ROLE_ICONS[r.toLowerCase()] ?? "")}<span class="vh">${r}</span></span>`;
// One rank tier emblem on a dark chip: the saved game emblem (emblems: Set of
// rank tiers, see emblemTiers) or a coloured badge until one is seen.
const RANK_TIER_COLORS = { bronze: "#C98A55", silver: "#B4BDC8", gold: "#F0C24B", platinum: "#7FD6E4", emerald: "#4FC98A", diamond: "#6FA2FF", master: "#B98CF0", grandmaster: "#F07BA0", champion: "#FFB454" };
const rankTierIcon = (t, emblems) => html`<span class="tier${emblems?.has(t) ? " real" : ""}" title="${cap(t)}">${emblems?.has(t) ? html`<img src="/media/ranks/${t}" alt="">` : html`<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5l5.5 2.8v4.4c0 2.7-2.4 4.6-5.5 5.8-3.1-1.2-5.5-3.1-5.5-5.8V4.3z" fill="${RANK_TIER_COLORS[t] ?? "#B4BDC8"}"/></svg>`}</span>`;
function rankIcons(cp, emblems) {
  const lo = cp.rank_low, hi = cp.rank_high;
  if (!lo && !hi) return null;
  const text = html`<span class="vh">${rankRange(cp)}</span>`;
  if (lo && hi && lo !== hi) return html`<span class="cl-ranks">${rankTierIcon(lo, emblems)}<span aria-hidden="true">to</span>${rankTierIcon(hi, emblems)}${text}</span>`;
  if (lo && hi) return html`<span class="cl-ranks">${rankTierIcon(lo, emblems)}${text}</span>`;
  return html`<span class="cl-ranks">${hi ? html`<span aria-hidden="true">up to</span>` : ""}${rankTierIcon(lo || hi, emblems)}${lo ? html`<span aria-hidden="true">and up</span>` : ""}${text}</span>`;
}
export function coachLine(ctx, ref, cp, emblems) {
  const rs = roles(ref, cp, ref.roles.map((r) => r.name));
  const left = [
    html`<span><b>Coaching</b> ${ctx.game.name}</span>`,
    allRoles(ref, cp) ? html`<span>All roles</span>` : rs.length ? html`<span class="cl-roles">${rs.map(roleIcon)}</span>` : null,
    rankIcons(cp, emblems),
  ].filter(Boolean);
  const right = [
    html`<span><b>${cp.students}</b> ${cp.students === 1 ? "student" : "students"}</span>`,
    cp.accepting_students ? html`<b>Taking students</b>` : html`<span class="off">Not taking students</span>`,
    cp.languages && html`<span>${cp.languages}</span>`,
  ].filter(Boolean);
  const group = (bits) => bits.map((b, i) => html`${i ? html`<span class="sep" aria-hidden="true"></span>` : ""}${b}`);
  return html`<div class="coachline"><div class="cl-l">${group(left)}</div><div class="cl-r">${group(right)}</div></div>`;
}

// Heroes, ranks, languages, links. links: false on the invite page,
// which keeps people on the consent form.
export function coachFacts(ctx, ref, cp, { links = true } = {}) {
  const heroes = cp.picks.filter((p) => p.kind === "hero");
  const rows = [
    pickedRoles(cp).length && ["Roles", allRoles(ref, cp) ? "All roles" : pickedRoles(cp).map((p) => roleChip(p.name))],
    heroes.length && ["Specializes in", heroes.map((p) => tok(slotFace(ref, p.id, "xs"), p.name))],
    rankRange(cp) && ["Ranks", rankRange(cp)],
    cp.languages && ["Languages", cp.languages],
    links && cp.links.length && ["Links", cp.links.map((l) => html`<a href="${l}" rel="noopener nofollow">${linkLabel(l)}</a>`)],
  ].filter(Boolean);
  return rows.length ? html`<dl class="facts">${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>` : "";
}

export const coachBio = (cp, cls = "bio") => (cp.bio ? html`<p class="${cls}">${cp.bio}</p>` : "");

// The profile's Coaching tab. Only the coach sees their own profile, so
// the side box with their students is always theirs.
export function coachingTab(ctx, ref, cp) {
  const empty = !cp.bio && !cp.picks.length && !cp.how.length && !rankRange(cp) && !cp.languages && !cp.links.length;
  return html`<div class="ch-cols"><div class="ch-main">
  ${empty ? html`<p class="muted">Nothing here yet. <a href="/settings/coaching#coach-profile">Add a bio, roles and ranks</a> so students know who they're accepting.</p>` : ""}
  ${coachBio(cp)}
  ${coachFacts(ctx, ref, cp)}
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
