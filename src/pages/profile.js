// The profile: who the player is (game account banner, @username, Twitch,
// banner goal, current ranks) and what they're practicing now, as one page
// for everyone (players.js uses the same body for other players). Your own
// games and progress live at /games and /progress, your goals and cues in
// /plan. Check-ins and Coaching are owner-only pages under /u/<you>.
import { html, raw } from "../lib/html.js";
import { redirect } from "../lib/http.js";
import { fmtDate } from "../lib/time.js";
import { emblemTiers, isStale, refreshAccount, shownAccount } from "../data/accounts.js";
import { followCounts } from "../data/follows.js";
import { fallbackUsername } from "../lib/textcheck.js";
import { BADGE_ICONS, ROLE_ICONS } from "../icons.js";
import { BADGES, badgesFor } from "../data/badges.js";
import * as checkins from "./checkins.js";
import * as cues from "./cues.js";
import * as games from "./games.js";
import * as goals from "./goals.js";
import { page } from "./layout.js";
import { example } from "./example.js";
import { profileNotice } from "./private-bits.js";
import { coachProfile } from "../data/coaching.js";
import { coachingTab, coachLine } from "./coach-bits.js";
import { heroWeek, loadPlan } from "../data/plan.js";
import { goalOverlaps, listGoals } from "../data/goals.js";
import { listCues } from "../data/cues.js";
import { refsOverlap } from "../data/ref.js";
import { GOAL_WINDOW } from "../data/progress.js";
import { meter, slotFace } from "./layout.js";
import { goalFace } from "./goal-bits.js";

export const PATHS = { games: "/profile", goals: "/profile/goals", cues: "/profile/cues", progress: "/profile/progress", checkins: "/profile/checkins", coaching: "/profile/coaching" };
const SECTIONS = { games, goals, cues, checkins };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Old list URLs (/games, /goals, /cues, /checkins) keep working.
export const legacy = (tab) => (ctx) => redirect(PATHS[tab] + ctx.url.search, { "cache-control": "no-store" });

const RANK_QUEUES = [
  ["Role queue", ["tank", "damage", "support"]],
  ["Open queue", ["open"]],
];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
// With an emblem and a tier, the division name can hide on phones (CSS
// .rk-div): the emblem already says it.
const rankText = (r) =>
  r.icon && r.tier ? html`<span><span class="rk-div">${cap(r.division)} </span>${r.tier}</span>` : `${cap(r.division)}${r.tier ? ` ${r.tier}` : ""}`;

// Open queue's "flex" icon: Blizzard's career-page art, cut out of its
// sprite by /media/accounts/:id/role/open and drawn as a mask like the
// other role icons (src/style.js .ri).
const flexIcon = (src) => html`<span class="ri ri-open" style="--ri: url('${src}')" aria-hidden="true"></span>`;

// Site badges under the @handle: icon + word, the description on hover and
// for screen readers.
export const badgeRow = (keys) =>
  keys.length ? html`<ul class="badges" aria-label="Badges">${keys.map((k) => {
    const b = BADGES[k];
    return html`<li class="bdg bdg-${b.tone}" title="${b.about}">${raw(BADGE_ICONS[b.icon])}<span>${b.label}</span><span class="vh">: ${b.about}</span></li>`;
  })}</ul>` : "";

