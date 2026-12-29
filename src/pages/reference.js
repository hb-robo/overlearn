// The game's reference data, readable by anyone: heroes with their roles,
// maps with their modes and parts, modes and queue formats. These are the
// names the quick log and cues resolve against.
import { html, raw } from "../lib/html.js";
import { ROLE_ICONS } from "../icons.js";
import { mapImage, page, partTag, portrait, tabLink } from "./layout.js";
import { refImage } from "../data/ow/media.ts";
import { divisionBadgeUrl, emblemTiers } from "../data/social/game-accounts.js";

// Two tabs: Game data (the index, and every page under it: heroes, maps,
// modes, each fact table) and Patches.
const TABS = [
  ["/reference/facts", "Game data"],
  ["/reference/patches", "Patches"],
];
export const refTabs = (path) => tabs(path);
const tabs = (path) => html`<div class="tabs">${TABS.map(([href, label]) => tabLink(href, label, href === "/reference/patches" ? path.startsWith(href) : !path.startsWith("/reference/patches")))}</div>`;

const SAVED = { heroes: "Heroes saved.", maps: "Maps saved.", modes: "Modes and formats saved." };

// One frame for every /reference page, view or editor, so they read alike:
// tabs, then an intro line with the admin controls (Edit, Add...) on its
// right, then the content. Everyone sees the content; only admins get the
// controls and the "saved" notice. Edit pages pass editing: true and get the
// same tabs and intro with no controls (the form has its own buttons).
export function refPage(ctx, { title, editing = false, heading = editing ? `Edit ${title.toLowerCase()}` : title, intro = "", body, edit = null, actions = "", saved = "", status = 200, share = null, notice = "" }) {
  const admin = !!ctx.user?.is_admin;
  const controls = admin && !editing ? html`${actions}${edit ? html`<a class="btn sm" href="${edit}">Edit</a>` : ""}` : "";
  return page(ctx, {
    title: `${editing && heading === `Edit ${title.toLowerCase()}` ? "Edit " : ""}${title} · Reference`,
    heading,
    eyebrow: `${ctx.game?.name ?? ""} · reference`,
    body: html`${tabs(ctx.url.pathname)}${ctx.url.pathname !== "/reference/facts" && !ctx.url.pathname.startsWith("/reference/patches") ? html`<p class="small u-m0"><a href="/reference/facts">All game data</a></p>` : ""}${notice}${saved && admin ? html`<div class="notice ok" role="status">${saved}</div>` : ""}${intro || controls ? html`<div class="ref-bar">${intro ? html`<p class="sub">${intro}</p>` : html`<span></span>`}${controls ? html`<div class="ref-acts">${controls}</div>` : ""}</div>` : ""}${body}`,
    status,
    ...(share ? { share } : {}),
  });
}

const OVERFAST = html`<a href="https://github.com/TeKrop/overfast-api" rel="noopener">OverFast</a>`;
// Where a page's facts come from, shown under its intro (same split as Game data).
const credit = (text) => html`<p class="small muted u-m0">${text}</p>`;

function shell(ctx, title, body, intro, source = "") {
  const editHref = ["/reference/heroes", "/reference/maps", "/reference/modes"].find((h) => ctx.url.pathname === h);
  return refPage(ctx, {
    title,
    intro,
    body: html`${source ? credit(source) : ""}${body}`,
    edit: editHref ? `${editHref}/edit` : null,
    saved: SAVED[ctx.url.searchParams.get("saved")],
    share: { image: "reference", description: `${ctx.game?.name ?? "Game"} ${title.toLowerCase()} as Overlearn knows them: the names and nicknames the quick log and cues accept.` },
  });
}

export async function heroes(ctx) {
  const ref = await ctx.ref();
  const roles = ref.roles;
  const body = html`${roles.map((r) => {
    const list = ref.heroes.filter((h) => ref.roleOf.get(h.id) === r.name);
    const key = r.name.toLowerCase();
    return html`<section class="panel">
  <div class="panel-h"><h2 class="role ${key}">${raw(ROLE_ICONS[key] ?? "")}${r.name}</h2><span class="aside">${list.length}</span></div>
  <div class="tscroll"><table><thead><tr><th>Hero</th><th>Sub-role</th><th>Short name</th><th>Nicknames</th><th>Art key</th></tr></thead><tbody>${list.map((h) => html`<tr><td><span class="hero-face">${portrait(ref, h.id, "sm")}${h.name}</span></td><td class="small">${ref.subroleOf.get(h.id) ?? html`<span class="muted">none</span>`}</td><td class="tiny mono muted">${h.slug}</td><td class="tiny mono muted">${ref.aliasList(h).join(", ")}</td><td class="tiny mono muted">${h.art_key ?? "same"}</td></tr>`)}</tbody></table></div>
</section>`;
  })}
${groupsPanel(ref, ctx.user?.is_admin, { group: "Group saved.", archived: "Group archived." }[ctx.url.searchParams.get("saved")])}`;
  return shell(ctx, "Heroes", body, `${ref.heroes.length} heroes by role. Nicknames are what else the quick log accepts; initials and loose spelling match too. The art key is the name the art source uses, "same" when it is the short name.`,
    html`Heroes, roles, sub-roles and portraits come from ${OVERFAST}, checked every 3 hours; nicknames and hero groups are ours.`);
}

