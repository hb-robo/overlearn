// Sign up and sign in without an email: a handle and a password. The email
// flow in login.js stays the default; these are linked from it. With no
// email there is no reset, and the pages say so.
import { html } from "../lib/html.js";
import { readForm, redirect } from "../lib/http.js";
import { startSession } from "../lib/auth.js";
import { turnstileOk } from "../lib/email.js";
import { checkUsername } from "../lib/textcheck.js";
import { checkPassword, MAX_LEN, MIN_LEN } from "../lib/password.js";
import { createPasswordUser, handleTaken, passwordSignIn, signupBlocked } from "../data/password-login.js";
import { safeNext } from "./login.js";
import { errorBox, page } from "./layout.js";

const ipOf = (ctx) => ctx.request.headers.get("cf-connecting-ip") || null;
const keep = (path, next) => (next && next !== "/" ? `${path}?next=${encodeURIComponent(next)}` : path);

function shell(ctx, { title, lead, aside, form, status = 200 }) {
  const body = html`<div class="signin">
  <div class="signin-text"><h1>${title}</h1>${lead}<div class="signin-aside">${aside}</div></div>
  <div class="signin-form panel box">${form}</div>
</div>`;
  return page(ctx, { title, body, status });
}

const turnstile = (ctx) => {
  const site = ctx.env.TURNSTILE_SITE_KEY;
  return site && html`<div class="cf-turnstile" data-sitekey="${site}" data-theme="dark" data-size="flexible"></div><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`;
};

function signupPage(ctx, { next, username = "", errors = [], status = 200 }) {
  return shell(ctx, {
    title: "Sign up without an email",
    status,
    lead: html`<p class="sub lg">Pick a handle and a password. We never ask for an email, and nothing is ever sent to you.</p>`,
    aside: html`<p><b>No email means no reset.</b> If you forget the password, nobody can get you back in, so use a password manager or write it down. You can download your data any time from Settings.</p>
<p>Rather use email? <a href="${keep("/login", next)}">Sign up with an email code</a>.</p>`,
    form: html`${errorBox(errors)}
<form class="signin-fields" method="post" action="/signup">
  <input type="hidden" name="next" value="${next}">
  <label class="lbl">Handle<span class="row"><span class="mono muted">@</span><input class="field mono" name="username" value="${username}" maxlength="20" autocomplete="username" spellcheck="false" required autofocus></span>
    <span class="small faint">3 to 20 lowercase letters, numbers or _. Others see it on your profile.</span></label>
  <label class="lbl">Password<input class="field" type="password" name="password" autocomplete="new-password" minlength="${MIN_LEN}" maxlength="${MAX_LEN}" required>
    <span class="small faint">At least ${MIN_LEN} characters.</span></label>
  <label class="lbl">Password again<input class="field" type="password" name="password2" autocomplete="new-password" minlength="${MIN_LEN}" maxlength="${MAX_LEN}" required></label>
  ${turnstile(ctx)}
  <button class="btn big">Create account</button>
</form>`,
  });
}

export async function signupForm(ctx) {
  const next = safeNext(ctx.url.searchParams.get("next"));
  if (ctx.signedIn) return redirect(next);
  return signupPage(ctx, { next });
}

export async function signupSubmit(ctx) {
  const f = await readForm(ctx.request);
  const next = safeNext(f.get("next"));
  const raw = String(f.get("username") ?? "");
  const pw = String(f.get("password") ?? "");
  const fail = (errors, status = 400) => signupPage(ctx, { next, username: raw, errors, status });
  const ip = ipOf(ctx);
  if (!(await turnstileOk(ctx.env, f.get("cf-turnstile-response"), ip))) return fail(["The bot check didn't pass. Try again."]);
  if (await signupBlocked(ctx.db, ip)) return fail(["Too many sign-ups from here in the last hour. Try again later."], 429);
  const errors = [];
  const name = checkUsername(raw);
  if (name.error) errors.push(name.error);
  else if (!name.value) errors.push("Pick a handle.");
  else if (await handleTaken(ctx.db, name.value)) errors.push("That handle is taken.");
  const bad = checkPassword(pw);
  if (bad) errors.push(bad);
  else if (pw !== String(f.get("password2") ?? "")) errors.push("The two passwords don't match.");
  if (errors.length) return fail(errors);
  const id = await createPasswordUser(ctx.db, { username: name.value, password: pw, ip, pilot: ctx.env.PILOT_SIGNUPS === "1" });
  const cookie = await startSession(ctx.env, id);
  return redirect(keep("/welcome", next), { "set-cookie": cookie });
}

function loginPage(ctx, { next, username = "", errors = [], status = 200 }) {
  return shell(ctx, {
    title: "Log in with a handle",
    status,
    lead: html`<p class="sub lg">For accounts made without an email.</p>`,
    aside: html`<p>Signed up with an email? <a href="${keep("/login", next)}">Log in with a code</a>. New here and don't want to give an email? <a href="${keep("/signup", next)}">Sign up with a handle</a>.</p>`,
    form: html`${errorBox(errors)}
<form class="signin-fields" method="post" action="/login/handle">
  <input type="hidden" name="next" value="${next}">
  <label class="lbl">Handle<span class="row"><span class="mono muted">@</span><input class="field mono" name="username" value="${username}" maxlength="20" autocomplete="username" spellcheck="false" required autofocus></span></label>
  <label class="lbl">Password<input class="field" type="password" name="password" autocomplete="current-password" maxlength="${MAX_LEN}" required></label>
  ${turnstile(ctx)}
  <button class="btn big">Log in</button>
</form>`,
  });
}

export async function loginForm(ctx) {
  const next = safeNext(ctx.url.searchParams.get("next"));
  if (ctx.signedIn) return redirect(next);
  return loginPage(ctx, { next });
}

export async function loginSubmit(ctx) {
  const f = await readForm(ctx.request);
  const next = safeNext(f.get("next"));
  const username = String(f.get("username") ?? "").trim().replace(/^@/, "").slice(0, 20);
  const ip = ipOf(ctx);
  const fail = (error, status = 400) => loginPage(ctx, { next, username, errors: [error], status });
  if (!(await turnstileOk(ctx.env, f.get("cf-turnstile-response"), ip))) return fail("The bot check didn't pass. Try again.");
  const r = await passwordSignIn(ctx.db, username, String(f.get("password") ?? "").slice(0, MAX_LEN), ip);
  if (r.error) return fail(r.error, r.status);
  const cookie = await startSession(ctx.env, r.user.id);
  return redirect(r.user.setup_at ? next : keep("/welcome", next), { "set-cookie": cookie });
}
