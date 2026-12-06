import { html, raw } from "../lib/html.js";
import { htmlResponse } from "../lib/http.js";
import { assetUrl } from "../assets.js";
import { ROLE_ICONS } from "../icons.js";
import { SITE } from "../site.js";

const NAV = [
  ["/log", "Log"],
  ["/games", "Games"],
  ["/goals", "Goals"],
  ["/cues", "Cues"],
  ["/checkins", "Check-ins"],
  ["/methods", "Methods"],
];

const FONTS = "https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600&family=Barlow+Semi+Condensed:wght@600;700&family=IBM+Plex+Mono:wght@400;500&display=swap";

// The page shell from the sketch: a slim top bar, then the eyebrow + big
// uppercase title header, then the body.
export function page(ctx, { title, eyebrow, heading, actions, body, status = 200, headers, bare = false }) {
  const path = ctx.url.pathname;
  const owner = ctx.signedIn;
  const nav = NAV.filter(([href]) => (owner || (href !== "/log" && href !== "/checkins")) && (href !== "/checkins" || ctx.user?.track_checkins !== 0));
  const game = ctx.game?.name ?? "";
  const doc = html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title ? `${title} · Overlearn` : "Overlearn"}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="${FONTS}">
<link rel="stylesheet" href="${assetUrl("/app.css")}">
<script src="${assetUrl("/app.js")}"></script>
</head>
<body>
<div class="wrap">
<div class="topbar">
  <a class="brand" href="/">Over<b>learn</b></a>
  ${!bare && html`<nav class="topnav">${nav.map(([href, label]) => html`<a href="${href}"${path === href || path.startsWith(href + "/") ? html` class="on"` : ""}>${label}</a>`)}
  ${owner
    ? html`<form method="post" action="/logout"><button>Log out</button></form>`
    : html`<a href="/login?next=${encodeURIComponent(path + ctx.url.search)}">Log in</a>`}</nav>`}
</div>
${heading && html`<header class="head">
  <div>${eyebrow !== false && html`<span class="eyebrow">${eyebrow ?? (game ? `${game} · practice log` : "practice log")}</span>`}<h1>${heading}</h1></div>
  ${actions && html`<div class="row">${actions}</div>`}
</header>`}
${body}
${footer()}
</div>
</body>
</html>`;
  return htmlResponse(doc, { status, headers });
}

function footer() {
  const ext = (href, label) => html`<a href="${href}" rel="noopener">${label}</a>`;
  return html`<footer class="foot">
  <span>© ${new Date().getUTCFullYear()} ${SITE.owner}</span>
  <nav aria-label="Reference data"><span class="faint">Reference</span><a href="/reference/heroes">Heroes</a><a href="/reference/maps">Maps</a><a href="/reference/modes">Modes</a></nav>
  <nav aria-label="Links">${SITE.kofi ? ext(SITE.kofi, "Ko-fi") : html`<span class="faint" title="Coming soon">Ko-fi</span>`}${ext(SITE.github, "GitHub")}${ext(SITE.personal, "haydenbrown.dev")}</nav>
</footer>`;
}

export const errorBox = (errors) =>
  errors?.length ? html`<div class="error" role="alert">${errors.length === 1 ? errors[0] : html`<ul>${errors.map((e) => html`<li>${e}</li>`)}</ul>`}</div>` : "";

export function pct(correct, total) {
  return total ? Math.round((100 * correct) / total) : null;
}

// Correct/total with a thin bar and the target as a tick.
export function meter(correct, total, target) {
  const p = pct(correct, total);
  if (p == null) return html`<span class="faint">no counts</span>`;
  return html`<span class="num">${correct}/${total}</span> <span class="num ${target && p >= target ? "" : "muted"}">${p}%</span>
<div class="meter"><i style="width:${p}%"></i>${target ? html`<b style="left:${target}%"></b>` : ""}</div>`;
}

// Role-colored hero name (tank shield / damage ring / support cross).
export const heroName = (ref, id) => {
  const role = (ref.roleOf.get(id) ?? "").toLowerCase();
  return html`<span class="role ${role}">${raw(ROLE_ICONS[role] ?? "")}${ref.name(id)}</span>`;
};

// Small uppercase tags for the parts a hero played: ATT, DEF, OT,
// DOWNTOWN, R3.
const PART_ABBR = { Attack: "ATT", Defense: "DEF" };
export const partTag = (label) => (PART_ABBR[label] ?? label).toUpperCase();
export const partTags = (ref, parts = []) => parts.map((id) => html` <span class="ptag">${partTag(ref.name(id) ?? "?")}</span>`);