// Curated hero groups a cue or goal can scope to. Partial members (an
// ult, one ability, a perk) are listed after the rest with when they count.
function groupsPanel(ref, isAdmin, saved) {
  const groups = ref.groups.filter((g) => g.kind === "curated");
  if (!groups.length && !isAdmin) return "";
  const face = (id, when) => html`<span class="hero-face${when ? " partial" : ""}">${portrait(ref, id, "sm")}${ref.name(id)}${when ? html` <span class="muted">(${when})</span>` : ""}</span>`;
  const byName = (a, b) => ref.name(a.hero_id).localeCompare(ref.name(b.hero_id));
  return html`<section class="panel" id="groups">
  <div class="panel-h"><h2>Hero groups</h2><span class="aside">${groups.length}${isAdmin ? html` <a class="btn sm" href="/reference/heroes/groups/new">New group</a>` : ""}</span></div>
  ${saved && html`<div class="notice ok" role="status">${saved}</div>`}
  <table class="groups"><tbody>${groups.map((g) => {
    const ms = ref.members.filter((m) => m.group_id === g.id);
    const full = ms.filter((m) => !m.only_when).sort(byName);
    const part = ms.filter((m) => m.only_when).sort(byName);
    return html`<tr><th scope="row">${g.name}<div class="small muted">${full.length} hero${full.length === 1 ? "" : "es"}${part.length ? ` + ${part.length} partial` : ""}</div>${isAdmin ? html`<div><a class="small" href="/reference/heroes/groups/${g.id}/edit">Edit</a></div>` : ""}</th><td><div class="group-members">${full.map((m) => face(m.hero_id))}${part.map((m) => face(m.hero_id, m.only_when))}</div></td></tr>`;
  })}</tbody></table>
</section>
<p class="sub">A hero with a note in brackets is in the group only part of the time, like Kiriko during her ult. A cue scoped to the group still comes up in their games, and you grade it Didn't come up if the moment never happened.</p>`;
}

export async function maps(ctx) {
  const ref = await ctx.ref();
    const modes = ref.modes.filter((m) => ref.maps.some((x) => x.mode_id === m.id));
  const body = html`${modes.map((mode) => html`<section class="panel">
  <div class="panel-h"><h2>${mode.name}</h2><span class="aside">${mode.retired ? "not in the queue now · " : ""}${ref.maps.filter((x) => x.mode_id === mode.id).length} maps</span></div>
  <div class="tscroll"><table class="refmaps"><thead><tr><th>Map</th><th>Parts</th><th>Short name</th><th>Nicknames</th><th>Art key</th></tr></thead><tbody>${ref.maps
    .filter((x) => x.mode_id === mode.id)
    .map((m) => html`<tr><td><span class="map-face"><span class="thumb">${mapImage(ref, m.id)}</span>${m.name}</span></td><td>${ref.partsFor(m.id, false).filter((p) => !p.situation).map((p) => html`<span class="ptag">${partTag(p.label)}</span> `)}</td><td class="tiny mono muted">${m.slug}</td><td class="tiny mono muted">${ref.aliasList(m).join(", ")}</td><td class="tiny mono muted">${m.art_key ?? "same"}</td></tr>`)}</tbody></table></div>
</section>`)}
${roundsPanel(ref)}
${mapGroupsPanel(ref, ctx.user?.is_admin, { group: "Group saved.", archived: "Group archived." }[ctx.url.searchParams.get("saved")])}`;
  return shell(ctx, "Maps", body, `${ref.maps.length} maps in ${modes.length} modes. Parts are the sub-maps or points you can tag a hero with in the quick log and scope a cue to (Attack, Defense and OT are game-wide, offered on Escort and Hybrid maps). Stadium games use rounds R1 to R7 on any map instead.`,
    html`Maps, their modes and banners come from ${OVERFAST}, checked every 3 hours, including maps not played now. Parts, nicknames and map groups are ours.`);
}

// Stadium rounds are parts of every map, so the table above leaves them out;
// this line keeps the page's numbers whole.
function roundsPanel(ref) {
  const rounds = ref.parts.filter((p) => !p.situation && ref.isRound(p));
  if (!rounds.length) return "";
  const labels = [...new Set(rounds.map((p) => p.label))];
  return html`<section class="panel" id="rounds"><div class="panel-h"><h2>Stadium rounds</h2><span class="aside">${rounds.length}</span></div>
  <p class="small muted u-m0">${labels.map((l) => html`<span class="ptag">${partTag(l)}</span> `)} on ${new Set(rounds.map((p) => p.map_id)).size} maps, so ${rounds.length} rows; they are not listed per map above.</p></section>`;
}

