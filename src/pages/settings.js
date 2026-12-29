// /settings: the game accounts shown on the profile, the profile's own
// fields (@username, banner goal, Twitch), and what the log asks for.
import { cap } from "../lib/text.js";
import { setFlag, updateSettings } from "../data/social/user-settings.js";
import { standaloneIcon } from "../lib/svg-icon.js";
import { html, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fmtDate, fmtDateTime, nowIso } from "../lib/time.js";
import { OVERWATCH_PLATFORMS, rankedOverwatchPlatforms, shownOverwatchPlatform, shownOverwatchRanks } from "../data/ow/player-ranks.ts";
import { refreshGameAccount } from "../data/ow/overfast/sync-player.ts";
import { createGameAccount, getGameAccount, listGameAccounts, parseBattleTag, pickProfile, deleteGameAccount, setShownPlatform, showGameAccount } from "../data/social/game-accounts.js";
import { checkBannerGoal, checkTwitch, checkUsername, fallbackUsername, GOAL_MAX } from "../lib/textcheck.js";
import { settingsBox } from "./private-bits.js";
import { settingsSection as settingsSuggestions } from "./suggest.js";
import { scopePicker } from "./form-bits.js";
import { errorBox, page, portrait, slotFace } from "./layout.js";
import { canDelete, deleteAccount, exportAccount } from "../data/social/user-account.js";
import { BIO_MAX, checkCoachProfile, coachProfile, HOW_MAX, PICK_MAX, LANG_MAX, LINK_MAX, listCoaches, saveCoachProfile, setSharing } from "../data/social/coaching.js";
import { initialPic, who } from "./coach.js";
import { mayView, playerById } from "../data/social/players.js";
import { endSession } from "../lib/auth.js";
import { checkPassword, hashPassword, hasEmail, MAX_LEN, MIN_LEN, verifyPassword } from "../lib/password.js";

import { SETTINGS_TABS, settingsUrl } from "./settings-urls.js";
const TABS = SETTINGS_TABS.map(([k, , label, hint]) => [k, label, hint]);
const TAB_PATH = Object.fromEntries(SETTINGS_TABS.map(([k, path]) => [k, path]));

const SAVED = {
  profile: "Profile saved.",
  password: "Password changed.",
  password_added: "Password added. You can now sign in with your handle and password too.",
  email_added: "Email added. You can now sign in with an emailed code too.",
  tracking: "Tracking saved.",
  "queue-break": "Queue break saved.",
  visibility: "Visibility saved.",
  added: "BattleTag added.",
  shown: "That account now shows on your profile.",
  removed: "BattleTag removed.",
  refreshed: "Fetched again.",
  picked: "Profile picked.",
  platform: "Ranks on your profile switched.",
  coach_added: "Coaching accepted. When your coach assigns a goal you'll get a notification, and it goes first in your plan.",
  coach_ended: "Coaching ended.",
  sharing: "Sharing saved.",
  coach_profile: "Coach profile saved.",
  notifications: "Notification settings saved.",
};
const STATUS = {
  ok: "Icon, namecard and ranks from the public career profile",
  private: "Career profile is private: no icon, namecard or ranks",
  not_found: "No public Overwatch profile found for this BattleTag",
  pick: "Overwatch can't look this BattleTag up by its number. Pick your profile below",
  error: "Couldn't reach the profile source; it retries on its own",
};
// The ladder's ranks, plus Top 500, which is a leaderboard and not a rank.
const goalRanks = (ref) => [...ref.ranks.map((r) => r.name), "Top 500"];
// The banner goal builder writes one plain line, "Reach Grandmaster with
// Support in 5v5 role queue"; the line is what's stored. Any hero is left out.
const composeBannerGoal = (ref, { rank, scope, format }) => `Reach ${rank}${scope ? ` with ${ref.name(scope)}` : ""}${format ? ` in ${format}` : ""}`;
// The builder's fields back from a stored line, or null when it is free text.
function parseBannerGoal(ref, formats, line) {
  const text = String(line ?? "");
  const rank = goalRanks(ref).find((r) => text === `Reach ${r}` || text.startsWith(`Reach ${r} `));
  if (!rank) return null;
  let rest = text.slice(`Reach ${rank}`.length);
  let format = "";
  for (const f of formats) if (rest.endsWith(` in ${f}`)) { format = f; rest = rest.slice(0, -` in ${f}`.length); break; }
  if (!rest) return { rank, scope: "", format };
  if (!rest.startsWith(" with ")) return null;
  const scope = [...ref.heroes, ...ref.groups].find((x) => x.name === rest.slice(6))?.id;
  return scope ? { rank, scope, format } : null;
}
const IDEAS = ["Go pro", "Prove it to myself", "Be the best I can be", "Climb every season", "Make the playoffs with my team"];

