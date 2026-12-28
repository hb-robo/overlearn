// Sign up and sign in with a handle and a password (no email). The page is
// auth-page.js, shared with the email flow in login.js. With no email there
// is no reset, and the sign-up form says so.
import { readForm, redirect } from "../lib/http.js";
import { startSession } from "../lib/auth.js";
import { turnstileOk } from "../lib/email.js";
import { checkUsername } from "../lib/textcheck.js";
import { checkPassword, MAX_LEN } from "../lib/password.js";
import { createPasswordUser, handleTaken, passwordSignIn, signupBlocked } from "../data/social/password-login.js";
import { safeNext } from "./login.js";
import { authPage } from "./auth-page.js";

const ipOf = (ctx) => ctx.request.headers.get("cf-connecting-ip") || null;
const keep = (path, next) => (next && next !== "/" ? `${path}?next=${encodeURIComponent(next)}` : path);

const fail = (ctx, mode, next, username, errors, status = 400) => authPage(ctx, { mode, next, username, errors: { password: errors }, status });

export async function signupForm(ctx) {
  const next = safeNext(ctx.url.searchParams.get("next"));
  if (ctx.signedIn) return redirect(next);
  return authPage(ctx, { mode: "signup", next });
}

export async function signupSubmit(ctx) {
  const f = await readForm(ctx.request);
  const next = safeNext(f.get("next"));
  const raw = String(f.get("username") ?? "");
  const pw = String(f.get("password") ?? "");
  const bad = (errors, status = 400) => fail(ctx, "signup", next, raw, errors, status);
  const ip = ipOf(ctx);
  if (!(await turnstileOk(ctx.env, f.get("cf-turnstile-response"), ip))) return bad(["The bot check didn't pass. Try again."]);
  if (await signupBlocked(ctx.db, ip)) return bad(["Too many sign-ups from here in the last hour. Try again later."], 429);
  const errors = [];
  const name = checkUsername(raw);
  if (name.error) errors.push(name.error);
  else if (!name.value) errors.push("Pick a handle.");
  else if (await handleTaken(ctx.db, name.value)) errors.push("That handle is taken.");
  const weak = checkPassword(pw);
  if (weak) errors.push(weak);
  else if (pw !== String(f.get("password2") ?? "")) errors.push("The two passwords don't match.");
  if (errors.length) return bad(errors);
  const id = await createPasswordUser(ctx.db, { username: name.value, password: pw, ip, pilot: ctx.env.PILOT_SIGNUPS === "1" });
  const cookie = await startSession(ctx.env, id);
  return redirect(keep("/welcome", next), { "set-cookie": cookie });
}

// The login form lives on /login; this path only takes the POST.
export async function loginForm(ctx) {
  return redirect(keep("/login", safeNext(ctx.url.searchParams.get("next"))));
}

export async function loginSubmit(ctx) {
  const f = await readForm(ctx.request);
  const next = safeNext(f.get("next"));
  const username = String(f.get("username") ?? "").trim().replace(/^@/, "").slice(0, 20);
  const ip = ipOf(ctx);
  const bad = (error, status = 400) => fail(ctx, "login", next, username, [error], status);
  if (!(await turnstileOk(ctx.env, f.get("cf-turnstile-response"), ip))) return bad("The bot check didn't pass. Try again.");
  const r = await passwordSignIn(ctx.db, username, String(f.get("password") ?? "").slice(0, MAX_LEN), ip);
  if (r.error) return bad(r.error, r.status);
  const cookie = await startSession(ctx.env, r.user.id);
  return redirect(r.user.setup_at ? next : keep("/welcome", next), { "set-cookie": cookie });
}
