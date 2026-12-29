// The last sign-up step: a new account (no users.setup_at) picks its
// @handle, optionally a BattleTag, and gets its time zone from the browser
// (/app.js fills the hidden field). Until then every signed-in page sends
// it here (src/index.js).
import { html } from "../lib/html.js";
import { readForm, redirect } from "../lib/http.js";
import { nowIso } from "../lib/time.js";
import { refreshGameAccount } from "../data/ow/overfast/sync-player.ts";
import { createGameAccount, getGameAccount, parseBattleTag } from "../data/social/game-accounts.js";
import { checkUsername } from "../lib/textcheck.js";
import { safeNext } from "./login.js";
import { errorBox, page } from "./layout.js";

const validTz = (tz) => {
  try {
    return tz && new Intl.DateTimeFormat("en-US", { timeZone: tz }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
};

function render(ctx, { v, errors = [], status = 200 }) {
  // A handle-and-password sign-up already chose one; only the BattleTag is left.
  const named = !!ctx.user.username;
  const body = html`<div class="signin">
  <div class="signin-text">
    <h1>${named ? "Welcome" : "Name yourself"}</h1>
    <p class="sub lg">${named ? "Add your BattleTag if you'd like it on your profile. You can skip this for now and add it in Settings whenever you're ready." : "Pick a handle. It's how a coach finds you and what shows on your profile. Everything else can wait for Settings."}</p>
    <div class="signin-aside"><p>Your profile is private. Nobody sees your games, goals or check-ins unless they're your coach.</p></div>
  </div>
  <div class="signin-form panel box">${errorBox(errors)}
<form class="signin-fields" method="post" action="/welcome">
  <input type="hidden" name="next" value="${v.next}">
  <input type="hidden" name="tz" value="${v.tz}" data-tz>
  ${named ? html`<input type="hidden" name="username" value="${v.username}">` : html`<label class="lbl">Handle<span class="row"><span class="mono muted">@</span><input class="field mono" name="username" value="${v.username}" maxlength="20" autocomplete="username" spellcheck="false" required autofocus></span>
    <span class="small faint">3 to 20 lowercase letters, numbers or _.</span></label>`}
  <label class="lbl"><span>BattleTag <span class="faint u-fw4">optional, unverified</span></span><input class="field" name="handle" value="${v.handle}" placeholder="Name#1234" autocomplete="off" spellcheck="false">
    <span class="small faint">Fills your banner, icon and ranks if your career profile is public.</span></label>
  <button class="btn big">${named ? "Continue" : "Create account"}</button>
</form></div>
</div>`;
  return page(ctx, { title: "Welcome", body, status });
}

export async function form(ctx) {
  const next = safeNext(ctx.url.searchParams.get("next"));
  if (ctx.user.setup_at) return redirect(next);
  return render(ctx, { v: { next, tz: "", username: ctx.user.username ?? "", handle: "" } });
}

export async function save(ctx) {
  const f = await readForm(ctx.request);
  const v = { next: safeNext(f.get("next")), tz: String(f.get("tz") ?? ""), username: String(f.get("username") ?? ""), handle: String(f.get("handle") ?? "") };
  if (ctx.user.setup_at) return redirect(v.next);
  const errors = [];
  const name = checkUsername(v.username);
  if (name.error) errors.push(name.error);
  else if (!name.value) errors.push("Pick a handle.");
  else if (await ctx.db.prepare("SELECT 1 FROM users WHERE username = ? COLLATE NOCASE AND id <> ?").bind(name.value, ctx.user.id).first()) {
    errors.push("That handle is taken.");
  }
  const tag = v.handle.trim() ? parseBattleTag(v.handle) : null;
  if (v.handle.trim() && !tag) errors.push("A BattleTag looks like Name#1234.");
  if (errors.length) return render(ctx, { v, errors, status: 400 });
  await ctx.db
    .prepare("UPDATE users SET username = ?, display_name = ?, tz = ?, setup_at = ?, updated_at = ? WHERE id = ?")
    .bind(name.value, name.value, validTz(v.tz) || ctx.user.tz || "UTC", nowIso(), nowIso(), ctx.user.id)
    .run();
  if (tag && ctx.game) {
    const { id, existed } = await createGameAccount(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, handle: tag });
    if (!existed) {
      // Best effort: a slow or failing lookup shouldn't block sign-up.
      const refresh = refreshGameAccount(ctx.db, await getGameAccount(ctx.db, id), { gameId: ctx.game.id, base: ctx.env.OVERFAST_URL || undefined, fetchImpl: ctx.env.FETCH }).catch(() => {});
      ctx.waitUntil ? ctx.waitUntil(refresh) : await refresh;
    }
  }
  // Straight to the first goal unless sign-up interrupted something else.
  return redirect(v.next === "/" ? "/start" : v.next);
}