// The coach's own profile: what students see on the invite page and the
// profile's Coaching tab. cp: the saved profile, or the rejected form.
function coachForm(ctx, ref, cp) {
  const tiers = ref.rankLadder.tiers;
  const picked = new Set(cp.picks.map((p) => p.id ?? p));
  const roles = ref.roles.map((r) => r.name);
  const byRole = [...roles, ""].map((r) => [r, ref.heroes.filter((h) => (ref.roleOf.get(h.id) ?? "") === r)]).filter(([, hs]) => hs.length);
  const roleGroups = roles.map((r) => ref.groups.find((g) => g.kind === "role" && g.name === r)).filter(Boolean);
  const all = roleGroups.length > 1 && roleGroups.every((g) => picked.has(g.id));
  const chip = (id, label, face = "", on = picked.has(id), name = "pick") => html`<label class="hp"><input type="checkbox" name="${name}" value="${id}"${on ? raw(" checked") : ""}>${face}<span>${label}</span></label>`;
  const anyHero = ref.heroes.some((h) => picked.has(h.id));
  const rankSel = (name, label, cur) => html`<label class="fields">${label}<select class="inp" name="${name}"><option value="">Any</option>${tiers.map((t) => html`<option value="${t}"${t === cur ? raw(" selected") : ""}>${cap(t)}</option>`)}</select></label>`;
  return html`<form class="panel coach-form" id="coach-profile" method="post" action="/settings/coach-profile">
  <div class="panel-h"><h2>Coach profile</h2><span class="aside">Students see this on your invite link and your profile's <a href="/profile/coaching">Coaching</a> tab.</span></div>
  <label class="opt"><input type="checkbox" name="accepting_students" value="1"${cp.accepting_students ? raw(" checked") : ""}><span><b>Taking students</b><span class="small muted">Shown on your profile. Your invite links work either way.</span></span></label>
  <label class="fields">Bio<textarea class="inp" name="bio" rows="4" maxlength="${BIO_MAX}" placeholder="What you play, how long you've coached, what you focus on.">${cp.bio ?? ""}</textarea>
    <span class="small faint">Up to ${BIO_MAX} characters.</span></label>
  <fieldset class="fields hero-pick"><legend>Roles</legend>
    <div class="hp-list">${roleGroups.length > 1 ? chip("1", "All roles", "", all, "all_roles") : ""}${roleGroups.map((g) => chip(g.id, g.name, slotFace(ref, g.id, "xs", { tip: false }), picked.has(g.id) && !all))}</div>
    <span class="small faint">"All roles" wins over single roles.</span>
  </fieldset>
  <fieldset class="fields hero-pick"><legend>Hero specializations <span class="small faint">optional, up to ${PICK_MAX}</span></legend>
    <details class="hp-heroes"${anyHero ? raw(" open") : ""}><summary class="small muted">Pick heroes</summary>
    ${byRole.map(([r, hs]) => html`<div class="hp-role"><span class="small muted">${r || "Other"}</span><div class="hp-list">${hs.map((h) => chip(h.id, h.name, portrait(ref, h.id, "xs")))}</div></div>`)}
    </details>
  </fieldset>
  <div class="row">${rankSel("rank_low", "Ranks from", cp.rank_low)}${rankSel("rank_high", "to", cp.rank_high)}</div>
  <label class="fields">Languages<input class="inp u-mw320" name="languages" value="${cp.languages ?? ""}" maxlength="${LANG_MAX}" placeholder="English, Spanish"></label>
  <fieldset class="fields"><legend>Links</legend>
    ${Array.from({ length: LINK_MAX }, (_, i) => html`<input class="inp mono u-mw420" name="link${i}" value="${cp.links[i] ?? ""}" placeholder="https://" autocomplete="off" spellcheck="false" aria-label="Link ${i + 1}">`)}
  </fieldset>
  <fieldset class="fields"><legend>How I coach <span class="small faint">up to ${HOW_MAX}, e.g. "Replay codes" / "Send the code, not a recording."</span></legend>
    ${Array.from({ length: HOW_MAX }, (_, i) => html`<div class="row how-row"><input class="inp" name="how_title${i}" value="${cp.how[i]?.title ?? ""}" maxlength="40" placeholder="Title" aria-label="Item ${i + 1} title"><input class="inp grow" name="how_detail${i}" value="${cp.how[i]?.detail ?? ""}" maxlength="160" placeholder="One line on what it means" aria-label="Item ${i + 1} detail"></div>`)}
  </fieldset>
  <div><button class="primary">Save coach profile</button></div>
</form>`;
}

