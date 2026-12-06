// The game's reference data, readable by anyone: heroes with their roles,
// maps with their modes and parts, modes and queue formats. These are the
// names the quick log and cues resolve against.
import { html, raw } from "../lib/html.js";
import { ROLE_ICONS } from "../icons.js";
import { page, partTag } from "./layout.js";

const TABS = [
  ["/reference/heroes", "Heroes"],
  ["/reference/maps", "Maps"],
  ["/reference/modes", "Modes and formats"],
  ["/reference/patches", "Patches"],
];
export const refTabs = (path) => tabs(path);
const tabs = (path) => html`<div class="tabs">${TABS.map(([href, label]) => html`<a href="${href}"${path.startsWith(href) ? raw(' class="on"') : ""}>${label}</a>`)}</div>`;

function shell(ctx, title, body) {
  return page(ctx, {
    title: `${title} · Reference`,
    heading: title,
    eyebrow: `${ctx.game?.name ?? ""} · reference`,
    body: html`${tabs(ctx.url.pathname)}${body}`,
  });
}

export async function heroes(ctx) {
  const ref = await ctx.ref();
  const order = ctx.gameModule?.roles ?? [];
  const roles = ref.groups.filter((g) => g.kind === "role").sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  const alias = (slug) => ctx.gameModule?.aliases?.heroes?.[slug] ?? [];
  const body = html`<div class="grid3">${roles.map((r) => {
    const list = ref.heroes.filter((h) => ref.roleOf.get(h.id) === r.name);
    const key = r.name.toLowerCase();
    return html`<section class="panel">
  <div class="panel-h"><h2 class="role ${key}">${raw(ROLE_ICONS[key] ?? "")}${r.name}</h2><span class="aside">${list.length}</span></div>
  <table><tbody>${list.map((h) => html`<tr><td>${h.name}</td><td class="r tiny mono muted">${alias(h.slug).join(", ")}</td></tr>`)}</tbody></table>
</section>`;
  })}</div>
<p class="sub">The right column is shorthand the quick log also accepts. Initials and loose spelling match too.</p>`;
  return shell(ctx, "Heroes", body);
}

export async function maps(ctx) {
  const ref = await ctx.ref();
  const alias = (slug) => ctx.gameModule?.aliases?.maps?.[slug] ?? [];
  const modes = ref.modes.filter((m) => ref.maps.some((x) => x.mode_id === m.id));
  const body = html`${modes.map((mode) => html`<section class="panel">
  <div class="panel-h"><h2>${mode.name}</h2><span class="aside">${ref.maps.filter((x) => x.mode_id === mode.id).length} maps</span></div>
  <table><thead><tr><th>Map</th><th>Parts</th><th class="r">Shorthand</th></tr></thead><tbody>${ref.maps
    .filter((x) => x.mode_id === mode.id)
    .map((m) => html`<tr><td>${m.name}</td><td>${ref.partsFor(m.id, false).map((p) => html`<span class="ptag">${partTag(p.label)}</span> `)}</td><td class="r tiny mono muted">${alias(m.slug).join(", ")}</td></tr>`)}</tbody></table>
</section>`)}
<p class="sub">Parts are the sides or sub-maps you can tag a hero with in the quick log and scope a cue to. Stadium games use rounds R1 to R7 on any map instead.</p>`;
  return shell(ctx, "Maps", body);
}

export async function modes(ctx) {
  const ref = await ctx.ref();
  const count = (id) => ref.maps.filter((m) => m.mode_id === id).length;
  const body = html`<div class="grid2">
  <section class="panel"><div class="panel-h"><h2>Modes</h2></div>
    <table><tbody>${ref.modes.map((m) => html`<tr><td>${m.name}</td><td class="r num muted">${count(m.id) ? `${count(m.id)} maps` : "any map"}</td></tr>`)}</tbody></table></section>
  <section class="panel"><div class="panel-h"><h2>Queue formats</h2></div>
    <table><tbody>${ref.formats.map((f) => html`<tr><td>${f.name}</td></tr>`)}</tbody></table></section>
</div>`;
  return shell(ctx, "Modes and formats", body);
}
