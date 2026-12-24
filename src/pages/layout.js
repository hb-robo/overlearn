import { html, raw } from "../lib/html.js";
import { htmlResponse } from "../lib/http.js";
import { assetUrl } from "../assets.js";
import { ROLE_ICONS, STACK_ICONS, STATUS_ICONS } from "../icons.js";
import { SITE } from "../site.js";
import { fmtPlayed } from "../lib/time.js";
import { memberAt } from "../lib/member-at.js";
import { fallbackUsername } from "../lib/textcheck.js";
import { MARK_SVG, OG_IMAGES, SITE_DESCRIPTION } from "../brand.js";
import { BRAND_V } from "../brand-version.js";

// Games, goals, cues and check-ins live on the profile as tabs; the log
// opens from the Quick log button. Signed in, the profile link is the
// account chip at the right (icon + name), which also holds settings and
// log out. Signed out, Profile stays a plain tab and shows the example.
const PROFILE_PATHS = ["/profile", "/plan", "/games", "/goals", "/cues", "/checkins"]; // signed out
const NAV = [
  ["/", "Home"],
  ["/methods", "Methods"],
];
// Signed in, the bar reaches the pages used every day: the next game, the
// games and the practice plan. The profile itself is "My profile"
// in the account menu, with Methods beside it.
function signedInNav() {
  return [["/", "Play"], ["/games", "History"], ["/plan", "Plan", ["/goals", "/cues", "/sources"]]];
}
const BELL = '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 8a5 5 0 0 1 10 0c0 4 1.5 5.5 1.5 5.5h-13S5 12 5 8Z"/><path d="M8.2 16.5a2 2 0 0 0 3.6 0"/></svg>';
const CARET = '<svg viewBox="0 0 12 12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 4.5 6 7.5 9 4.5"/></svg>';

// The player's face for the header: the shown BattleTag's icon and name,
// else the first letter of the @handle.
function me(ctx) {
  const a = ctx.me;
  const handle = ctx.user?.username ?? fallbackUsername(ctx.user);
  const name = a?.name ?? handle;
  const pic = a?.profile?.avatar
    ? html`<img src="/media/accounts/${a.id}/avatar?v=${encodeURIComponent(a.fetched_at ?? "")}" alt="">`
    : html`<span>${name.slice(0, 1).toUpperCase()}</span>`;
  return { name, handle, tag: a ? `${a.name}#${a.number}` : null, pic };
}


const under = (path, href) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));

// The page shell from the sketch: a slim top bar, then the eyebrow + big
// uppercase title header, then the body.
// `share` sets the link preview: { title, description, image } where image
// is a key of OG_IMAGES. Anything left out falls back to the page title,
// the site description and the home image.
export function page(ctx, { title, eyebrow, crumb, heading, headingInBody = false, actions, body, status = 200, headers, bare = false, share = {} }) {
  const path = ctx.url.pathname;
  const owner = ctx.signedIn;
  // Coaches get their students page in the bar.
  const base = owner ? signedInNav() : NAV;
  const nav = ctx.user?.is_coach ? [...base, ["/coach", "Students"]] : base;
  const doc = html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title ? `${title} · Overlearn` : "Overlearn"}</title>
${headTags(ctx, title, share, status)}
<link rel="preload" href="/fonts/barlow-latin-400.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${assetUrl("/app.css")}">
<script src="${assetUrl("/app.js")}"></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<div class="wrap">
<div class="topbar">
  <a class="brand" href="/" aria-label="Overlearn">${raw(MARK_SVG)}<span aria-hidden="true">ver<b>learn</b></span></a>
  ${!bare && html`<nav class="topnav">${nav.map(([href, label, also = [], match]) => html`<a href="${href}"${(match ? match(path) : [href, ...also].some((h) => under(path, h))) ? html` class="on" aria-current="page"` : ""}>${label}</a>`)}
  ${owner ? accountNav(ctx, path) : html`<a href="/profile"${PROFILE_PATHS.some((h) => under(path, h)) ? html` class="on" aria-current="page"` : ""}>Profile</a>
  <a href="/login?next=${encodeURIComponent(path + ctx.url.search)}">Log in</a>`}</nav>`}
