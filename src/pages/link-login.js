// Linking the other sign-in method to a signed-in account:
//  - email account -> add a password (so the handle + password form works),
//  - password account -> add an email (proved with a code, like sign-in).
// Both stay usable afterwards; nothing is removed.
import { updateSettings } from "../data/user-settings.js";
import { html } from "../lib/html.js";
import { readForm, redirect } from "../lib/http.js";
import { EmailError, sendEmail } from "../lib/email.js";
import { checkPassword, hashPassword, MAX_LEN } from "../lib/password.js";
import { nowIso } from "../lib/time.js";
import { CODE_TTL_MS, createCode, looksLikeEmail, normalEmail, useCode, waitFor } from "../data/login-codes.js";
import { errorBox, page } from "./layout.js";

const ipOf = (ctx) => ctx.request.headers.get("cf-connecting-ip") || null;

// Email account sets a password. It needs a handle to sign in with, so
// accounts that haven't finished /welcome can't yet.
export async function addPassword(ctx) {
  const u = ctx.user;
  if (u.password_hash || !u.username) return redirect("/settings#account");
  const f = await readForm(ctx.request);
  const pw = String(f.get("password") ?? "").slice(0, MAX_LEN + 1);
  const err = checkPassword(pw) || (pw !== String(f.get("password2") ?? "") ? "The two passwords don't match." : null);
  if (err) return redirect(`/settings?pw_error=${encodeURIComponent(err)}#account`);
  await ctx.db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ? AND password_hash IS NULL").bind(await hashPassword(pw), nowIso(), u.id).run();
  return redirect("/settings?saved=password_added#account");
}

function codePage(ctx, { id, email, error, status = 200 }) {
  const body = html`<div class="signin"><div class="signin-text">
    <h1>Check your email</h1>
    <p class="sub lg">We sent a 6-digit code to <b>${email}</b>. It works for ${CODE_TTL_MS / 60000} minutes. Enter it to add this email to @${ctx.user.username ?? "your account"}.</p>
    <div class="signin-aside"><p>Wrong address or nothing there? <a href="/settings#account">Go back to Settings</a>.</p></div>
  </div>
  <div class="signin-form panel box">${errorBox(error ? [error] : [])}
    <form class="signin-fields" method="post" action="/settings/email/code">
      <input type="hidden" name="c" value="${id}">
      <label class="lbl">Code<input class="field code-input" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required autofocus></label>
      <button class="btn big">Add email</button>
    </form></div></div>`;
  return page(ctx, { title: "Add your email", body, status });
}

// Sends a code to the typed address. Whether it's already on another
// account is only said after the code proves the address is theirs.
export async function sendEmailCode(ctx) {
  if (ctx.user.email && !ctx.user.email.endsWith("@no-email.invalid")) return redirect("/settings#account");
  const f = await readForm(ctx.request);
  const email = normalEmail(f.get("email"));
  const back = (e) => redirect(`/settings?email_error=${encodeURIComponent(e)}#account`);
  if (!looksLikeEmail(email)) return back("That doesn't look like an email address.");
  const ip = ipOf(ctx);
  const wait = await waitFor(ctx.db, email, ip);
  if (wait) return back(`A code was just sent. You can ask for another in ${wait < 90 ? `${wait} seconds` : `${Math.ceil(wait / 60)} minutes`}.`);
  const { id, code } = await createCode(ctx.db, email, ip);
  const pretty = `${code.slice(0, 3)} ${code.slice(3)}`;
  try {
    await sendEmail(ctx.env, {
      to: email,
      subject: `${pretty} is your Overlearn code`,
      text: `Your Overlearn code is ${pretty}. Enter it in Settings to add this email to your account. It works for ${CODE_TTL_MS / 60000} minutes.\n\nIf you didn't ask for this, ignore it. Nothing happens without the code.`,
      html: `<p>Your Overlearn code is</p><p style="font:600 28px monospace;letter-spacing:.2em">${pretty}</p><p>Enter it in Settings to add this email to your account. It works for ${CODE_TTL_MS / 60000} minutes.</p><p style="color:#666">If you didn't ask for this, ignore it.</p>`,
    });
  } catch (e) {
    if (!(e instanceof EmailError)) throw e;
    await ctx.db.prepare("DELETE FROM login_codes WHERE id = ?").bind(id).run();
    return back(e.message);
  }
  return redirect(`/settings/email/code?c=${id}`);
}

export async function codeForm(ctx) {
  const id = ctx.url.searchParams.get("c") ?? "";
  const row = await ctx.db.prepare("SELECT email FROM login_codes WHERE id = ? AND used_at IS NULL").bind(id).first();
  if (!row) return redirect("/settings#account");
  return codePage(ctx, { id, email: row.email });
}

export async function codeSubmit(ctx) {
  const f = await readForm(ctx.request);
  const id = String(f.get("c") ?? "");
  const r = await useCode(ctx.db, id, f.get("code"));
  if (r.error) {
    const row = await ctx.db.prepare("SELECT email FROM login_codes WHERE id = ?").bind(id).first();
    if (!row) return redirect("/settings#account");
    return codePage(ctx, { id, email: row.email, error: r.error, status: 400 });
  }
  const taken = await ctx.db.prepare("SELECT 1 FROM users WHERE email = ? COLLATE NOCASE AND id <> ?").bind(r.email, ctx.user.id).first();
  if (taken) return redirect(`/settings?email_error=${encodeURIComponent("That email is already on another account. Sign in with it to use that account.")}#account`);
  try {
    await ctx.db.batch([
      ctx.db.prepare("UPDATE users SET email = ?, updated_at = ? WHERE id = ? AND email LIKE '%@no-email.invalid'").bind(r.email, nowIso(), ctx.user.id),
      updateSettings(ctx.db, ctx.user.id, { notify_email: 1 }),
    ]);
  } catch {
    return redirect(`/settings?email_error=${encodeURIComponent("That email is already on another account.")}#account`);
  }
  return redirect("/settings?saved=email_added#account");
}
