// Other players' profiles: /u/<username> (the same banner and Games, Goals,
// Cues and Progress tabs as your own, read-only) and /players, a search by
// @username or BattleTag. Check-ins and win/loss are never shown here.
//
// The tab sections are the owner's own renderers, so they run against a
// copy of the request context with the player as the user and nobody
// signed in (no edit buttons). They link to the owner's own pages, so
// links are pointed at /u/<username> afterwards, and links to a single
// game, goal or cue (owner-only pages) are dropped.
import { html, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { emblemTiers, isStale, refreshAccount, shownAccount } from "../data/accounts.js";
import { badgesFor } from "../data/badges.js";
import { coachProfile } from "../data/coaching.js";
import { loadRef } from "../data/ref.js";
import { follow, followCounts, followedGames, followList, isFollowing, suggestions, unfollow } from "../data/follows.js";
import { mayView, newestPlayers, playerByUsername, profileCounts, searchPlayers } from "../data/profile.js";
import * as cues from "./cues.js";
import * as games from "./games.js";
import * as goals from "./goals.js";
import * as progress from "./progress.js";
import { coachLine } from "./coach-bits.js";
import { initialPic, who } from "./coach.js";
import { fmtDate } from "../lib/time.js";
import { heroFace, mapThumb, page } from "./layout.js";
import { banner, ownProfile } from "./profile.js";

const SECTIONS = { games, goals, cues, progress };
const LABELS = { games: "Games", goals: "Goals", cues: "Cues", progress: "Progress" };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const join = (parts) => parts.filter(Boolean).join(" · ");

// Rewrites the section's own-profile links for someone else's page.
export function retarget(markup, base) {
  return raw(
    String(markup)
      .replace(/(href|action)="\/profile/g, `$1="${base}`)
      .replace(/ href="\/(?:games|goals|cues)\/[0-9A-Z]{26}[^"]*"/g, ""),
  );
}

function view(tab) {
  return async (ctx) => {
    const subject = await playerByUsername(ctx.db, ctx.params.id);
    if (!subject || !(await mayView(ctx.db, ctx.user.id, subject, ctx.game.id))) {
      throw new HttpError(404, "There's no public profile with that username.");
    }
    const base = `/u/${subject.username}`;
    // Your own profile is the full one, with follower counts instead of a Follow button.
    if (subject.id === ctx.user.id) {
      const fc = await followCounts(ctx.db, subject.id);
      return ownProfile(ctx, tab, html`<p class="follow-bar small muted"><a href="${base}/followers">${plural(fc.followers, "follower")}</a> · <a href="${base}/following">${fc.following} following</a></p>`);
    }
    if (tab === "coaching" || tab === "checkins") throw new HttpError(404, "There's no such page.");
    let ref;
    const vctx = { ...ctx, user: subject, signedIn: false, ref: () => (ref ??= loadRef(ctx.db, ctx.game.id, ctx.gameModule, subject.id)) };
    const [counts, account, badges, cp, following, fc] = await Promise.all([
      profileCounts(ctx.db, subject.id, ctx.game.id),
      shownAccount(ctx.db, subject.id, ctx.game.id),
      badgesFor(ctx.db, subject),
      subject.is_coach ? coachProfile(ctx.db, subject.id, ctx.game.id) : null,
      isFollowing(ctx.db, ctx.user.id, subject.id),
      followCounts(ctx.db, subject.id),
    ]);
    const sec = await SECTIONS[tab].section(vctx);
    if (account && isStale(account) && ctx.waitUntil && ctx.gameModule?.profileSource === "overfast") {
      ctx.waitUntil(refreshAccount(ctx.db, account, { gameId: ctx.game.id, base: ctx.env.OVERFAST_URL || undefined, fetchImpl: ctx.env.FETCH }));
    }
    const g = counts.goals, c = counts.cues;
    const stats = {
      games: join([plural(counts.games, "game"), "newest first"]),
      goals: join([`${g.active ?? 0} active`, g.queued && `${g.queued} queued`, g.done && `${g.done} done`]),
      cues: join([plural(Object.values(c).reduce((a, b) => a + b, 0), "cue"), c.learning && `${c.learning} learning`, c.learned && `${c.learned} learned`]),
      progress: sec.stat ?? "",
    };
    const href = (k) => (k === "games" ? base : `${base}/${k}`);
    const nav = html`<nav class="ptabs" aria-label="Profile sections">${Object.entries(LABELS).map(([k, label]) => html`<a href="${href(k)}"${k === tab ? raw(' class="on" aria-current="page"') : ""}>${label}</a>`)}</nav>`;
    const line = cp ? coachLine(vctx, await ctx.ref(), cp, new Set((await emblemTiers(ctx.db, ctx.game.id)).map((r) => r.division))) : "";
    const followBar = html`<form class="follow-bar" method="post" action="${base}/${following ? "unfollow" : "follow"}">
  <button class="btn sm${following ? "" : " accent"}">${following ? "Unfollow" : "Follow"}</button>
  <span class="small muted"><a href="${base}/followers">${plural(fc.followers, "follower")}</a> · <a href="${base}/following">${fc.following} following</a>${following ? " · you follow them. Their recent games show on your home page." : ""}</span></form>`;
    const body = html`${banner(vctx, account, subject, badges, line)}
${followBar}
${nav}
<section class="psec"><span class="statline">${stats[tab]}</span>${retarget(sec.body, base)}</section>`;
    const name = account?.name ?? subject.display_name;
    return page(ctx, { title: tab === "games" ? name : `${name} · ${LABELS[tab]}`, body });
  };
}

export const gamesTab = view("games");
export const goalsTab = view("goals");
export const cuesTab = view("cues");
export const progressTab = view("progress");
// Only your own profile has these; for anyone else view() answers 404.
export const coachingTab = view("coaching");
export const checkinsTab = view("checkins");

export async function search(ctx) {
  const q = (ctx.url.searchParams.get("q") ?? "").trim().replace(/^@/, "").slice(0, 30);
  const rows = q.length >= 2 ? await searchPlayers(ctx.db, q, ctx.game.id, ctx.user.id) : null;
  const sugg = q ? [] : await suggestions(ctx.db, ctx.user.id, ctx.game.id);
  const body = html`
<form class="panel" method="get" action="/players" role="search">
  <label class="fields">Username or BattleTag<span class="row"><input class="inp" type="search" name="q" value="${q}" maxlength="30" placeholder="@username or BattleTag" autocomplete="off" spellcheck="false" autofocus><button class="btn solid">Search</button></span>
    <span class="small faint">Matches the start of a username or a shown BattleTag. Players who turned off Public profile in settings don't appear.</span></label>
</form>
${rows && (rows.length
    ? html`<section class="panel">${rows.map((r) => {
        const p = who(r);
        return html`<div class="coach-row">${initialPic(p.name)}<div class="grow"><b><a href="/u/${r.username}">${p.name}${p.number ? html`<span class="faint mono" style="font-weight:400">#${p.number}</span>` : ""}</a></b><span class="small muted">@${r.username}${r.is_coach ? " · Coach" : ""}</span></div></div>`;
      })}</section>`
    : html`<div class="empty">No public profiles start with "${q}".</div>`)}
${q && !rows ? html`<p class="small faint">Type at least 2 characters.</p>` : ""}
${!q && sugg.length ? html`<section class="panel"><div class="panel-h"><h2>People you may know</h2><span class="aside">Followed by players you follow.</span></div>${sugg.map((r) => personRow(r, "/players"))}</section>` : ""}`;
  return page(ctx, { title: "Find a player", eyebrow: "Players", heading: "Find a player", body });
}

// Home feed: the newest players as small profile cards linking to /u/<handle>.
// Signed-in only, because profiles can't be opened signed out. Renders
// nothing when nobody else qualifies.
export async function newPlayersFeed(ctx) {
  const rows = await newestPlayers(ctx.db, ctx.game.id, ctx.user.id);
  if (!rows.length) return "";
  return html`<section class="panel new-players" aria-labelledby="np-h">
  <h2 class="panel-h" id="np-h">New players</h2>
  <ul class="np-list">${rows.map((r) => {
    const p = who(r);
    return html`<li><a class="np-card" href="/u/${r.username}">${initialPic(p.name)}<span class="np-who"><b>${p.name}${p.number ? html`<span class="faint mono" style="font-weight:400">#${p.number}</span>` : ""}</b><span class="small muted">@${r.username}${r.is_coach ? " · Coach" : ""} · joined ${fmtDate(r.created_at, ctx.user.tz)}</span></span></a></li>`;
  })}</ul>
  <a class="small" href="/players">Find a player</a>
</section>`;
}

async function target(ctx) {
  const subject = await playerByUsername(ctx.db, ctx.params.id);
  if (!subject || !(await mayView(ctx.db, ctx.user.id, subject, ctx.game.id))) throw new HttpError(404, "There's no public profile with that username.");
  return subject;
}

// Lists post here too, so they send the page to come back to.
async function back(ctx, subject) {
  const to = (await readForm(ctx.request).catch(() => null))?.get("back") ?? "";
  return /^\/(u\/[A-Za-z0-9_]{3,20}(\/(followers|following))?|players)$/.test(to) ? to : `/u/${subject.username}`;
}

export async function followPlayer(ctx) {
  const subject = await target(ctx);
  await follow(ctx.db, ctx.user.id, subject.id);
  return redirect(await back(ctx, subject));
}

export async function unfollowPlayer(ctx) {
  const subject = await target(ctx);
  await unfollow(ctx.db, ctx.user.id, subject.id);
  return redirect(await back(ctx, subject));
}

// Home feed: recent games from players you follow (your coach included),
// linking to their profile. Renders nothing until you follow someone with
// a game. Shows the map, heroes and when, never a result or review.
export async function followingFeed(ctx) {
  const rows = await followedGames(ctx.db, ctx.user.id, ctx.game.id);
  if (!rows.length) return "";
  const ref = await ctx.ref();
  return html`<section class="panel following" aria-labelledby="fl-h">
  <h2 class="panel-h" id="fl-h">From players you follow</h2>
  <ul class="np-list">${rows.map((r) => {
    const p = who(r);
    return html`<li><a class="np-card" href="/u/${r.username}">${mapThumb(ref, r.map_id)}<span class="np-who"><b>${p.name}</b><span class="small muted">${ref.name(r.map_id)} · ${fmtDate(r.played_at, ctx.user.tz)}</span><span class="fl-heroes">${r.heroes.map((h) => heroFace(ref, h))}</span></span></a></li>`;
  })}</ul>
</section>`;
}

const personRow = (r, back) => {
  const p = who(r);
  return html`<div class="coach-row">${initialPic(p.name)}<div class="grow"><b><a href="/u/${r.username}">${p.name}${p.number ? html`<span class="faint mono" style="font-weight:400">#${p.number}</span>` : ""}</a></b><span class="small muted">@${r.username}${r.is_coach ? " · Coach" : ""}</span></div>
  <form method="post" action="/u/${r.username}/${r.i_follow ? "unfollow" : "follow"}"><input type="hidden" name="back" value="${back}"><button class="btn sm${r.i_follow ? "" : " accent"}">${r.i_follow ? "Unfollow" : "Follow"}</button></form></div>`;
};

function listView(dir) {
  return async (ctx) => {
    const subject = await target(ctx);
    const rows = (await followList(ctx.db, ctx.user.id, ctx.game.id, subject.id, dir)).filter((r) => r.id !== ctx.user.id);
    const own = subject.id === ctx.user.id;
    const name = own ? "You" : subject.display_name;
    const label = dir === "followers" ? "Followers" : "Following";
    const back = `/u/${subject.username}/${dir}`;
    const body = html`<p class="small muted"><a href="/u/${subject.username}">Back to ${own ? "your profile" : subject.display_name}</a> · <a href="/u/${subject.username}/${dir === "followers" ? "following" : "followers"}">${dir === "followers" ? "Following" : "Followers"}</a></p>
${rows.length ? html`<section class="panel">${rows.map((r) => personRow(r, back))}</section>`
    : html`<div class="empty">${dir === "followers" ? `Nobody follows ${own ? "you" : subject.display_name} yet.` : `${name} ${own ? "aren't" : "isn't"} following anyone yet.`}</div>`}
<p class="small faint">Players with a hidden profile aren't listed.</p>`;
    return page(ctx, { title: `${label} · ${subject.display_name}`, eyebrow: "Players", heading: label, body });
  };
}
export const followersList = listView("followers");
export const followingList = listView("following");