// who: the user row (or the example's stand-in) whose @username, Twitch
// and banner goal show. badges: keys from src/data/badges.js.
// extra: markup for the banner's foot (a coach's coaching line).
export function banner(ctx, account, who = ctx.user, badges = [], extra = "") {
  const p = account?.profile;
  const media = (kind) => `/media/accounts/${account.id}/${kind}?v=${encodeURIComponent(account.fetched_at ?? "")}`;
  const ranks = p?.ranks ?? {};
  const rows = RANK_QUEUES.map(([label, qs]) => [label, qs.filter((q) => ranks[q])]).filter(([, qs]) => qs.length);
  const handle = who.username ?? fallbackUsername(who);
  return html`<section class="ident" aria-label="Player">
  <div class="namecard">${p?.namecard ? html`<img src="${media("namecard")}" alt="" loading="lazy">` : ""}</div>
  <div class="ident-row">
    <div class="ident-me">
      <div class="pic">${p?.avatar ? html`<img src="${media("avatar")}" alt="">` : html`<span>${(account?.name ?? who.display_name ?? "?").slice(0, 1).toUpperCase()}</span>`}</div>
      <div class="ident-name"><span class="eyebrow">${ctx.game.name}${p?.title ? ` · ${p.title}` : ""}</span>
        <h1>${account ? html`${account.name}<span class="tagno">#${account.number}</span>` : who.display_name}</h1>
        <span class="handle">@${handle}${who.twitch ? html` · <a class="tw" href="https://www.twitch.tv/${who.twitch}" rel="noopener">twitch.tv/${who.twitch}</a>` : ""}</span>
        ${badgeRow(badges)}
      </div>
    </div>
    <div class="aimcol">
      ${rows.length ? html`<div class="ranks" title="${p.season ? `Season ${p.season}, ` : ""}from the public career profile">${rows.map(([label, qs]) => html`<div class="rkrow"><span class="rkfmt">${label}</span>${qs.map((q) => html`<span class="rk role ${q}">${raw(ROLE_ICONS[q] ?? "")}${q === "open" && ranks[q].roleIcon && account.id ? flexIcon(media("role/open")) : ""}${ranks[q].icon && account.id ? html`<img class="rk-emblem" src="${media(`rank/${q}`)}" alt="">` : ""}${rankText(ranks[q])}</span>`)}</div>`)}</div>` : ""}
      ${who.banner_goal && html`<div class="aim"><span class="eyebrow">Goal</span><span class="aim-t">${who.banner_goal}</span></div>`}
    </div>
  </div>
  ${extra}
</section>
${ctx.signedIn && !account ? html`<p class="small faint">Add your BattleTag in <a href="/settings">settings</a> to show your icon, namecard and ranks here.</p>` : ""}
${ctx.signedIn && account && account.fetch_status && account.fetch_status !== "ok" && account.fetch_status !== "private" ? html`<p class="small faint">${
    account.fetch_status === "pick" ? html`Overwatch can't look up ${account.handle} by its number. <a href="/settings#accounts">Pick your profile</a> from the public ones named ${account.name}.`
    : account.fetch_status === "not_found" ? html`Overwatch has no public profile for ${account.handle}. Check the BattleTag in <a href="/settings">settings</a>.`
    : `Couldn't reach the profile source${account.fetched_at ? ` (last tried ${fmtDate(account.fetched_at, ctx.user.tz)})` : ""}. It retries on its own.`
  }</p>` : ""}`;
}

export const tabNav = (tabs, tab) =>
  html`<nav class="ptabs" aria-label="Profile sections">${tabs.map(([k, label, n, why]) => html`<a href="${PATHS[k]}"${k === tab ? raw(' class="on" aria-current="page"') : ""}>${label}${n ? html`<span class="badge" title="${why}" aria-hidden="true">${n}</span><span class="vh"> (${why})</span>` : ""}</a>`)}</nav>`;

// Links inside the shared section renderers point at the signed-out
// example (/profile/...). For your own pages they go to the real ones.
export function ownLinks(markup, base = "/profile") {
  return raw(String(markup).replace(/(href|action)="\/profile(\/?[a-z]*)(?=[/?#"])/g, (_, attr, sub) =>
    `${attr}="${["/goals", "/cues"].includes(sub) ? sub : sub ? `${base}${sub}` : "/games"}`));
}

