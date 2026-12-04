import { html } from "../lib/html.js";
import { htmlResponse } from "../lib/http.js";

const NAV = [
  ["/games", "Games"],
  ["/goals", "Goals"],
  ["/cues", "Cues"],
  ["/checkins", "Check-ins"],
];

export function page(ctx, { title, body, status = 200, headers }) {
  const path = ctx.url.pathname;
  const nav = NAV.filter(([href]) => href !== "/checkins" || ctx.signedIn);
  const doc = html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title ? `${title} · Overlearn` : "Overlearn"}</title>
<link rel="stylesheet" href="/app.css">
</head>
<body>
<header class="top">
  <a class="brand" href="/">Over<b>learn</b></a>
  <nav class="main">${nav.map(([href, label]) => html`<a href="${href}"${path.startsWith(href) ? html` class="on"` : ""}>${label}</a>`)}</nav>
  <div class="who">${
    ctx.signedIn
      ? html`<span>${ctx.user.display_name}</span><form method="post" action="/logout"><button class="link">Log out</button></form>`
      : html`<a href="/login?next=${encodeURIComponent(path + ctx.url.search)}">Log in</a>`
  }</div>
</header>
<main>${body}</main>
</body>
</html>`;
  return htmlResponse(doc, { status, headers });
}

export const errorBox = (errors) =>
  errors?.length ? html`<div class="error">${errors.length === 1 ? errors[0] : html`<ul>${errors.map((e) => html`<li>${e}</li>`)}</ul>`}</div>` : "";

export function pct(correct, total) {
  return total ? Math.round((100 * correct) / total) : null;
}

// Correct/total with a thin bar and the target as a tick.
export function meter(correct, total, target) {
  const p = pct(correct, total);
  if (p == null) return html`<span class="faint">no counts</span>`;
  return html`<span class="num">${correct}/${total}</span> <span class="pct ${target && p >= target ? "" : "muted"}">${p}%</span>
<div class="meter"><i style="width:${p}%"></i>${target ? html`<b style="left:${target}%"></b>` : ""}</div>`;
}