</div>
<main id="main" tabindex="-1">
${heading && html`<header class="head">
  <div>${crumb
    ? html`<nav class="crumb" aria-label="Back to">${crumb.map(([href, label], i) => html`${i ? " / " : ""}<a href="${href}">${label}</a>`)}</nav>`
    : eyebrow && html`<span class="eyebrow">${eyebrow}</span>`}${headingInBody ? "" : html`<h1>${heading}</h1>`}</div>
  ${actions && html`<div class="row">${actions}</div>`}
</header>`}
${body}
</main>
${footer()}
</div>
</body>
</html>`;
  return htmlResponse(doc, { status, headers });
}

const brandUrl = (path) => `${path}?v=${BRAND_V[path.slice(1)]}`;

// Pages search engines may list. Everything else is signed-in only, a form,
// or the made-up example profile.
// eslint-disable-next-line security/detect-unsafe-regex -- linear: no nested or overlapping quantifiers
const INDEXED = /^\/(?:methods|reference(?:\/[a-z]+)?)?$/;

// Favicons, then the link preview (Open Graph, read by Discord, Slack,
// iMessage, Facebook and LinkedIn; X reads the twitter: tags and falls back
// to og: for the rest). Image and page URLs must be absolute.
function headTags(ctx, title, share, status) {
  const origin = ctx.url.origin;
  const img = OG_IMAGES[share.image ?? "home"];
  const ogTitle = share.title ?? (title ? `${title} · Overlearn` : "Overlearn: Practice past correct.");
  const description = share.description ?? SITE_DESCRIPTION;
  const index = status === 200 && INDEXED.test(ctx.url.pathname) && !ctx.env?.APP_ORIGIN?.includes("staging");
  return html`<meta name="description" content="${description}">
${!index && html`<meta name="robots" content="noindex">
`}<link rel="canonical" href="${origin}${ctx.url.pathname}">
<link rel="alternate" type="application/atom+xml" title="Overlearn devlog" href="/devlog/feed.xml">
<link rel="icon" href="${brandUrl("/favicon.ico")}" sizes="32x32">
<link rel="icon" href="${brandUrl("/favicon.svg")}" type="image/svg+xml">
<link rel="apple-touch-icon" href="${brandUrl("/apple-touch-icon.png")}">
<link rel="manifest" href="/site.webmanifest">
<meta name="theme-color" content="#12161C">
<meta property="og:site_name" content="Overlearn">
<meta property="og:type" content="website">
<meta property="og:locale" content="en_US">
<meta property="og:url" content="${origin}${ctx.url.pathname}">
<meta property="og:title" content="${ogTitle}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${origin}${brandUrl(img.path)}">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${img.alt}">
<meta name="twitter:card" content="summary_large_image">`;
}

function footer() {
  const ext = (href, label) => html`<a href="${href}" rel="noopener">${label}</a>`;
  return html`<footer class="foot">
  <span>© ${new Date().getUTCFullYear()} ${SITE.owner}</span>
  <nav aria-label="Reference data"><span class="faint">Reference</span><a href="/reference/heroes">Heroes</a><a href="/reference/maps">Maps</a><a href="/reference/modes">Modes</a><a href="/reference/patches">Patches</a></nav>
  <nav aria-label="Site"><a href="/devlog">Devlog</a></nav>
  <nav aria-label="Links">${SITE.kofi ? ext(SITE.kofi, "Ko-fi") : html`<span class="faint" title="Coming soon">Ko-fi</span>`}${ext(SITE.github, "GitHub")}${ext(SITE.personal, "haydenbrown.dev")}</nav>
</footer>`;
}

export const errorBox = (errors) =>
  errors?.length ? html`<div class="error" role="alert" tabindex="-1" data-error>${errors.length === 1 ? errors[0] : html`<ul>${errors.map((e) => html`<li>${e}</li>`)}</ul>`}</div>` : "";

export function pct(correct, total) {
  return total ? Math.round((100 * correct) / total) : null;
}

// Correct/total with a thin bar and the target as a tick.
// after: shown after the percentage, before the bar (e.g. "over 5 games").
export function meter(correct, total, target, { after = "" } = {}) {
  const p = pct(correct, total);
  if (p == null) return html`<span class="faint">no counts</span>`;
  return html`<span class="num">${correct}/${total}</span> <span class="num ${target && p >= target ? "" : "muted"}">${p}%</span>${after}
