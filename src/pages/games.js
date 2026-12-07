import { html, raw } from "../lib/html.js";
import { HttpError, redirect } from "../lib/http.js";
import { fmtDateTime, fmtPlayed } from "../lib/time.js";
import { deleteMatch, FILTERS, getMatch, listMatches } from "../data/matches.js";
import { listPatches, liveToReviewCount, newerGames, nextWipe, replayState } from "../data/patches.js";
import { replayLine, replayTag, wipeNotice } from "./patches.js";
import { cueSentence, gradeTag, lessonSummary } from "./cue-bits.js";
import { heroFace, mapImage, meter, modeIcon, page, partTags, statusTag } from "./layout.js";
import { GRADE_ICONS, STACK_ICONS } from "../icons.js";
import { stackName } from "./log.js";

const FILTER_LABELS = { all: "All", to_review: "To review", owes_grades: "Owes cue grades", reviewed: "Reviewed", imported: "Imported" };

// One game per row, laid out like the in-game match history: day over
// time, the map's banner with its name and mode on it, one hero per line
// (portrait, name, parts, goal counts), status tags stacked. The whole row opens the
// game (/app.js); the date is the real link. Also used by the example
// profile, whose rows have no href.
export const gamesTable = (rows) => html`<table class="games">
<thead><tr><th>Played</th><th>Map</th><th>Queue</th><th>Heroes</th><th>Goal</th><th>Status</th></tr></thead>
<tbody>${rows.map((g) => html`<tr${g.href ? raw(' class="rowlink"') : ""}>
  <td class="when">${g.href ? html`<a class="stretch" href="${g.href}">${g.played.day}</a>` : g.played.day}<span>${g.played.time}</span></td>
  <td class="map"><div class="banner">${g.mapImg}<div><b>${g.map}</b><span>${g.modeIcon ?? ""}${g.mode}</span></div></div></td>
  <td class="queue">${g.queue ? html`<b class="q-${g.queue.toLowerCase().replace(/\s+/g, "")}">${g.queue}</b>` : ""}<span>${g.format ?? ""}${g.stack ? html`<span class="stack">${raw(STACK_ICONS[g.stack.n > 1 ? "group" : "solo"])}${g.stack.label}</span>` : ""}</span></td>
  <td class="heroes"><div class="hero-lines">${g.heroes.map((h) => html`<div>${h.face}${h.parts}<span class="goal-inline">${heroGoal(h)}</span></div>`)}</div></td>
  <td class="goals"><div class="hero-lines">${g.heroes.map((h) => html`<div>${heroGoal(h)}</div>`)}</div></td>
  <td><div class="tag-stack">${g.tags}${g.cues ? cueStrip(g.cues, g.lessons) : ""}</div></td>
</tr>`)}</tbody></table>`;

// Goal counts get their own column on desktop, one line per hero lined up
// with the Heroes column; phones hide it and show the count inline instead.
const heroGoal = (h) => (h.goal ? goalCount(h.goal) : h.counts ? html`<span class="num muted small">${h.counts}</span>` : "");

// A hero's goal count against the goal's target: green with a check when
// the game reached it, plain when it didn't, and a thin meter with the
// target tick under the numbers.
export function goalCount({ correct, total, target }) {
  const p = total ? Math.round((100 * correct) / total) : 0;
  const hit = target != null && p >= target;
  return html`<span class="gcount${hit ? " hit" : ""}" title="${correct} of ${total} (${p}%)${target != null ? ` · target ${target}%` : ""}"><span class="num">${hit ? raw(GRADE_ICONS.applied) : ""}${correct}/${total}</span><span class="gmeter"><i style="width:${p}%"></i>${target != null ? html`<b style="left:${target}%"></b>` : ""}</span></span>`;
}

// What the review found, in place of a "reviewed" tag: one square per cue
// that came up, sorted and colored Missed..Automatic; cues that
// didn't come up are left out. Lessons the review saved sit under it.
const GRADE_LABEL = { missed: "Missed", late: "Late", applied: "Applied", automatic: "Automatic" };
export function cueStrip(cues, lessons = null) {
  const order = Object.keys(GRADE_LABEL);
  const came = cues.filter((c) => GRADE_LABEL[c.grade]).sort((a, b) => order.indexOf(a.grade) - order.indexOf(b.grade));
  const label = came.length ? came.map((c) => `${GRADE_LABEL[c.grade]}: ${c.text}`).join("\n") : "No cues came up";
  return html`<div class="outcome"><div class="cstrip" role="img" aria-label="${label}" title="${label}">${came.length
    ? came.map((c) => html`<i class="g-${c.grade}"></i>`)
    : html`<span class="faint small">no cues</span>`}</div>${lessons && (lessons.added || lessons.sharpened) ? html`<span class="lesson-note">${[
      lessons.added && `+${lessons.added} cue${lessons.added > 1 ? "s" : ""}`,
      lessons.sharpened && `${lessons.sharpened} sharpened`,
    ].filter(Boolean).join(" · ")}</span>` : ""}</div>`;
}