// Map groups a cue can scope to: one per game mode (it follows the mode),
// plus any an admin made.
function mapGroupsPanel(ref, isAdmin, saved) {
  return html`<section class="panel" id="groups">
  <div class="panel-h"><h2>Map groups</h2><span class="aside">${ref.mapGroups.length}${isAdmin ? html` <a class="btn sm" href="/reference/maps/groups/new">New group</a>` : ""}</span></div>
  ${saved && isAdmin && html`<div class="notice ok" role="status">${saved}</div>`}
  <table class="groups"><tbody>${ref.mapGroups.map((g) => html`<tr><th scope="row">${g.name}<div class="small muted">${(ref.mapGroupMaps.get(g.id) ?? []).length} maps</div>${g.mode_id ? html`<div class="small muted">game mode</div>` : isAdmin ? html`<div><a class="small" href="/reference/maps/groups/${g.id}/edit">Edit</a></div>` : ""}</th><td><div class="group-members">${(ref.mapGroupMaps.get(g.id) ?? []).map((id) => html`<span class="map-face"><span class="thumb">${mapImage(ref, id)}</span>${ref.name(id)}</span>`)}</div></td></tr>`)}</tbody></table>
</section>
<p class="sub">A cue's map can be one map, a group, or several of either at once. A group counts every map in it.</p>`;
}

export async function modes(ctx) {
  const ref = await ctx.ref();
  const count = (id) => ref.maps.filter((m) => m.mode_id === id).length;
  const body = html`<section class="panel"><div class="panel-h"><h2>Modes</h2><span class="aside">${ref.modes.length}</span></div>
    <div class="tscroll"><table><thead><tr><th>Mode</th><th>Short name</th><th>Art key</th><th>Queue</th><th class="r">Maps</th></tr></thead><tbody>${ref.modes.map((m) => html`<tr><td><span class="map-face"><span class="thumb">${mapImage(ref, m.id)}</span>${m.name}</span></td><td class="tiny mono muted">${m.slug}</td><td class="tiny mono muted">${m.art_key ?? "same"}</td><td class="small">${m.retired ? "retired" : "in the queue"}</td><td class="r num muted">${count(m.id) ? count(m.id) : "any map"}</td></tr>`)}</tbody></table></div></section>
  <section class="panel" id="formats"><div class="panel-h"><h2>Queue formats</h2><span class="aside">${ref.formats.length}</span></div>
    <div class="tscroll"><table><thead><tr><th>Format</th><th>Short name</th><th class="r">Team size</th><th>Queue</th></tr></thead><tbody>${ref.formats.map((f) => html`<tr><td>${f.name}</td><td class="tiny mono muted">${f.slug}</td><td class="r num">${f.team_size ?? ""}</td><td class="small">${f.queue ?? "none"}</td></tr>`)}</tbody></table></div></section>`;
  return shell(ctx, "Modes and formats", body, "The game modes and queue formats the quick log and cues accept.",
    html`Modes and their icons come from ${OVERFAST}, including retired modes; queue formats are ours.`);
}

// /media/ranks/<rank_tier>: the emblem saved for a rank tier (src/data/social/game-accounts.js).
export async function rankEmblem(ctx) {
  const rank_tier = ctx.url.pathname.split("/")[3];
  return ladderImage(ctx, (await emblemTiers(ctx.db)).find((r) => r.rank_tier === rank_tier)?.icon_url);
}

// /media/divisions/<rank_division>: the numbered badge saved for a division, 1 to 5.
export async function divisionBadge(ctx) {
  return ladderImage(ctx, await divisionBadgeUrl(ctx.db, Number(ctx.url.pathname.split("/")[3])));
}

// Fetched from the stored URL only.
async function ladderImage(ctx, url) {
  let res = null;
  try {
    if (url) res = await (ctx.env.FETCH ?? fetch)(url, { cf: { cacheEverything: true, cacheTtl: 7 * 86400 }, signal: AbortSignal.timeout(8000) });
  } catch { /* upstream fetch failed: fall through to 404 */ }
  const type = res?.headers.get("content-type") ?? "";
  if (!res?.ok || !type.startsWith("image/")) return new Response("Not found", { status: 404, headers: { "cache-control": "public, max-age=3600" } });
  return new Response(res.body, { headers: { "content-type": type, "cache-control": "public, max-age=86400, stale-while-revalidate=604800", "x-content-type-options": "nosniff" } });
}

// /media/heroes/<slug>, /media/maps/<slug>, /media/roles/<role>: see src/data/ow/media.ts.
export async function image(ctx) {
  const [, , kind, slug] = ctx.url.pathname.split("/");
  const res = await refImage(ctx.env, await ctx.ref(), kind, slug);
  return res ?? new Response("Not found", { status: 404, headers: { "cache-control": "public, max-age=3600" } });
}