async function render(ctx, { errors = [], v = {}, status = 200, coachV = null, tab = "account" } = {}) {
  const u = ctx.user;
  const s = ctx.settings;
  const [accounts, coaches, cp, ref] = await Promise.all([
    listGameAccounts(ctx.db, u.id, ctx.game.id),
    listCoaches(ctx.db, u.id, ctx.game.id),
    u.is_coach && !coachV ? coachProfile(ctx.db, u.id, ctx.game.id) : coachV,
    ctx.ref(),
  ]);
  const saved = SAVED[ctx.url.searchParams.get("saved")];
  const pwError = ctx.url.searchParams.get("pw_error")?.slice(0, 200);
  const emailError = ctx.url.searchParams.get("email_error")?.slice(0, 200);
  const val = (k) => v[k] ?? u[k] ?? "";
  const formats = ref.formats.map((f) => f.name);
  const goalNow = v.bg_rank !== undefined ? null : parseBannerGoal(ref, formats, val("banner_goal"));
  const bg = v.bg_rank !== undefined ? { rank: v.bg_rank, scope: v.bg_scope ?? "", format: v.bg_format ?? "" } : goalNow;
  const customLine = v.bg_rank !== undefined ? val("banner_goal") : goalNow ? "" : val("banner_goal");
  const ideas = IDEAS;
  const pic = (a) => html`<div class="pic sm">${a.profile?.avatar ? html`<img src="/media/accounts/${a.id}/avatar?v=${encodeURIComponent(a.fetched_at ?? "")}" alt="">` : html`<span>${a.name.slice(0, 1).toUpperCase()}</span>`}</div>`;
  const post = (path, label, cls = "btn sm") => html`<form method="post" action="${path}"><button class="${cls}">${label}</button></form>`;
  // A button to show the other platform's ranks, when it has any.
  const platformSwitch = (a) => {
    const shown = shownOverwatchPlatform(a.profile, a.shown_platform);
    const other = rankedOverwatchPlatforms(a.profile).find((p) => p !== shown);
    if (!other) return "";
    return html`<form method="post" action="/settings/accounts/${a.id}/platform"><input type="hidden" name="platform" value="${other}"><button class="btn sm">Show ${other === "pc" ? "PC" : "console"} ranks</button></form>`;
  };
  const sAccounts = html`<section class="panel" id="accounts">
  <div class="panel-h"><h2>BattleTags</h2><span class="aside">The one you show becomes your profile name, with its player icon and namecard as your avatar and banner.</span></div>
  ${settingsBox(accounts)}
  ${accounts.map((a) => html`<div class="acct">${pic(a)}<div class="grow"><b>${a.name}<span class="faint mono u-fw4">#${a.number}</span></b>
    <span class="small muted">${a.fetch_status ? STATUS[a.fetch_status] ?? "" : "Not fetched yet"}${a.fetched_at ? ` · ${fmtDateTime(a.fetched_at, u.tz)}` : ""}</span></div>
    ${a.shown ? html`<span class="tag good">shown on profile</span>` : post(`/settings/accounts/${a.id}/show`, "Show on profile")}
    ${platformSwitch(a)}${post(`/settings/accounts/${a.id}/refresh`, "Refresh")}${post(`/settings/accounts/${a.id}/remove`, "Remove")}</div>
  ${a.candidates.length ? html`<div class="picks"><p class="small muted">Public profiles named ${a.name}, most recently played first. Which one is yours?</p>
    ${a.candidates.map((c, i) => html`<form class="acct pick" method="post" action="/settings/accounts/${a.id}/pick"><input type="hidden" name="blizzard_id" value="${c.blizzard_id}">
      <div class="pic sm">${c.avatar ? html`<img src="/media/accounts/${a.id}/candidate/${i}" alt="" loading="lazy">` : html`<span>${a.name.slice(0, 1).toUpperCase()}</span>`}</div>
      <div class="grow"><b>${c.title ?? html`<span class="faint">No title</span>`}</b><span class="small muted">${c.last_updated_at ? `Last played ${fmtDateTime(new Date(c.last_updated_at * 1000).toISOString(), u.tz)}` : ""}</span></div>
      <button class="btn sm">This is me</button></form>`)}</div>` : ""}`)}
  <form method="post" action="/settings/accounts" class="row">
    <input class="inp mono" name="handle" value="${v.handle ?? ""}" placeholder="Name#1234" aria-label="BattleTag" required autocomplete="off" spellcheck="false">
    <button class="btn">Add BattleTag</button>
  </form>
  <p class="small faint">Not verified yet: Battle.net sign-in comes later. Icon, namecard and ranks come from your Overwatch career profile, which has to be public.</p>
</section>
`;
  const sCoaching = coaches.length ? html`<section class="panel" id="coaching">
  <div class="panel-h"><h2>Coaching</h2><span class="aside">Coaches see your ${ctx.game.name} games, goals, cues, reviews, lessons and notes.</span></div>
  ${coaches.map((c) => {
    const p = who(c);
    const box = (name, on, label) => html`<label class="opt inset"><input type="checkbox" name="${name}" value="1"${on ? raw(" checked") : ""}><span><b>${label}</b></span></label>`;
    return html`<div class="coach-row">${initialPic(p.name)}<form class="grow" method="post" action="/settings/coaching/${c.id}"><b>${p.name}${p.number ? html`<span class="faint mono u-fw4">#${p.number}</span>` : ""}</b>
    <span class="small muted">@${p.handle} · coaching you since ${fmtDate(c.started_at, u.tz)}</span>
    ${box("share_checkins", c.share_checkins, "Share check-in summary")}${box("share_results", c.share_results, "Share win/loss summary")}
    <div><button class="btn sm">Save sharing</button></div></form>
    <form method="post" action="/coaching/${c.id}/end"><button class="btn sm danger">End coaching</button></form></div>`;
  })}
  <p class="small faint">Ending coaching stops that coach's access right away.</p>
</section>` : "";
  const sProfile = html`<form class="panel" id="profile" method="post" action="/settings/profile">
  <div class="panel-h"><h2>Profile</h2></div>
  <label class="fields">Username<span class="row"><span class="mono muted">@</span><input class="inp mono" name="username" value="${val("username")}" placeholder="${fallbackUsername(u)}" maxlength="20" autocomplete="off" spellcheck="false"></span>
    <span class="small faint">Shown under your BattleTag. 3 to 20 lowercase letters, numbers or underscores.</span></label>
  <div class="fields" role="group" aria-labelledby="bg-k"><span id="bg-k">Banner goal</span>
    <div class="bg-build"><span class="bg-w">Reach</span>
      <select class="inp" name="bg_rank" aria-label="Rank"><option value="">No rank goal</option>${goalRanks(ref).map((r) => html`<option${bg?.rank === r ? raw(" selected") : ""}>${r}</option>`)}</select>
      <span class="bg-w">with</span>${scopePicker(ref, { name: "bg_scope", value: bg?.scope ?? "", anyLabel: "Any hero", label: "Hero, role or group", cls: "inp" })}
      <span class="bg-w">in</span>
      <select class="inp" name="bg_format" aria-label="Competitive format"><option value="">Any format</option>${formats.map((f) => html`<option${bg?.format === f ? raw(" selected") : ""}>${f}</option>`)}</select></div>
    <span class="small faint">Pick a rank and it reads, for example, "Reach Grandmaster with Support in 5v5 role queue". Leave the hero as Any hero for just "Reach Grandmaster". Hero and format are optional.</span>
    <input class="inp u-mw480" name="banner_goal" value="${customLine}" maxlength="${GOAL_MAX}" list="goal-ideas" aria-label="Or write your own line" placeholder="Or write your own line, like Go pro" autocomplete="off">
    <span class="small faint">One line on your banner, ${GOAL_MAX} characters, no links or @handles. A rank above wins over this line.</span></div>
  <datalist id="goal-ideas">${ideas.map((i) => html`<option value="${i}"></option>`)}</datalist>
  <label class="fields">Twitch<span class="row"><span class="mono muted">twitch.tv/</span><input class="inp mono" name="twitch" value="${val("twitch")}" placeholder="yourchannel" maxlength="60" autocomplete="off" spellcheck="false"></span>
    <span class="small faint">Optional. A link under your name. Not verified.</span></label>
  <div><button class="primary">Save profile</button></div>
</form>
`;
  const sCoachProfile = cp ? coachForm(ctx, ref, cp) : "";
  const sVisibility = html`<form class="panel" id="visibility" method="post" action="/settings/visibility">
  <div class="panel-h"><h2>Visibility</h2><span class="aside">Who can open your profile.</span></div>
  <label class="opt"><input type="checkbox" name="profile_public" value="1"${u.profile_public ? raw(" checked") : ""}><span><b>Public profile</b><span class="small muted">Other signed-in players can find you by @username or BattleTag and see your banner, games, goals and cues. Check-ins and win/loss are never shown. A coach you've accepted can always see your profile. Off hides it from everyone else.</span></span></label>
  <div><button class="primary">Save changes</button></div>
</form>
`;
  const sTracking = html`<form class="panel" id="tracking" method="post" action="/settings/tracking">
  <div class="panel-h"><h2>Check-ins and logging</h2><span class="aside">What the log asks you for. Turn off anything you'd rather not be asked.</span></div>
  <label class="opt"><input type="checkbox" name="track_checkins" value="1"${s.track_checkins ? raw(" checked") : ""}><span><b>Check-ins</b><span class="small muted">The coming-in and after-game mood grids. Off hides them from the log and hides Check-ins on your profile. Past check-ins are kept.</span></span></label>
  <label class="opt"><input type="checkbox" name="track_results" value="1"${s.track_results ? raw(" checked") : ""}><span><b>Win/loss</b><span class="small muted">Adds a result field to the log. Results never show in game lists.</span></span></label>
  <fieldset class="fields"><legend><b>Grading cues</b></legend>
    <span class="small muted">When you grade the cues that came up. Right after the game it's fresh and needs no replay; in the review you can watch the VOD first.</span>
    ${[["log", "In the log", "Cues that fit appear in the log form."], ["review", "In the review", "Only on the review page."], ["both", "Either", "Grade in the log if you like, and change it in the review."]].map(([v, t, d]) => html`<label class="opt"><input type="radio" name="cue_grading" value="${v}"${(s.cue_grading ?? "both") === v ? raw(" checked") : ""}><span><b>${t}</b><span class="small muted">${d}</span></span></label>`)}
  </fieldset>
  <div><button class="primary">Save changes</button></div>
</form>
`;
  const sQueueBreak = html`<form class="panel" id="queue-break" method="post" action="/settings/queue-break">
  <div class="panel-h"><h2>Queue break</h2><span class="aside">When Play asks you to stop before queueing.</span></div>
  <label class="fields">Reviews waiting before Play asks you to review<input class="inp mono u-mw100" type="number" name="queue_break_reviews" min="0" max="50" value="${s.queue_break_reviews ?? 5}" ><span class="small faint">Competitive games only. Default 5. 0 turns it off.</span></label>
  <label class="opt"><input type="checkbox" name="queue_break_tilt" value="1"${(s.queue_break_tilt ?? 1) ? raw(" checked") : ""}><span><b>Tilt break</b><span class="small muted">When a session's check-ins drift down (feeling 2+ steps below where you started, or two tilt games), Home recommends a 30 minute break. Uses your check-ins, so it needs them on.</span></span></label>
  <div><button class="primary">Save changes</button></div>
</form>
`;
  const sSuggestions = settingsSuggestions(ctx.settings);
  const sNotifications = html`<form class="panel" id="notifications" method="post" action="/settings/notifications">
  <div class="panel-h"><h2>Notifications</h2><span class="aside">They always show under <a href="/notifications">Notifications</a>.</span></div>
  ${hasEmail(u)
    ? html`<label class="opt"><input type="checkbox" name="notify_email" value="1"${s.notify_email ? raw(" checked") : ""}><span><b>Email me too</b><span class="small muted">When a coach assigns you goals or cues, or a player suggests one, send an email to ${u.email} as well.</span></span></label>
  <div><button class="primary">Save notifications</button></div>`
    : html`<p class="small muted">This account has no email, so notifications only show here.</p>`}
</form>
`;
  const sAccount = html`<section class="panel" id="account">
  <div class="panel-h"><h2>Account</h2><span class="aside">${hasEmail(u) ? html`Signed in as ${u.email}.` : html`Signed in as @${u.username}. No email on this account.`}</span></div>
  ${u.password_hash ? html`<form class="stack-lg" method="post" action="/settings/password">
    <span><b>Password</b><br><span class="small muted">${hasEmail(u) ? "Change the password you sign in with." : "There is no email on this account, so a forgotten password can't be reset. Keep it somewhere safe, or add an email below."}</span></span>
    <label class="fields">Current password<input class="inp" type="password" name="current" autocomplete="current-password" maxlength="${MAX_LEN}" required></label>
    <label class="fields">New password<input class="inp" type="password" name="password" autocomplete="new-password" minlength="${MIN_LEN}" maxlength="${MAX_LEN}" required></label>
    <div><button class="btn">Change password</button></div>
  </form>` : u.username ? html`<form class="stack-lg" method="post" action="/settings/password/add">
    <span><b>Add a password</b><br><span class="small muted">Lets you sign in with @${u.username} and a password as well as an emailed code.</span></span>
    ${errorBox(pwError ? [pwError] : [])}
    <label class="fields">Password<input class="inp" type="password" name="password" autocomplete="new-password" minlength="${MIN_LEN}" maxlength="${MAX_LEN}" required></label>
    <label class="fields">Again<input class="inp" type="password" name="password2" autocomplete="new-password" minlength="${MIN_LEN}" maxlength="${MAX_LEN}" required></label>
    <div><button class="btn">Add password</button></div>
  </form>` : ""}
  ${hasEmail(u) ? "" : html`<form class="stack-lg" method="post" action="/settings/email">
    <span><b>Add an email</b><br><span class="small muted">Lets you sign in with an emailed code if you forget your password, and sends notifications. We email a code to confirm it's yours.</span></span>
    ${errorBox(emailError ? [emailError] : [])}
    <label class="fields">Email<input class="inp" type="email" name="email" autocomplete="email" maxlength="200" required></label>
    <div><button class="btn">Send code</button></div>
  </form>`}
  <div class="opt"><span><b>Download your data</b><span class="small muted">Every game, goal, cue, grade, check-in and BattleTag on this account, as one JSON file.</span></span></div>
  <div><a class="btn" href="/settings/export" download>Download</a></div>
  <form class="stack-lg u-rule-top" method="post" action="/settings/delete" >
    <span><b>Delete your account</b><br><span class="small muted">Removes the account and everything on it right away. It can't be undone, so download your data first if you want it. Type your handle${u.username ? html` (<span class="mono">${u.username}</span>)` : " or email"} to confirm.</span></span>
    <div class="row"><input class="inp mono" name="confirm" autocomplete="off" spellcheck="false" aria-label="Type your handle to confirm" required><button class="btn danger">Delete account</button></div>
  </form>
</section>
`;
  const pages = {
    account: [sAccounts, sProfile, sAccount],
    log: [sTracking, sQueueBreak],
    privacy: [sVisibility, sSuggestions, sNotifications],
    coaching: [sCoachProfile, sCoaching, !cp && !coaches.length ? html`<section class="panel"><p class="muted">Nothing here yet. Coaching shows up when a coach invites you or an admin makes you a coach.</p></section>` : ""],
  };
  const tabs = [...TABS.filter(([k]) => k !== "coaching" || cp || coaches.length || tab === "coaching")];
  const body = html`
${saved && html`<div class="notice ok" role="status">${saved}</div>`}
${errorBox(errors)}
<div class="set">
<nav aria-label="Settings">${tabs.map(([k, label, hint]) => html`<a href="${TAB_PATH[k]}"${k === tab ? raw(' class="on" aria-current="page"') : ""}>${label}<span>${hint}</span></a>`)}</nav>
<div class="set-main">${pages[tab]}</div></div>`;
  return page(ctx, { title: "Settings", heading: "Settings", body, status });
}