// st: the game's replay state (src/data/patches.js); its tag shows only
// while the game still needs reviewing.
function statusTags(m, st = null, tz = "UTC") {
  const open = !m.reviewed_at || m.open_gaps > 0;
  return [
    m.source === "owdb" && statusTag("imported", "", "imported", { short: "imported" }),
    m.reviewed_at && !(m.open_gaps > 0) ? statusTag("reviewed", "good", "reviewed", { short: "reviewed" }) : statusTag("to_review", "accent", "to review", { short: "review" }),
    m.open_gaps > 0 && statusTag("owes", "bad", `owes ${m.open_gaps} grade${m.open_gaps > 1 ? "s" : ""}`, { short: `owes ${m.open_gaps}` }),
    open && replayTag(st, tz),
  ].filter(Boolean);
}

// The Queue column: Competitive / Quick Play / Stadium over the format and
// group size, as the in-game history labels them.
export const queueCell = (ref, m) => ({
  queue: ref.byId.get(m.mode_id)?.slug === "stadium" ? "Stadium" : m.competitive == null ? null : m.competitive ? "Competitive" : "Quick Play",
  format: m.format_id ? ref.name(m.format_id) : null,
  stack: m.stack_size ? { n: m.stack_size, label: stackName(m.stack_size) } : null,
});

export const queueLine = (ref, m) => {
  const q = queueCell(ref, m).queue;
  const rest = [m.format_id ? ref.name(m.format_id) : null, ref.name(m.mode_id)].filter(Boolean).join(" · ");
  return q ? html`<b class="q-${q.toLowerCase().replace(/\s+/g, "")}">${q}</b>${rest ? ` · ${rest}` : ""}` : rest;
};

// The Games tab of the profile.
export async function section(ctx) {
  const filter = FILTERS[ctx.url.searchParams.get("f")] ? ctx.url.searchParams.get("f") : "all";
  const before = ctx.url.searchParams.get("before");
  const ref = await ctx.ref();
  const { rows, more } = await listMatches(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, filter, before });
  const patches = await listPatches(ctx.db, ctx.game.id);
  const next = nextWipe(patches);
  const live = next && (filter === "all" || filter === "to_review" || filter === "owes_grades") && !before
    ? await liveToReviewCount(ctx.db, ctx.game, ctx.user.id, patches, FILTERS.to_review) : 0;
  const tz = ctx.user.tz;
  // After a review the player lands here, on what's left to review.
  const doneId = ctx.url.searchParams.get("reviewed");
  const done = doneId && (await ctx.db.prepare("SELECT map_id FROM matches WHERE id = ? AND user_id = ?").bind(doneId, ctx.user.id).first());
  const body = html`
${done && html`<div class="notice ok" role="status">Review saved for ${ref.name(done.map_id)}.${filter === "to_review" && !rows.length ? " Nothing else to review." : ""}</div>`}
${wipeNotice(next, live, tz)}
<div class="bar"><div class="tabs">${Object.entries(FILTER_LABELS).filter(([k]) => ctx.signedIn || (k !== "to_review" && k !== "owes_grades")).map(([k, label]) => html`<a href="/profile?f=${k}"${k === filter ? raw(' class="on"') : ""}>${label}</a>`)}</div></div>
${rows.length ? html`${gamesTable(rows.map((m) => ({
    href: `/games/${m.id}`,
    played: fmtPlayed(m.played_at, tz),
    map: ref.name(m.map_id),
    mapImg: mapImage(ref, m.map_id),
    mode: ref.name(m.mode_id),
    modeIcon: modeIcon(ref, m.mode_id),
    ...queueCell(ref, m),
    heroes: m.heroes.map((h) => ({ face: heroFace(ref, h.hero_id), parts: partTags(ref, h.parts), counts: h.total != null ? `${h.correct}/${h.total}` : null })),
    tags: statusTags(m, replayState(ctx.game, patches, m), tz),
  })))}` : html`<div class="empty">No games here.</div>`}
${more && html`<a class="small" href="/profile?f=${filter}&before=${encodeURIComponent(more)}">Older games →</a>`}`;
  return { body, stat: "newest first" };
}

async function loadMatch(ctx) {
  const m = await getMatch(ctx.db, ctx.user.id, ctx.params.id);
  if (!m || m.game_id !== ctx.game.id) throw new HttpError(404, "No such game.");
  return m;
}

