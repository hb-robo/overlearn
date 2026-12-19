// The two pieces of a profile page that the real profile (profile.js,
// players.js) and the signed-out example (example.js) both draw, so the
// example can't drift from the page it stands for (Hayden, 2026-12-15).
// Each takes already-loaded data: the callers differ only in where it
// comes from (the database, or the example's made-up games).
import { html } from "../lib/html.js";
import { calendarHeatmap } from "./calendar-bits.js";
import { lastGamesTable, profileFilter, summaryStrip } from "./summary-bits.js";

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Practicing now beside the calendar, then the last 10 games.
// nowRow: the focus goal, already drawn. fix: rewrites links in the games
// table for someone else's profile. allGames: where "All games" goes;
// planHref: the "Practice plan" link (your own profile only).
export function overviewBody({ ref, base, mine, tz, f, range, nowRow, counts, ranges, last30, modes, last, fix = (m) => m, allGames, planHref = null, nowMs = Date.now() }) {
  const strip = summaryStrip({ range, ranges, ref, last30, modes });
  const bar = profileFilter({ action: base, f, range, ranges });
  const mode = f.q === "all" ? null : f.q;
  return html`<section class="psec"><div class="panel-h"><h2>Practicing now</h2>${planHref ? html`<span class="aside"><a href="${planHref}">Practice plan</a></span>` : ""}${bar}</div><div class="pn-row"><div class="pn-goal m-${mode ?? "any"}">${nowRow}${strip}</div>${calendarHeatmap(counts, { tz, mode, nowMs })}</div></section>
<section class="psec"><div class="panel-h"><h2>Last 10 games</h2><span class="aside"><a href="${allGames}">All games</a></span></div>${fix(lastGamesTable(ref, last, { mine, tz }))}</section>`;
}

// Follow, Suggest and the counts under another player's banner. The
// example passes demo: both buttons go to the login page.
export function followBar({ base, following, mayJoin, fc, demo = false }) {
  const login = `/login?next=${encodeURIComponent(base)}`;
  return html`<div class="follow-bar">
  ${demo ? html`<a class="btn sm accent" href="${login}">Follow</a>` : html`<form method="post" action="${base}/${following ? "unfollow" : "follow"}"><button class="btn sm${following ? "" : " accent"}"${following ? html` title="Unfollow"` : ""}>${following ? "Following" : "Follow"}</button></form>`}
  ${mayJoin && html`<a class="btn sm${following ? " accent" : ""}" href="${demo ? login : `${base}/suggest`}">Suggest a goal or cue</a>`}
  <span class="small muted">${demo ? html`${plural(fc.followers, "follower")} · ${fc.following} following` : html`<a href="${base}/followers">${plural(fc.followers, "follower")}</a> · <a href="${base}/following">${fc.following} following</a>${following ? " · their recent games show on your home page" : ""}`}</span></div>`;
}

// Your own profile's links: follower counts on the left, Check-ins,
// Coaching and Edit profile on the right. The example passes demo: every
// link goes to the login page.
export function ownLinksBar({ base, fc, withCheckins, hasCoaching, demo = false }) {
  const to = (path) => (demo ? `/login?next=${encodeURIComponent(base)}` : path);
  return html`<div class="own-links"><span class="muted">${fc ? html`<a href="${to(`${base}/followers`)}">${plural(fc.followers, "follower")}</a> · <a href="${to(`${base}/following`)}">${fc.following} following</a> · ` : ""}<a href="${to("/players")}">Find a player</a></span><span class="ol-btns">${withCheckins ? html`<a class="btn sm" href="${to(`${base}/checkins`)}">Check-ins</a>` : ""}${hasCoaching ? html`<a class="btn sm" href="${to(`${base}/coaching`)}">Coaching</a>` : ""}<a class="btn sm" href="${to("/settings#profile")}">Edit profile</a></span></div>`;
}