export const show = (ctx) => render(ctx);
export const showLog = (ctx) => render(ctx, { tab: "log" });
export const showPrivacy = (ctx) => render(ctx, { tab: "privacy" });
export const showCoaching = (ctx) => render(ctx, { tab: "coaching" });

export async function exportData(ctx) {
  const data = await exportAccount(ctx.db, ctx.user.id);
  const day = nowIso().slice(0, 10);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="overlearn-${ctx.user.username ?? "export"}-${day}.json"`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

export async function deleteSelf(ctx) {
  const f = await readForm(ctx.request);
  const typed = String(f.get("confirm") ?? "").trim().replace(/^@/, "").toLowerCase();
  const want = [ctx.user.username, ctx.user.email].filter(Boolean).map((x) => x.toLowerCase());
  if (!want.includes(typed)) return render(ctx, { errors: ["Type your handle exactly to delete the account."], status: 400 });
  if (!(await canDelete(ctx.db, ctx.user))) return render(ctx, { errors: ["You're the only admin. Make another account admin before deleting this one."], status: 400 });
  await deleteAccount(ctx.db, ctx.user);
  return redirect("/?deleted=1", { "set-cookie": await endSession(ctx.request, ctx.env) });
}

export async function savePassword(ctx) {
  if (!ctx.user.password_hash) return redirect("/settings");
  const f = await readForm(ctx.request);
  const pw = String(f.get("password") ?? "");
  const bad = checkPassword(pw);
  if (bad) return render(ctx, { errors: [bad], status: 400 });
  if (!(await verifyPassword(String(f.get("current") ?? "").slice(0, MAX_LEN), ctx.user.password_hash))) return render(ctx, { errors: ["Your current password doesn't match."], status: 400 });
  await ctx.db.prepare("UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?").bind(await hashPassword(pw), nowIso(), ctx.user.id).run();
  return redirect("/settings?saved=password");
}

export async function saveProfile(ctx) {
  const f = await readForm(ctx.request);
  const ref = await ctx.ref();
  const formats = ref.formats.map((x) => x.name);
  const rank = goalRanks(ref).includes(f.get("bg_rank")) ? f.get("bg_rank") : "";
  const scope = ref.heroes.some((h) => h.id === f.get("bg_scope")) || ref.groups.some((g) => g.id === f.get("bg_scope")) ? f.get("bg_scope") : "";
  const format = formats.includes(f.get("bg_format")) ? f.get("bg_format") : "";
  const v = { username: f.get("username"), banner_goal: f.get("banner_goal"), twitch: f.get("twitch"), bg_rank: rank, bg_scope: scope, bg_format: format };
  const line = rank ? composeBannerGoal(ref, { rank, scope, format }) : v.banner_goal;
  const checks = { username: checkUsername(v.username), banner_goal: checkBannerGoal(line), twitch: checkTwitch(v.twitch) };
  const errors = Object.values(checks).map((c) => c.error).filter(Boolean);
  if (!errors.length && checks.username.value) {
    const taken = await ctx.db.prepare("SELECT 1 FROM users WHERE username = ? COLLATE NOCASE AND id <> ?").bind(checks.username.value, ctx.user.id).first();
    if (taken) errors.push("That username is taken.");
  }
  if (errors.length) return render(ctx, { errors, v, status: 400 });
  await ctx.db
    .prepare("UPDATE users SET username = ?, banner_goal = ?, twitch = ?, updated_at = ? WHERE id = ?")
    .bind(checks.username.value, checks.banner_goal.value, checks.twitch.value, nowIso(), ctx.user.id)
    .run();
  return redirect(settingsUrl("profile", "profile"));
}

export async function saveVisibility(ctx) {
  const f = await readForm(ctx.request);
  await ctx.db.prepare("UPDATE users SET profile_public = ?, updated_at = ? WHERE id = ?").bind(f.get("profile_public") === "1" ? 1 : 0, nowIso(), ctx.user.id).run();
  return redirect(settingsUrl("visibility", "visibility"));
}

export async function saveTracking(ctx) {
  const f = await readForm(ctx.request);
  await updateSettings(ctx.db, ctx.user.id, {
    track_checkins: f.get("track_checkins") === "1" ? 1 : 0,
    track_results: f.get("track_results") === "1" ? 1 : 0,
    cue_grading: ["log", "review", "both"].includes(f.get("cue_grading")) ? f.get("cue_grading") : "both",
  }).run();
  return redirect(settingsUrl("tracking", "tracking"));
}

export async function saveQueueBreak(ctx) {
  const f = await readForm(ctx.request);
  const n = Math.round(Number(f.get("queue_break_reviews")));
  const limit = Number.isFinite(n) ? Math.min(50, Math.max(0, n)) : 5;
  await updateSettings(ctx.db, ctx.user.id, { queue_break_reviews: limit, queue_break_tilt: f.get("queue_break_tilt") === "1" ? 1 : 0 }).run();
  return redirect(settingsUrl("queue-break", "queue-break"));
}

const fetchOpts = (ctx) => ({ gameId: ctx.game.id, base: ctx.env.OVERFAST_URL || undefined, fetchImpl: ctx.env.FETCH });

export async function addHandle(ctx) {
  const f = await readForm(ctx.request);
  const handle = parseBattleTag(f.get("handle"));
  if (!handle) return render(ctx, { errors: ["A BattleTag looks like Name#1234."], v: { handle: f.get("handle") }, status: 400 });
  const { id, existed } = await createGameAccount(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, handle });
  if (!existed) await refreshGameAccount(ctx.db, await getGameAccount(ctx.db, id), fetchOpts(ctx));
  return redirect(settingsUrl("accounts", "added"));
}

async function own(ctx) {
  const a = await getGameAccount(ctx.db, ctx.params.id);
  if (!a || a.user_id !== ctx.user.id) throw new HttpError(404, "No such BattleTag.");
  return a;
}

export async function showHandle(ctx) {
  await own(ctx);
  await showGameAccount(ctx.db, ctx.user.id, ctx.params.id);
  return redirect(settingsUrl("accounts", "shown"));
}

export async function platformHandle(ctx) {
  const a = await own(ctx);
  const platform = (await readForm(ctx.request)).get("platform");
  if (!OVERWATCH_PLATFORMS.includes(platform)) throw new HttpError(400, "Pick PC or console.");
  await setShownPlatform(ctx.db, ctx.user.id, a.id, platform);
  return redirect(settingsUrl("accounts", "platform"));
}

export async function removeHandle(ctx) {
  await own(ctx);
  await deleteGameAccount(ctx.db, ctx.user.id, ctx.params.id);
  return redirect(settingsUrl("accounts", "removed"));
}

export async function pickHandle(ctx) {
  const a = await own(ctx);
  const f = await readForm(ctx.request);
  if (!(await pickProfile(ctx.db, ctx.user.id, a, String(f.get("blizzard_id") ?? "")))) throw new HttpError(400, "That profile isn't in the list.");
  await refreshGameAccount(ctx.db, await getGameAccount(ctx.db, a.id), fetchOpts(ctx));
  return redirect(settingsUrl("accounts", "picked"));
}

export async function dismissPrivateNotice(ctx) {
  await setFlag(ctx.db, ctx.user.id, "private_notice_dismissed").run();
  return redirect("/profile");
}

export async function refreshHandle(ctx) {
  const a = await own(ctx);
  await refreshGameAccount(ctx.db, a, fetchOpts(ctx));
  return redirect(settingsUrl("accounts", "refreshed"));
}

// Icon, namecard and open queue icon images, passed through from the source's CDN so the
// page's CSP stays 'self' and only URLs we stored can be fetched.
export async function media(ctx) {
  const [, , , id, kind, n] = ctx.url.pathname.split("/");
  const a = await getGameAccount(ctx.db, id);
  const owner = a && (a.user_id === ctx.user.id ? null : await playerById(ctx.db, a.user_id));
  // Other players' pictures show on the profiles they've left public (or
  // that a coach has been linked to).
  const isOwner = a && a.user_id === ctx.user.id;
  const mine = isOwner || (a && a.shown && kind !== "candidate" && owner && (await mayView(ctx.db, ctx.user.id, owner, a.game_id)));
  const icon = kind === "role" ? shownOverwatchRanks(a?.profile, a?.shown_platform)?.[n]?.role_icon : null;
  const src = !mine ? null
    : kind === "candidate" ? a.candidates[Number(n)]?.avatar
    : kind === "role" ? icon?.split("#")[0]
    : kind === "avatar" || kind === "namecard" ? a.profile?.[kind] : null;
  // Saved as OverFast sent it, so the link is checked here.
  if (!src?.startsWith("https://")) return new Response("Not found", { status: 404 });
  let res;
  try {
    res = await (ctx.env.FETCH ?? fetch)(src, { cf: { cacheEverything: true, cacheTtl: 86400 }, signal: AbortSignal.timeout(8000) });
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const type = res.headers.get("content-type") ?? "";
  if (!res.ok || !type.startsWith("image/")) return new Response("Not found", { status: 404 });
  if (kind === "role") {
    // A sprite: cut the #icon art out so it scales (src/lib/svg-icon.js).
    const frag = icon.split("#")[1] || "icon";
    const svg = standaloneIcon(await res.text(), /^[\w-]{1,40}$/.test(frag) ? frag : "icon");
    if (!svg) return new Response("Not found", { status: 404 });
    return new Response(svg, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" } });
  }
  return new Response(res.body, { headers: { "content-type": type, "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" } });
}

export async function saveSharing(ctx) {
  const f = await readForm(ctx.request);
  await setSharing(ctx.db, ctx.params.id, ctx.user.id, { checkins: f.get("share_checkins") === "1", results: f.get("share_results") === "1" });
  return redirect(settingsUrl("coaching", "sharing"));
}

export async function saveCoach(ctx) {
  if (!ctx.user.is_coach) throw new HttpError(404, "Not found");
  const f = await readForm(ctx.request);
  const ref = await ctx.ref();
  const { errors, value } = checkCoachProfile(f, { tiers: ref.rankLadder.tiers, heroIds: ref.heroes.map((h) => h.id), roleIds: ref.roles.map((r) => r.id) });
  if (errors.length) return render(ctx, { errors, status: 400, coachV: value, tab: "coaching" });
  await saveCoachProfile(ctx.db, ctx.user.id, value);
  return redirect(settingsUrl("coach-profile", "coach_profile"));
}
