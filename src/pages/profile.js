// The profile: who the player is (game account banner, @username, Twitch,
// banner goal, current ranks), then their games, goals, cues and
// check-ins as tabs. Check-ins show only to the signed-in owner, and only
// while they're turned on in settings.
import { html, raw } from "../lib/html.js";
import { redirect } from "../lib/http.js";
import { fmtDate } from "../lib/time.js";
import { emblemTiers, isStale, refreshAccount, shownAccount } from "../data/accounts.js";
import { profileCounts } from "../data/profile.js";
import { fallbackUsername } from "../lib/textcheck.js";
import { BADGE_ICONS, ROLE_ICONS } from "../icons.js";
import { BADGES, badgesFor } from "../data/badges.js";
import * as checkins from "./checkins.js";
import * as cues from "./cues.js";
import * as games from "./games.js";
import * as goals from "./goals.js";
import * as progress from "./progress.js";
import { page } from "./layout.js";
import { example } from "./example.js";
import { profileNotice } from "./private-bits.js";
import { coachProfile } from "../data/coaching.js";
import { coachingTab, coachLine } from "./coach-bits.js";

export const PATHS = { games: "/profile", goals: "/profile/goals", cues: "/profile/cues", progress: "/profile/progress", checkins: "/profile/checkins", coaching: "/profile/coaching" };
const SECTIONS = { games, goals, cues, progress, checkins };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const join = (parts) => parts.filter(Boolean).join(" · ");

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

// /profile is only the signed-out example now: signed in, your profile is
// /u/<username> like everyone else's, and these paths forward there.
// Accounts that haven't picked a username have no /u page yet and stay on /profile.
const ownBase = (ctx) => (ctx.user.username ? `/u/${ctx.user.username}` : "/profile");

function show(tab) {
  return async (ctx) => {
    // Signed out: a made-up example, never the owner's data.
    if (!ctx.signedIn) return tab === "checkins" || tab === "progress" ? redirect(PATHS.games) : example(ctx, tab);
    if (!ctx.user.username) return ownProfile(ctx, tab);
    return redirect(ownBase(ctx) + PATHS[tab].slice("/profile".length) + ctx.url.search, { "cache-control": "no-store" });
  };
}

// Your own profile at /u/<username>: the owner's renderers with edit
// controls, check-ins and coaching, plus follower counts. The section
// markup links to /profile/..., so those links are pointed at your /u page.
export async function ownProfile(ctx, tab, followBar = "") {
  const base = ownBase(ctx);
  const withCheckins = !!ctx.user.track_checkins;
  if (tab === "checkins" && !withCheckins) return redirect(base);
  if (tab === "coaching" && !ctx.user.is_coach) return redirect(base);
  const [counts, account, badges, cp, ref] = await Promise.all([
    profileCounts(ctx.db, ctx.user.id, ctx.game.id),
    shownAccount(ctx.db, ctx.user.id, ctx.game.id),
    badgesFor(ctx.db, ctx.user),
    ctx.user.is_coach ? coachProfile(ctx.db, ctx.user.id, ctx.game.id) : null,
    ctx.user.is_coach ? ctx.ref() : null,
  ]);
  const sec = tab === "coaching"
    ? { body: coachingTab(ctx, ref, cp), stat: html`Students see this when they open your invite link · <a href="/settings#coach-profile">Edit</a>` }
    : await SECTIONS[tab].section(ctx);
  // Keep the banner fresh without making the page wait for it.
  if (account && isStale(account) && ctx.waitUntil && ctx.gameModule?.profileSource === "overfast") {
    ctx.waitUntil(refreshAccount(ctx.db, account, { gameId: ctx.game.id, base: ctx.env.OVERFAST_URL || undefined, fetchImpl: ctx.env.FETCH }));
  }
  const g = counts.goals, c = counts.cues;
  const tabs = [
    ...(cp ? [["coaching", "Coaching", 0, "", sec.stat ?? ""]] : []),
    ["games", "Games", ctx.signedIn ? counts.toReview : 0, ctx.signedIn && counts.toReview ? `${plural(counts.toReview, "game")} to review or owing cue grades` : "", join([plural(counts.games, "game"), "newest first"])],
    ["goals", "Goals", 0, "", join([`${g.active ?? 0} active`, g.queued && `${g.queued} queued`, g.done && `${g.done} done`])],
    ["cues", "Cues", 0, "", join([plural(Object.values(c).reduce((a, b) => a + b, 0), "cue"), c.learning && `${c.learning} learning`, c.learned && `${c.learned} learned`, c.suggested && `${c.suggested} suggested`])],
    ["progress", "Progress", 0, "", sec.stat ?? ""],
    ...(withCheckins ? [["checkins", "Check-ins", 0, "", join([plural(counts.checkins, "check-in"), "only you see these"])]] : []),
  ];
  const stat = tabs.find((t) => t[0] === tab)[4];
  const body = html`${banner(ctx, account, ctx.user, badges, cp ? coachLine(ctx, ref, cp, new Set((await emblemTiers(ctx.db, ctx.game.id)).map((r) => r.division))) : "")}
${followBar}
${profileNotice(ctx, account)}
${tabNav(tabs, tab)}
<section class="psec"><span class="statline">${stat}</span>${sec.body}</section>`;
  const name = account?.name ?? ctx.user.display_name;
  const mine = raw(String(body).replace(/(href|action)="\/profile(?=[/?#"])/g, `$1="${base}`));
  return page(ctx, { title: tab === "games" ? name : `${name} · ${tabs.find((t) => t[0] === tab)[1]}`, body: mine });
}

export const gamesTab = show("games");
export const goalsTab = show("goals");
export const cuesTab = show("cues");
export const progressTab = show("progress");
export const checkinsTab = show("checkins");
export const coachingPage = show("coaching");