export async function show(ctx) {
  const m = await loadMatch(ctx);
  const ref = await ctx.ref();
  const tz = ctx.user.tz;
  const st = replayState(ctx.game, await listPatches(ctx.db, ctx.game.id), m);
  const line = replayLine(st, tz, { hasCode: !!m.replay_code, newer: st?.state === "wiped" ? 0 : await newerGames(ctx.db, m) });
  m.open_gaps = m.gaps.filter((g) => !g.closed).length;
  const allies = m.others.filter((o) => o.side === "ally");
  const enemies = m.others.filter((o) => o.side === "enemy");
  const side = (list) => (list.length ? html`<div class="herolist">${list.map((o) => heroFace(ref, o.hero_id, "sm"))}</div>` : html`<span class="faint">not logged</span>`);
  const body = html`
<div class="narrow">
<div class="map-banner">${mapImage(ref, m.map_id)}</div>
<div class="row small muted"><span><span class="num">${fmtDateTime(m.played_at, tz)}</span> · ${queueLine(ref, m)}</span> ${statusTags(m, st, tz)}</div>
<div class="grid2">
  <section class="panel"><dl class="kv">
    ${ctx.user.track_results && m.result ? html`<dt>Result</dt><dd>${m.result}</dd>` : ""}
    ${m.stack_size && html`<dt>Group</dt><dd><span class="stack">${raw(STACK_ICONS[m.stack_size > 1 ? "group" : "solo"])}${stackName(m.stack_size)}</span></dd>`}
    <dt>Replay</dt><dd>${m.replay_code ? html`<span class="mono">${m.replay_code}</span> <br>` : html`<span class="faint">no code saved</span><br>`}<span class="faint small">${line}</span></dd>
    ${m.reviewed_at && html`<dt>Reviewed</dt><dd>${fmtDateTime(m.reviewed_at, tz)}</dd>`}
  </dl></section>
  <section class="panel"><dl class="kv"><dt>With</dt><dd>${side(allies)}</dd><dt>Against</dt><dd>${side(enemies)}</dd></dl></section>
</div>
<section class="panel">
  <div class="panel-h"><span class="num-tag">A</span><h2>Goals</h2></div>
  ${m.heroes.map((h) => html`<div class="goal-row">
    <div class="what"><span class="small muted hero-line">${heroFace(ref, h.hero_id)}${partTags(ref, h.parts)}</span>
      ${h.goal_id ? html`<a href="/goals/${h.goal_id}" style="font-size:16px;font-weight:600;color:var(--text)">${h.goal_title}</a>` : html`<span class="faint">no goal</span>`}
      ${h.note && html`<span class="note small">${h.note}</span>`}</div>
    <div style="min-width:140px">${h.goal_id ? meter(h.correct ?? 0, h.total ?? 0) : ""}</div>
  </div>`)}
</section>
<section class="panel">
  <div class="panel-h"><span class="num-tag">B</span><h2>Cues</h2></div>
  ${m.grades.length || m.open_gaps ? html`${m.grades.map((g) => html`<div class="cue-row"><a class="cue-text" style="color:var(--text);text-decoration:none" href="/cues/${g.cue_id}">${cueSentence(g)}</a><div>${gradeTag(g.grade)}</div></div>`)}
  ${m.gaps.filter((g) => !g.closed).map((g) => html`<div class="cue-row"><span class="cue-text">${cueSentence(g)}</span><div><span class="tag bad">owed</span></div></div>`)}` : html`<span class="small faint">No cues graded.</span>`}
</section>
<section class="panel">
  <div class="panel-h"><span class="num-tag">C</span><h2>Lessons</h2></div>
  ${m.lessons.length ? html`<div class="lessons">${m.lessons.map((l) => lessonSummary(ref, l))}</div>` : html`<span class="small faint">None yet.</span>`}
</section>
${m.legacy_note && html`<section class="panel"><h2>Old tracker note</h2><div class="note">${m.legacy_note}</div></section>`}
${ctx.signedIn && html`<form method="post" action="/games/${m.id}/delete" class="row"><button class="btn danger">Delete this game</button>
<span class="small faint">Removes its heroes, counts, grades and lesson. Cue schedules are recomputed.</span></form>`}
</div>`;
  return page(ctx, {
    title: ref.name(m.map_id),
    heading: ref.name(m.map_id),
    crumb: [["/profile", "Profile"], ["/profile", "Games"]],
    actions: ctx.signedIn && html`<a class="btn" href="/games/${m.id}/edit">Edit</a><a class="btn solid" href="/games/${m.id}/review">Review</a>`,
    body,
  });
}

export async function remove(ctx) {
  await loadMatch(ctx);
  await deleteMatch(ctx.db, ctx.user.id, ctx.params.id);
  return redirect("/profile");
}
