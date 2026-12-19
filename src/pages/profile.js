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
import { view as analysisView } from "./analysis.js";
import * as goals from "./goals.js";
import { page } from "./layout.js";
import { example } from "./example.js";
import { profileNotice } from "./private-bits.js";
import { coachProfile } from "../data/coaching.js";
import { coachingTab, coachLine } from "./coach-bits.js";
import { goalCounts, preQueue } from "../data/goals.js";
import { compareGoals } from "../data/matches.js";
import { GOAL_DAYS, GOAL_WINDOW, goalProgress } from "../data/progress.js";
import { planActiveRow } from "./goal-bits.js";
import { dayCounts } from "../data/calendar.js";
import { breakdowns, lastGames, modeRows, rangeRows, readFilter } from "../data/summary.js";
import { listPatches } from "../data/patches.js";
import { overviewBody, ownLinksBar } from "./profile-view.js";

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
  // account.art: fixed pictures for the example player (no real account behind them).
  const media = (kind) => account.art?.[kind] ?? `/media/accounts/${account.id}/${kind}?v=${encodeURIComponent(account.fetched_at ?? "")}`;
  const ranks = p?.ranks ?? {};
  const rows = RANK_QUEUES.map(([label, qs]) => [label, qs.filter((q) => ranks[q])]).filter(([, qs]) => qs.length);
  const handle = who.username ?? fallbackUsername(who);
  return html`<section class="ident" aria-label="Player">
  <div class="namecard${p?.namecard ? "" : " none"}">${p?.namecard ? html`<img src="${media("namecard")}" alt="" loading="lazy">` : ""}</div>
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
      ${ctx.signedIn && !account ? html`<p class="aim-note">Add your BattleTag in <a href="/settings">settings</a> to show your icon, namecard and ranks here.</p>` : ""}
      ${rows.length ? html`<div class="ranks" title="${p.season ? `Season ${p.season}, ` : ""}from the public career profile">${rows.map(([label, qs]) => html`<div class="rkrow"><span class="rkfmt">${label}</span>${qs.map((q) => html`<span class="rk role ${q}">${raw(ROLE_ICONS[q] ?? "")}${q === "open" && ranks[q].roleIcon && account.id ? flexIcon(media("role/open")) : ""}${ranks[q].icon && account.id ? html`<img class="rk-emblem" src="${media(`rank/${q}`)}" alt="">` : ""}${rankText(ranks[q])}</span>`)}</div>`)}</div>` : ""}
      ${who.banner_goal && html`<div class="aim"><span class="eyebrow">Goal</span><span class="aim-t">${who.banner_goal}</span></div>`}
    </div>
  </div>
  ${extra}
</section>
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
    `${attr}="${["/goals", "/cues"].includes(sub) ? "/plan" : sub ? `${base}${sub}` : "/games"}`));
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
// Practicing now (Hayden, 2026-12-10): one thing, the focus goal, drawn by
// the same planActiveRow as the Plan page so goals look alike everywhere. The focus is the
// widest active goal (Any hero > group > hero), as on Home. Everything else
// (queue, cues, finished goals) lives on /plan, which is yours only.
async function practicingNow(vctx, mine, f) {
  const ref = await vctx.ref();
  const { goals } = await preQueue(vctx.db, vctx.user.id, vctx.game.id);
  const g = [...goals].sort(compareGoals)[0];
  const counts = await goalCounts(vctx.db, vctx.user.id, vctx.game.id, { filter: f });
  const pace = goalProgress(goals, counts, vctx.user.tz).find((it) => it.goal.id === g?.id);
  if (!g || !pace) return html`<div class="empty">No active goal yet.${mine ? html` <a href="/plan">Pick one on your plan</a>.` : ""}</div>`;
  const row = planActiveRow(ref, pace, { tz: vctx.user.tz, rule: { window: GOAL_WINDOW, days: GOAL_DAYS }, focus: true });
  // Others can't open the goal's page: same row, no link.
  return mine ? row : raw(String(row).replace(/ href="\/goals\/[0-9A-Z]{26}"/g, ""));
}

