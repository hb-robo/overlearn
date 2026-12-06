import { html, raw } from "../lib/html.js";
import { htmlResponse } from "../lib/http.js";
import { assetUrl } from "../assets.js";
import { ROLE_ICONS } from "../icons.js";
import { SITE } from "../site.js";

// Games, goals, cues and check-ins live on the profile as tabs; the log
// opens from the Quick log button; settings and log out sit behind the gear.
const NAV = [
  ["/", "Home"],
  ["/methods", "Methods"],
  ["/profile", "Profile", ["/games", "/goals", "/cues", "/checkins"]],
];

const GEAR = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.6 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';

const under = (path, href) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));

const FONTS = "https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600&family=Barlow+Semi+Condensed:wght@600;700&family=IBM+Plex+Mono:wght@400;500&display=swap";

// The page shell from the sketch: a slim top bar, then the eyebrow + big
// uppercase title header, then the body.
export function page(ctx, { title, eyebrow, crumb, heading, actions, body, status = 200, headers, bare = false }) {
  const path = ctx.url.pathname;
  const owner = ctx.signedIn;
  const profileOpen = owner || ctx.env?.PUBLIC_BROWSE === "1";
  const nav = NAV.filter(([href]) => href !== "/profile" || profileOpen);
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
  ${!bare && html`<nav class="topnav">${nav.map(([href, label, also = []]) => html`<a href="${href}"${[href, ...also].some((h) => under(path, h)) ? html` class="on" aria-current="page"` : ""}>${label}</a>`)}
  ${owner
    ? html`<a class="btn solid qlog" href="/log">+ Quick log</a>
  <details class="gear${path === "/settings" ? " on" : ""}"><summary aria-label="Settings and log out" title="Settings and log out">${raw(GEAR)}</summary>
    <div class="menu"><a href="/settings">Settings</a><hr><form method="post" action="/logout"><button>Log out</button></form></div>
  </details>`
    : html`<a href="/login?next=${encodeURIComponent(path + ctx.url.search)}">Log in</a>`}</nav>`}
</div>
${heading && html`<header class="head">
  <div>${crumb
    ? html`<nav class="crumb eyebrow" aria-label="Back to">${crumb.map(([href, label], i) => html`${i ? " / " : ""}<a href="${href}">${label}</a>`)}</nav>`
    : eyebrow !== false && html`<span class="eyebrow">${eyebrow ?? (game ? `${game} · practice log` : "practice log")}</span>`}<h1>${heading}</h1></div>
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