<div class="meter"><i style="width:${p}%"></i>${target ? html`<b style="left:${target}%"></b>` : ""}</div>`;
}

// Role-colored hero name (tank shield / damage ring / support cross).
export const heroName = (ref, id) => {
  const role = (ref.roleOf.get(id) ?? "").toLowerCase();
  return html`<span class="role ${role}">${raw(ROLE_ICONS[role] ?? "")}${ref.name(id)}</span>`;
};

// Map banners and hero portraits, served by /media (src/data/ref-media.js).
// The portrait sits over the hero's initial, so a missing image (new hero,
// source down) still leaves something in the square.
const mediaUrl = (kind, slug) => `/media/${kind}/${slug}`;
// A portrait-sized square holding one letter: the stand-in when a hero or
// group has no art. The letter comes from CSS (data-i).
export const initialFace = (name, cls = "") => html`<span class="${cls ? `portrait ${cls}` : "portrait"}" data-i="${name.slice(0, 1)}" aria-hidden="true"></span>`;
// "Any hero": the three role icons in a portrait-sized square.
export const anyHeroFace = (cls = "") => html`<span class="portrait any-sq${cls ? ` ${cls}` : ""}" aria-hidden="true">${raw(ROLE_ICONS.tank + ROLE_ICONS.damage + ROLE_ICONS.support)}</span>`;
// One link in a tab bar; the current one is marked "on".
export const tabLink = (href, label, on, extra = "") => html`<a href="${href}"${on ? raw(' class="on" aria-current="true"') : ""}>${label}${extra}</a>`;
export function portrait(ref, id, cls = "") {
  const h = id && ref.byId.get(id);
  if (!h || !isHero(ref, id)) return "";
  // The initial comes from CSS (data-i), so it never leaks into text a
  // script reads off the element (chip labels, previews).
  return html`<span class="${cls ? `portrait ${cls}` : "portrait"}" data-i="${h.name.slice(0, 1)}" aria-hidden="true"><img src="${mediaUrl("heroes", h.slug)}" alt="" loading="lazy" decoding="async"></span>`;
}
const isHero = (ref, id) => (ref.heroIds ??= new Set(ref.heroes.map((h) => h.id))).has(id);
// The picture for a goal or cue slot: a hero's portrait, or a hero group's
// icon in the same square. The group icon shows the roles its full members
// cover (one role: one big icon, two: side by side, three: the Any hero
// trio), and hovering or focusing it lists every member, full members first,
// then partial ones (only_when). Only "any" gets nothing. This is the one
// place a group is drawn (guard test in test/app.test.js). tip: false for
// pickers and chips, where the picture sits inside a label or is cloned.
const ROLE_ORDER = ["tank", "damage", "support"];
function groupMembers(ref, groupId, at = new Date().toISOString()) {
  const ms = ref.members.filter((m) => m.group_id === groupId && memberAt(m, at) && isHero(ref, m.hero_id));
  const byName = (a, b) => (ref.name(a.hero_id) ?? "").localeCompare(ref.name(b.hero_id) ?? "");
  return { full: ms.filter((m) => !m.only_when).sort(byName), partial: ms.filter((m) => m.only_when).sort(byName) };
}
export function groupFace(ref, id, cls = "", { tip = true } = {}) {
  const g = ref.byId.get(id);
  if (!g || !ref.groups.some((x) => x.id === id)) return "";
  const { full, partial } = groupMembers(ref, id);
  const roles = ROLE_ORDER.filter((r) => full.some((m) => (ref.roleOf.get(m.hero_id) ?? "").toLowerCase() === r));
  if (!roles.length) {
    // No role information (new group, empty): the initial, like a hero.
    return initialFace(g.name, cls);
  }
  const member = (m) => html`<span class="gt-m${m.only_when ? " partial" : ""}">${portrait(ref, m.hero_id, "sm")}<span class="gt-n">${ref.name(m.hero_id)}</span>${m.only_when ? html`<small>${m.only_when}</small>` : ""}</span>`;
  const tipBody = tip && (full.length || partial.length)
    ? html`<span class="grp-tip" role="tooltip"><b>${g.name}</b>${full.length ? html`<span class="gt-l">Full members</span><span class="gt-g">${full.map(member)}</span>` : ""}${partial.length ? html`<span class="gt-l">Partial members <i>(only part of a game)</i></span><span class="gt-g">${partial.map(member)}</span>` : ""}</span>`
    : "";
  return html`<span class="portrait grp-sq n${roles.length}${tip ? " has-tip" : ""} ${cls}"${tip ? raw(' tabindex="0"') : raw(' aria-hidden="true"')}>${raw(roles.map((r) => ROLE_ICONS[r]).join(""))}${tipBody}</span>`;
}
export function slotFace(ref, id, cls = "", opts) {
  if (!id) return "";
  if (isHero(ref, id)) return portrait(ref, id, cls);
  return groupFace(ref, id, cls, opts);
}
// A small map tile: the map's art cropped to a strip. Sizes: default 40x22,
// lg 64x36 (next to the map field), xs 30x18 (inline and in chips).
export function mapThumb(ref, id, cls = "") {
  const m = id && ref.byId.get(id);
  return m?.mode_id ? html`<span class="${cls ? `mapthumb ${cls}` : "mapthumb"}" aria-hidden="true"><img src="${mediaUrl("maps", m.slug)}" alt="" loading="lazy" decoding="async"></span>` : "";
}
// A date in a table: the day, linked when href is given, over the weekday
// and time (src/lib/time.js fmtPlayed). Same cell in every table.
export const whenCell = (iso, tz, href = null, { time = true } = {}) => {
  const { day, time: t } = fmtPlayed(iso, tz);
  return html`<td class="when">${href ? html`<a href="${href}">${day}</a>` : html`<b>${day}</b>`}${time && iso ? html`<span>${t}</span>` : ""}</td>`;
};

// Picture then name, kept on one line: used inside sentences and tables.
export const tok = (pic, label) => html`<span class="tok">${pic}${label}</span>`;
// Portrait, then the role-colored name.
export const heroFace = (ref, id, cls = "") => html`<span class="hero-face">${portrait(ref, id, cls)}${heroName(ref, id)}</span>`;
// Game mode icon (Escort, Control...), drawn as a mask like role icons.
export function modeIcon(ref, id) {
  const m = id && ref.byId.get(id);
  return m && m.slug !== "stadium" ? html`<span class="mi" style="--mi: url('${mediaUrl("modes", m.slug)}')" aria-hidden="true"></span>` : "";
}
export function mapImage(ref, id) {
  const m = id && ref.byId.get(id);
  return m ? html`<img src="${mediaUrl("maps", m.slug)}" alt="" loading="lazy" decoding="async">` : "";
}

// Corner badge on a map banner: format (5v5 RQ, 6v6 OQ) and group size as a
// person/people icon with the number. Either may be missing.
const shortFormat = (name) => name.replace(/ role queue$/i, " RQ").replace(/ open queue$/i, " OQ");
export function mapBadge(formatName, stackSize) {
  const f = formatName ? shortFormat(formatName) : "";
  if (!f && !stackSize) return "";
  const n = stackSize ? html`<span class="fmt-n" title="${stackSize === 1 ? "Solo" : `Group of ${stackSize}`}">${raw(STACK_ICONS[stackSize > 1 ? "group" : "solo"])}${stackSize}</span>` : "";
  return html`<i class="fmt">${f}${n}</i>`;
}

// Small uppercase tags for the parts a hero played: ATT, DEF, OT,
// DOWNTOWN, R3.
const PART_ABBR = { Attack: "ATT", Defense: "DEF" };
export const partTag = (label) => (PART_ABBR[label] ?? label).toUpperCase();
export const partTags = (ref, parts = []) => parts.map((id) => html` <span class="ptag">${partTag(ref.name(id) ?? "?")}</span>`);

// Signed-in right side of the top bar. "chip": the account chip replaces the
// gear; its icon + name open the profile, the caret (or a mouse hover) opens
// the menu. "tab": the Profile tab carries the icon + name, gear unchanged.
// Pages that already carry their own "Log a game" button skip the header one.
const QUICK_LOG_HIDDEN = new Set(["/", "/games", "/log"]);

function accountNav(ctx, path) {
  const m = me(ctx);
  const mine = ctx.user?.username ? `/u/${ctx.user.username}` : "/profile";
  const onProfile = under(path.toLowerCase(), mine.toLowerCase());
  const items = html`<a href="/methods">Methods</a><a href="/settings">Settings</a>${ctx.user?.is_admin ? html`<a href="/admin/users">Users</a><a href="/admin/devlog">Devlog</a>` : ""}<hr><form method="post" action="/logout"><button>Log out</button></form>`;
  const unread = ctx.unread ?? 0;
  return html`<a class="notif-link${path === "/notifications" ? " on" : ""}" href="/notifications" aria-label="${unread > 0 ? `${unread} new notification${unread === 1 ? "" : "s"}` : "Notifications"}" title="Notifications">${raw(BELL)}${unread > 0 && html`<b>${unread}</b>`}</a>${QUICK_LOG_HIDDEN.has(path) ? "" : html`<a class="btn solid qlog" href="/log" aria-label="Log a game" title="Log a game"><span aria-hidden="true">+</span><span class="q-l"> Quick log</span></a>`}
  <div class="me-chip${onProfile ? " on" : ""}${path.startsWith("/settings") ? " set" : ""}">
    <a class="me-link" href="${mine}"${onProfile ? html` aria-current="page"` : ""}><span class="me-pic">${m.pic}</span><span class="me-name">${m.name}</span></a>
    <details class="gear"><summary aria-label="Account menu" title="Account menu">${raw(CARET)}</summary>
      <div class="menu"><div class="me-who"><b>${m.tag ?? m.name}</b><span>@${m.handle}</span></div><a href="${mine}">My profile</a>${items}</div>
    </details>
  </div>`;
}

// A game's status tag: icon and label. On phones the label is read out but
// not shown, and short (a count or date) shows beside the icon instead.
export const statusTag = (kind, cls, label, { short = null, title = label } = {}) =>
  html`<span class="tag st${cls ? ` ${cls}` : ""}" title="${title}">${raw(STATUS_ICONS[kind])}<span class="st-l">${label}</span>${short ? html`<span class="st-s" aria-hidden="true">${short}</span>` : ""}</span>`;