// Practicing now and a few recent games: one body for your own profile and
// everyone else's. vctx runs the section renderers as the player (nobody
// signed in for others, so no edit buttons).
export async function overview(vctx, base, mine) {
  const ref = await vctx.ref();
  const f = readFilter(vctx.url.searchParams);
  const { db, game } = vctx;
  const uid = vctx.user.id;
  const season = (await listPatches(db, game.id)).filter((p) => /^Season/i.test(p.title ?? "") && p.released_at <= new Date().toISOString()).map((p) => p.released_at).sort().pop() ?? null;
  const [now, counts, ranges, last30, modes, last] = await Promise.all([
    practicingNow(vctx, mine, f),
    dayCounts(db, uid, game.id, vctx.user.tz, f),
    rangeRows(db, uid, game.id, vctx.user.tz, f, { seasonStart: season }),
    breakdowns(db, uid, game.id, ref, f),
    modeRows(db, uid, game.id, f),
    lastGames(db, uid, game.id, f),
  ]);
  const fix = (m) => (mine ? m : retarget(m, base));
  return overviewBody({ ref, base, mine, tz: vctx.user.tz, f, range: vctx.url.searchParams.get("range"), nowRow: now, counts, ranges, last30, modes, last, fix, allGames: mine ? "/games" : `${base}/games`, planHref: mine ? "/plan" : null });
}

// /profile is only the signed-out example now: signed in, your profile is
// /u/<username> like everyone else's, and these paths forward to where each
// page lives now. Accounts that haven't picked a username have no /u page
// yet and stay on /profile.
const ownBase = (ctx) => (ctx.user.username ? `/u/${ctx.user.username}` : "/profile");
const FORWARD = { goals: "/plan?h=*#goals", cues: "/plan?h=*#cues", progress: "/games" };

function show(tab) {
  return async (ctx) => {
    // Signed out: a made-up example, never the owner's data.
    if (!ctx.signedIn) return tab === "games" ? example(ctx) : redirect(PATHS.games);
    const q = ctx.url.searchParams;
    const to = FORWARD[tab] ?? (tab === "games" && (q.has("f") || q.has("before") || q.has("reviewed")) ? "/games" : null);
    if (to) return redirect(to.includes("#") ? to : to + ctx.url.search, { "cache-control": "no-store" });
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
// Games and Analysis share one page (Hayden 2026-12-19): the list, and when
// your cues and goals go best, as two views under one name.
export const HISTORY_NAME = "History";
const historyTabs = (view) => html`<div class="bar"><div class="tabs"><a href="/games"${view === "games" ? raw(' class="on" aria-current="true"') : ""}>Games</a><a href="/games?view=analysis"${view === "analysis" ? raw(' class="on" aria-current="true"') : ""}>Analysis</a></div></div>`;
export const gamesPage = async (ctx) => {
  if (!ctx.signedIn) return redirect(PATHS.games);
  const analysis = ctx.url.searchParams.get("view") === "analysis";
  const inner = analysis ? await analysisView(ctx) : ownLinks((await SECTIONS.games.section(ctx)).body);
  return page(ctx, { title: HISTORY_NAME, heading: HISTORY_NAME, actions: html`<a class="btn solid" href="/log">+ Log a game</a>`, body: html`${historyTabs(analysis ? "analysis" : "games")}${inner}` });
};
// /goals and /cues were lists of what the Practice plan now shows (Hayden,
// 2026-12-18): old links and bookmarks land on the Everything view, with the
// old filters carried over (archived/hide-completed and the cue filters).
const planLens = (key) => async (ctx) => {
  if (!ctx.signedIn) return redirect(PATHS[key]);
  const q = ctx.url.searchParams;
  const u = new URLSearchParams({ h: "*" });
  if (key === "goals" && q.get("archived") === "1") u.set("goals", "archived");
  if (key === "cues") {
    if (q.get("archived") === "1") u.set("cues", "archived");
    else if (q.get("review") === "1") u.set("cues", "review");
    for (const k of ["with", "vs", "map", "q", "owes"]) if (q.get(k)) u.set(k, q.get(k));
    if (q.get("me")) u.set("h", q.get("me"));
  }
  return redirect(`/plan?${u}#${key}`, { "cache-control": "no-store" });
};
export const goalsPage = planLens("goals");
export const cuesPage = planLens("cues");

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
  const links = ownLinksBar({ base, fc, withCheckins, hasCoaching: !!cp });
  const sec = tab === "checkins" ? await checkins.section(ctx) : null;
  const main = tab === "home" ? await overview(ctx, base, true)
    : html`<p class="small"><a href="${base}">← Profile</a></p><section class="psec">${tab === "coaching"
      ? html`<span class="statline">Students see this when they open your invite link · <a href="/settings#coach-profile">Edit</a></span>${coachingTab(ctx, ref, cp)}`
      : html`<span class="statline">${plural((await profileCheckinCount(ctx)), "check-in")} · only you see these</span>${sec.body}`}</section>`;
  // The links sit in the banner's foot, not on a row of their own.
  const foot = html`${tab === "home" ? links : ""}${cp ? coachLine(ctx, ref, cp, new Set((await emblemTiers(ctx.db, ctx.game.id)).map((r) => r.division))) : ""}`;
  const body = html`${banner(ctx, account, ctx.user, badges, foot)}
${tab === "home" ? "" : links}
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
