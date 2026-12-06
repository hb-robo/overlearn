import { html } from "../lib/html.js";
import { readForm, redirect } from "../lib/http.js";
import { endSession, ownerUser, startSession } from "../lib/auth.js";
import { verifyPassword } from "../lib/password.js";
import { errorBox, page } from "./layout.js";

// Only same-site paths, so ?next= can't bounce a login to another site.
const safeNext = (n) => (n && n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\") ? n : "/log");

function loginPage(ctx, { error, next, status = 200 }) {
  const body = html`<div class="login panel box">
<div style="display:flex;flex-direction:column;gap:2px"><span class="eyebrow">Practice past correct.</span><h1 class="sm">Log in</h1></div>
${errorBox(error ? [error] : [])}
<form class="stack" method="post" action="/login">
  <input type="hidden" name="next" value="${next}">
  <label class="lbl">Password<input class="field" type="password" name="password" autocomplete="current-password" required autofocus></label>
  <button class="btn big">Log in</button>
</form></div>`;
  return page(ctx, { title: "Log in", body, status, bare: true });
}

export async function form(ctx) {
  if (ctx.signedIn) return redirect(safeNext(ctx.url.searchParams.get("next")));
  return loginPage(ctx, { next: safeNext(ctx.url.searchParams.get("next")) });
}

export async function submit(ctx) {
  const f = await readForm(ctx.request);
  const next = safeNext(f.get("next"));
  if (!ctx.env.OWNER_PASSWORD_HASH) {
    return loginPage(ctx, { error: "Login isn't set up: OWNER_PASSWORD_HASH is missing.", next, status: 503 });
  }
  const owner = await ownerUser(ctx.env);
  if (!owner) return loginPage(ctx, { error: "No owner account found. Set OWNER_EMAIL or import a user first.", next, status: 503 });
  if (!(await verifyPassword(f.get("password"), ctx.env.OWNER_PASSWORD_HASH.trim()))) {
    return loginPage(ctx, { error: "Wrong password.", next, status: 401 });
  }
  return redirect(next, { "set-cookie": await startSession(ctx.env, owner.id) });
}

export async function logout(ctx) {
  return redirect("/login", { "set-cookie": await endSession(ctx.request, ctx.env) });
}