// Someone else's pages: the same links pointed at /u/<name>, and links to
// a single game, goal or cue (owner-only pages) dropped.
export function retarget(markup, base) {
  return raw(
    String(markup)
      .replace(/(href|action)="\/profile(?=\?)/g, `$1="${base}/games`)
      .replace(/(href|action)="\/profile/g, `$1="${base}`)
      .replace(/ href="\/(?:games|goals|cues)\/[0-9A-Z]{26}[^"]*"/g, ""),
  );
}

// Practicing now, recent games, a way to the rest: one body for your own
// profile and everyone else's. vctx runs the section renderers as the
// player (nobody signed in for others, so no edit buttons).
// Practicing now (Hayden, 2026-12-10): a totals line, then the heroes
// played in the last 7 days, most games first, each with its one active
// goal, what waits behind it, and the goals and cues finished. Full lists
// are on /plan (yours); others see no links into them.
const PROFILE_HEROES = 5;
async function practicingNow(vctx, mine) {
  const ref = await vctx.ref();
  const q = { db: vctx.db, userId: vctx.user.id, gameId: vctx.game.id, ref, tz: vctx.user.tz };
  const [wk, base, allGoals, allCues] = await Promise.all([
    heroWeek(vctx.db, q.userId, q.gameId),
    loadPlan(vctx.db, { ...q, scope: "" }),
    listGoals(vctx.db, q.userId, q.gameId),
    listCues(vctx.db, q.userId, q.gameId),
  ]);
  const n = (list, st) => list.filter((x) => x.state === st).length;
  const gDone = allGoals.filter((g) => g.status === "done").length;
  const totals = html`<p class="pn-totals">${[
    plural(wk.week, "game") + " this week",
    `${wk.total} all time`,
    `${allGoals.filter((g) => g.status === "active").length} active, ${allGoals.filter((g) => g.status === "queued").length} queued goals`,
    `${gDone} goal${gDone === 1 ? "" : "s"} finished`,
    `${n(allCues, "learning")} learning, ${n(allCues, "learned")} learned cues`,
  ].map((t) => html`<span>${t}</span>`)}</p>`;
  const picks = wk.heroes.filter((h) => ref.byId.has(h.id)).slice(0, PROFILE_HEROES).map((h) => [h.id, h.games]);
  // Nothing played this week: fall back to the usual heroes, then Any hero.
  const lines = [];
  for (const [id, games] of picks.length ? picks : base.tabs.slice(0, 3).map((id) => [id, null])) lines.push([id, games, await loadPlan(vctx.db, { ...q, scope: id })]);
  if (!lines.length && base.active.length) lines.push(["", null, base]);
  const rows = lines.map(([id, games, p]) => {
    const g = id ? p.counted : p.active[0]?.goal;
    const item = g && p.active.find((it) => it.goal.id === g.id);
    const rs = (item?.rows ?? []).slice(-GOAL_WINDOW);
    const sum = rs.reduce((a, r) => [a[0] + r.correct, a[1] + r.total], [0, 0]);
    const fits = (x) => (id ? goalOverlaps(ref, x, id) : x.scope_kind === "all");
    const done = allGoals.filter((x) => x.status === "done" && fits(x)).length;
    const mineCue = (c) => (id ? !c.me_ref || refsOverlap(ref, id, c.me_ref) : !c.me_ref);
    const cl = allCues.filter(mineCue);
    const waiting = p.line.length + p.active.filter((it) => it.goal.id !== g?.id).length;
    const bits = [
      waiting ? `${waiting} queued` : null,
      done ? `${done} goal${done === 1 ? "" : "s"} finished` : null,
      cl.length ? `${n(cl, "learning")} learning · ${n(cl, "learned")} learned cues` : null,
    ].filter(Boolean);
    return html`<li><span class="pn-hero">${id ? slotFace(ref, id, "sm") : goalFace(ref, { scope_kind: "all" }, "sm")}<span><b>${id ? ref.name(id) : "Any hero"}</b>${games != null ? html`<span class="small muted">${plural(games, "game")} this week</span>` : ""}</span></span>
  <span class="pn-goal">${g ? html`<span class="small muted">Active</span>${mine ? html`<a href="/goals/${g.id}">${g.title}</a>` : html`<span>${g.title}</span>`}` : html`<span class="faint">No active goal</span>`}</span>
  <span class="pn-meter">${g ? meter(sum[0], sum[1], g.target_pct, { after: sum[1] ? html` <span class="faint">last ${rs.length}</span>` : "" }) : ""}</span>
  <span class="pn-more small muted">${bits.join(" · ")}${mine ? html`${bits.length ? " · " : ""}<a href="/plan?h=${id || "all"}">Plan</a>` : ""}</span></li>`;
  });
  return html`${totals}${rows.length ? html`<ul class="pnow">${rows}</ul>` : html`<div class="empty">Nothing active yet.</div>`}`;
}

// Practicing now and a few recent games: one body for your own profile and
// everyone else's. vctx runs the section renderers as the player (nobody
// signed in for others, so no edit buttons).
export async function overview(vctx, base, mine) {
  const [now, recent] = await Promise.all([practicingNow(vctx, mine), games.recent(vctx, 5)]);
  const fix = (m) => (mine ? m : retarget(m, base));
  return html`<section class="psec"><div class="panel-h"><h2>Practicing now</h2>${mine ? html`<span class="aside"><a href="/plan">Practice plan</a></span>` : ""}</div>${now}</section>
<section class="psec"><div class="panel-h"><h2>Recent games</h2><span class="aside"><a href="${mine ? "/games" : `${base}/games`}">All games</a></span></div>${fix(recent)}</section>`;
}

// /profile is only the signed-out example now: signed in, your profile is
// /u/<username> like everyone else's, and these paths forward to where each
// page lives now. Accounts that haven't picked a username have no /u page
// yet and stay on /profile.
const ownBase = (ctx) => (ctx.user.username ? `/u/${ctx.user.username}` : "/profile");
const FORWARD = { goals: "/plan", cues: "/plan", progress: "/games" };

function show(tab) {
  return async (ctx) => {
    // Signed out: a made-up example, never the owner's data.
    if (!ctx.signedIn) return tab === "checkins" || tab === "progress" ? redirect(PATHS.games) : example(ctx, tab);
    const q = ctx.url.searchParams;
    const to = FORWARD[tab] ?? (tab === "games" && (q.has("f") || q.has("before") || q.has("reviewed")) ? "/games" : null);
    if (to) return redirect(to + ctx.url.search, { "cache-control": "no-store" });
    if (!ctx.user.username) return ownProfile(ctx, tab === "games" ? "home" : tab);
    return redirect(ownBase(ctx) + (tab === "games" ? "" : PATHS[tab].slice("/profile".length)) + ctx.url.search, { "cache-control": "no-store" });
  };
}

// Your /games, /progress, /goals and /cues pages: the owner's section
// renderers under a plain title, with their links pointed at the real
// pages. /goals and /cues are the full lists (filters, archived); /plan is
// where goals and cues are worked on.
function ownList(key, title) {
  return async (ctx) => {
    if (!ctx.signedIn) return redirect(key === "goals" || key === "cues" ? PATHS[key] : PATHS.games);
    const sec = await SECTIONS[key].section(ctx);
    return page(ctx, { title, heading: title, crumb: key === "goals" || key === "cues" ? [["/plan", "Plan"]] : null, actions: key === "games" ? html`<a class="btn solid" href="/log">+ Log a game</a>` : null, body: ownLinks(sec.body) });
  };
}
export const gamesPage = ownList("games", "Games");
export const goalsPage = ownList("goals", "Goals");
export const cuesPage = ownList("cues", "Cues");

// Your own profile at /u/<username>: the banner and what you're practicing
// now, with follower counts, Check-ins and Coaching links. tab: "home",
// or the owner-only "checkins" / "coaching" pages.
export async function ownProfile(ctx, tab = "home") {
  const base = ownBase(ctx);
  const withCheckins = !!ctx.user.track_checkins;
  if (tab === "checkins" && !withCheckins) return redirect(base);
  if (tab === "coaching" && !ctx.user.is_coach) return redirect(base);
  const [account, badges, cp, ref, fc] = await Promise.all([
    shownAccount(ctx.db, ctx.user.id, ctx.game.id),
    badgesFor(ctx.db, ctx.user),
    ctx.user.is_coach ? coachProfile(ctx.db, ctx.user.id, ctx.game.id) : null,
    ctx.user.is_coach ? ctx.ref() : null,
    ctx.user.username ? followCounts(ctx.db, ctx.user.id) : null,
  ]);
  // Keep the banner fresh without making the page wait for it.
  if (account && isStale(account) && ctx.waitUntil && ctx.gameModule?.profileSource === "overfast") {
    ctx.waitUntil(refreshAccount(ctx.db, account, { gameId: ctx.game.id, base: ctx.env.OVERFAST_URL || undefined, fetchImpl: ctx.env.FETCH }));
  }
  const links = html`<p class="own-links small muted">${fc ? html`<a href="${base}/followers">${plural(fc.followers, "follower")}</a> · <a href="${base}/following">${fc.following} following</a> · ` : ""}${withCheckins ? html`<a href="${base}/checkins">Check-ins</a> · ` : ""}${cp ? html`<a href="${base}/coaching">Coaching</a> · ` : ""}<a href="/settings#profile">Edit profile</a></p>`;
  const sec = tab === "checkins" ? await checkins.section(ctx) : null;
  const main = tab === "home" ? await overview(ctx, base, true)
    : html`<p class="small"><a href="${base}">← Profile</a></p><section class="psec">${tab === "coaching"
      ? html`<span class="statline">Students see this when they open your invite link · <a href="/settings#coach-profile">Edit</a></span>${coachingTab(ctx, ref, cp)}`
      : html`<span class="statline">${plural((await profileCheckinCount(ctx)), "check-in")} · only you see these</span>${sec.body}`}</section>`;
  const body = html`${banner(ctx, account, ctx.user, badges, cp ? coachLine(ctx, ref, cp, new Set((await emblemTiers(ctx.db, ctx.game.id)).map((r) => r.division))) : "")}
${links}
${profileNotice(ctx, account)}
${main}`;
  const name = account?.name ?? ctx.user.display_name;
  const mine = raw(String(body).replace(/(href|action)="\/profile(?=[/?#"])/g, `$1="${base}`));
  return page(ctx, { title: tab === "home" ? name : `${name} · ${tab === "coaching" ? "Coaching" : "Check-ins"}`, body: mine });
}

async function profileCheckinCount(ctx) {
  return (await ctx.db.prepare("SELECT COUNT(*) AS n FROM checkins WHERE user_id = ? AND game_id = ?").bind(ctx.user.id, ctx.game.id).first()).n;
}

export const gamesTab = show("games");
export const goalsTab = show("goals");
export const cuesTab = show("cues");
export const progressTab = show("progress");
export const checkinsTab = show("checkins");
export const coachingPage = show("coaching");
