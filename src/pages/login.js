// Sign in with an emailed code (src/data/login-codes.js). One form for
// both: a new email gets an account when its code is used, then picks a
// handle on /welcome. The email also carries a link; opening it shows a
// button rather than signing in on GET, so mail scanners that prefetch
// links can't use it up.
//
// /login/password keeps the old single-owner password (OWNER_PASSWORD_HASH)
// while email sending is being set up; it disappears when that secret is
// removed.
import { html } from "../lib/html.js";
import { readForm, redirect } from "../lib/http.js";
import { endSession, ownerUser, startSession } from "../lib/auth.js";
import { verifyPassword } from "../lib/password.js";
import { EmailError, sendEmail, turnstileOk } from "../lib/email.js";
import { CODE_TTL_MS, createCode, looksLikeEmail, normalEmail, useCode, userForEmail, useToken, waitFor } from "../data/login-codes.js";
import { errorBox, page } from "./layout.js";

// Only same-site paths, so ?next= can't bounce a login to another site.
export const safeNext = (n) => (n && n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\") ? n : "/");
const ipOf = (ctx) => ctx.request.headers.get("cf-connecting-ip") || null;
const withNext = (path, next) => (next && next !== "/" ? `${path}${path.includes("?") ? "&" : "?"}next=${encodeURIComponent(next)}` : path);

function shell(ctx, { title, lead, aside, form, status = 200 }) {
  const body = html`<div class="signin">
  <div class="signin-text">
    <h1>${title}</h1>
    ${lead}
    ${aside && html`<div class="signin-aside">${aside}</div>`}
  </div>
  <div class="signin-form panel box">${form}</div>
</div>`;
  return page(ctx, { title, body, status });
}

function emailPage(ctx, { error, next, email = "", status = 200 }) {
  const site = ctx.env.TURNSTILE_SITE_KEY;
  return shell(ctx, {
    title: "Log in or start practicing",
    status,
    lead: html`<p class="sub lg">One form for both. Type your email and we send a 6-digit code. If the email is new, the code creates your account. There is no password to forget or leak.</p>`,
    aside: html`<p>Free for players. <a href="/methods">Methods</a> shows how the loop works first.</p>`,
    form: html`${errorBox(error ? [error] : [])}
<form class="signin-fields" method="post" action="/login">
  <input type="hidden" name="next" value="${next}">
  <label class="lbl">Email<input class="field" type="email" name="email" value="${email}" autocomplete="email" required autofocus maxlength="254"></label>
  ${site && html`<div class="cf-turnstile" data-sitekey="${site}" data-theme="dark" data-size="flexible"></div><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`}
  <button class="btn big">Email me a code</button>
  <p class="small faint">We only email you sign-in codes and things you turn on.</p>
  ${ctx.env.OWNER_PASSWORD_HASH && html`<p class="small faint"><a class="faint" href="${withNext("/login/password", next)}">Owner password</a></p>`}
</form>`,
  });
}

export async function form(ctx) {
  const next = safeNext(ctx.url.searchParams.get("next"));
  if (ctx.signedIn) return redirect(next);
  return emailPage(ctx, { next });
}

export async function submit(ctx) {
  const f = await readForm(ctx.request);
  const next = safeNext(f.get("next"));
  const email = normalEmail(f.get("email"));
  if (!looksLikeEmail(email)) return emailPage(ctx, { error: "That doesn't look like an email address.", next, email, status: 400 });
  const ip = ipOf(ctx);
  if (!(await turnstileOk(ctx.env, f.get("cf-turnstile-response"), ip))) {
    return emailPage(ctx, { error: "The bot check didn't pass. Try again.", next, email, status: 400 });
  }
  const wait = await waitFor(ctx.db, email, ip);
  if (wait) {
    const when = wait < 90 ? `${wait} seconds` : `${Math.ceil(wait / 60)} minutes`;
    return emailPage(ctx, { error: `A code was just sent. You can ask for another in ${when}.`, next, email, status: 429 });
  }
  const { id, code, token } = await createCode(ctx.db, email, ip);
  const origin = ctx.env.APP_ORIGIN || ctx.url.origin;
  const link = `${origin}/login/verify?t=${encodeURIComponent(token)}${next !== "/" ? `&next=${encodeURIComponent(next)}` : ""}`;
  const pretty = `${code.slice(0, 3)} ${code.slice(3)}`;
  const minutes = CODE_TTL_MS / 60000;
  try {
    await sendEmail(ctx.env, {
      to: email,
      subject: `${pretty} is your Overlearn code`,
      text: `Your Overlearn code is ${pretty}. It works for ${minutes} minutes.\n\nOr open this link on the device you want to sign in on:\n${link}\n\nIf you didn't ask for this, ignore it. Nothing happens without the code.`,
      html: `<p>Your Overlearn code is</p><p style="font:600 28px monospace;letter-spacing:.2em">${pretty}</p><p>It works for ${minutes} minutes. Or <a href="${link}">sign in with this link</a> on the device you want to use.</p><p style="color:#666">If you didn't ask for this, ignore it. Nothing happens without the code.</p>`,
    });
  } catch (e) {
    if (!(e instanceof EmailError)) throw e;
    // Don't count a send that never left against the limits.
    await ctx.db.prepare("DELETE FROM login_codes WHERE id = ?").bind(id).run();
    return emailPage(ctx, { error: e.message, next, email, status: 503 });
  }
  return redirect(withNext(`/login/code?c=${id}`, next));
}

function codePage(ctx, { id, email, next, error, status = 200 }) {
  return shell(ctx, {
    title: "Check your email",
    status,
    lead: html`<p class="sub lg">We sent a 6-digit code to <b>${email}</b>. It works for ${CODE_TTL_MS / 60000} minutes. The email also has a link, so on your phone you can tap it instead of typing.</p>`,
    aside: html`<p>Nothing there? Look in spam, or <a href="${withNext("/login", next)}">send a new code</a>.</p>`,
    form: html`${errorBox(error ? [error] : [])}
<form class="signin-fields" method="post" action="/login/code">
  <input type="hidden" name="c" value="${id}">
  <input type="hidden" name="next" value="${next}">
  <label class="lbl">Code<input class="field code-input" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required autofocus></label>
  <button class="btn big">Continue</button>
</form>`,
  });
}

export async function codeForm(ctx) {
  const next = safeNext(ctx.url.searchParams.get("next"));
  const id = ctx.url.searchParams.get("c") ?? "";
  const row = await ctx.db.prepare("SELECT email FROM login_codes WHERE id = ?").bind(id).first();
  if (!row) return redirect(withNext("/login", next));
  return codePage(ctx, { id, email: row.email, next });
}

export async function codeSubmit(ctx) {
  const f = await readForm(ctx.request);
  const next = safeNext(f.get("next"));
  const id = String(f.get("c") ?? "");
  const r = await useCode(ctx.db, id, f.get("code"));
  if (r.error) {
    const row = await ctx.db.prepare("SELECT email FROM login_codes WHERE id = ?").bind(id).first();
    if (!row) return redirect(withNext("/login", next));
    return codePage(ctx, { id, email: row.email, next, error: r.error, status: 400 });
  }
  return signIn(ctx, r.email, next);
}

export async function linkForm(ctx) {
  const next = safeNext(ctx.url.searchParams.get("next"));
  const t = ctx.url.searchParams.get("t") ?? "";
  return shell(ctx, {
    title: "Sign in to Overlearn",
    lead: html`<p class="sub lg">One tap to finish signing in on this device.</p>`,
    form: html`<form class="signin-fields" method="post" action="/login/verify">
  <input type="hidden" name="t" value="${t}">
  <input type="hidden" name="next" value="${next}">
  <button class="btn big">Sign in</button>
</form>`,
  });
}

export async function linkSubmit(ctx) {
  const f = await readForm(ctx.request);
  const next = safeNext(f.get("next"));
  const r = await useToken(ctx.db, f.get("t"));
  if (r.error) return emailPage(ctx, { error: r.error, next, status: 400 });
  return signIn(ctx, r.email, next);
}

async function signIn(ctx, email, next) {
  const user = await userForEmail(ctx.db, email);
  const cookie = await startSession(ctx.env, user.id);
  return redirect(user.setup_at ? next : withNext("/welcome", next), { "set-cookie": cookie });
}

// The single-owner password, kept until email sending works everywhere.
function passwordPage(ctx, { error, next, status = 200 }) {
  return shell(ctx, {
    title: "Owner password",
    status,
    lead: html`<p class="sub lg">The old single-owner login. It goes away once email codes work on this server.</p>`,
    form: html`${errorBox(error ? [error] : [])}
<form class="signin-fields" method="post" action="/login/password">
  <input type="hidden" name="next" value="${next}">
  <label class="lbl">Password<input class="field" type="password" name="password" autocomplete="current-password" required autofocus></label>
  <button class="btn big">Log in</button>
</form>`,
  });
}

export async function passwordForm(ctx) {
  const next = safeNext(ctx.url.searchParams.get("next"));
  if (!ctx.env.OWNER_PASSWORD_HASH) return redirect(withNext("/login", next));
  if (ctx.signedIn) return redirect(next);
  return passwordPage(ctx, { next });
}

export async function passwordSubmit(ctx) {
  const f = await readForm(ctx.request);
  const next = safeNext(f.get("next"));
  if (!ctx.env.OWNER_PASSWORD_HASH) return redirect(withNext("/login", next));
  const owner = await ownerUser(ctx.env);
  if (!owner) return passwordPage(ctx, { error: "No owner account found. Set OWNER_EMAIL.", next, status: 503 });
  if (!(await verifyPassword(f.get("password"), ctx.env.OWNER_PASSWORD_HASH.trim()))) {
    return passwordPage(ctx, { error: "Wrong password.", next, status: 401 });
  }
  return redirect(next, { "set-cookie": await startSession(ctx.env, owner.id) });
}

export async function logout(ctx) {
  return redirect("/", { "set-cookie": await endSession(ctx.request, ctx.env) });
}
