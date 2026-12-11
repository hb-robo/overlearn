// The one sign-in page: a Log in / Sign up toggle, and under each both ways
// in, an emailed code or a handle and password. /login and /signup render it;
// the forms post to /login (email), /login/handle and /signup (password).
import { html } from "../lib/html.js";
import { MAX_LEN, MIN_LEN } from "../lib/password.js";
import { errorBox, page } from "./layout.js";

const withNext = (path, next) => (next && next !== "/" ? `${path}?next=${encodeURIComponent(next)}` : path);

const turnstile = (ctx) => {
  const site = ctx.env.TURNSTILE_SITE_KEY;
  return site && html`<div class="cf-turnstile" data-sitekey="${site}" data-theme="dark" data-size="flexible"></div><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`;
};

// mode: "login" | "signup". errors: { email, password } (each a string or
// list). Only the form that failed gets its error and typed values back.
export function authPage(ctx, { mode, next, email = "", username = "", errors = {}, status = 200, share }) {
  const login = mode === "login";
  const list = (e) => errorBox(e ? [].concat(e) : []);
  const body = html`<div class="signin">
  <div class="signin-text">
    <h1>${login ? "Log in" : "Sign up"}</h1>
    <div class="seg" role="group" aria-label="Log in or sign up">
      <a href="${withNext("/login", next)}"${login ? html` aria-current="page"` : ""}>Log in</a>
      <a href="${withNext("/signup", next)}"${login ? "" : html` aria-current="page"`}>Sign up</a>
    </div>
    <div class="signin-aside"><p><a href="/methods">Methods</a> shows how the loop works.</p></div>
  </div>
  <div class="signin-form panel box">
    ${list(errors.email)}
    <form class="signin-fields" method="post" action="/login">
      <input type="hidden" name="next" value="${next}">
      <input type="hidden" name="mode" value="${mode}">
      <label class="lbl">Email<input class="field" type="email" name="email" value="${email}" autocomplete="email" required maxlength="254"></label>
      ${turnstile(ctx)}
      <button class="btn big">Email me a code</button>
    </form>
    <p class="small faint" style="margin:16px 0">or</p>
    ${list(errors.password)}
    <form class="signin-fields" method="post" action="${login ? "/login/handle" : "/signup"}">
      <input type="hidden" name="next" value="${next}">
      <label class="lbl">Handle<span class="row"><span class="mono muted">@</span><input class="field mono" name="username" value="${username}" maxlength="20" autocomplete="username" spellcheck="false" required></span></label>
      <label class="lbl">Password<input class="field" type="password" name="password" autocomplete="${login ? "current-password" : "new-password"}" ${login ? "" : html`minlength="${MIN_LEN}" `}maxlength="${MAX_LEN}" required></label>
      ${login ? "" : html`<label class="lbl">Password again<input class="field" type="password" name="password2" autocomplete="new-password" minlength="${MIN_LEN}" maxlength="${MAX_LEN}" required></label>`}
      ${turnstile(ctx)}
      <button class="btn big">${login ? "Log in" : "Sign up"}</button>
      ${login ? "" : html`<p class="small faint">Without an email, a lost password can't be reset.</p>`}
    </form>
  </div>
</div>`;
  return page(ctx, { title: login ? "Log in" : "Sign up", body, status, share });
}
