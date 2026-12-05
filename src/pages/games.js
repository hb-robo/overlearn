import { html, raw } from "../lib/html.js";
import { HttpError, redirect } from "../lib/http.js";
import { fmtDate, fmtDateTime } from "../lib/time.js";
import { deleteMatch, FILTERS, getMatch, listMatches, replayDeadline } from "../data/matches.js";
import { cueSentence, gradeTag } from "./cue-bits.js";
import { heroName, meter, page, partTags } from "./layout.js";

const FILTER_LABELS = { all: "All", to_review: "To review", owes_grades: "Owes cue grades", reviewed: "Reviewed", imported: "Imported" };

function statusTags(m) {
  return [
    m.source === "owdb" && html`<span class="tag">imported</span>`,
    m.reviewed_at ? html`<span class="tag good">reviewed</span>` : m.source === "app" && html`<span class="tag accent">to review</span>`,
    m.open_gaps > 0 && html`<span class="tag bad">owes ${m.open_gaps} grade${m.open_gaps > 1 ? "s" : ""}</span>`,
  ].filter(Boolean).map((t) => html`${t} `);
}

const queueLine = (ref, m) =>
  [m.competitive == null ? null : m.competitive ? "Competitive" : "Quick Play", m.format_id ? ref.name(m.format_id) : null, ref.name(m.mode_id)].filter(Boolean).join(" · ");

export async function list(ctx) {
  const filter = FILTERS[ctx.url.searchParams.get("f")] ? ctx.url.searchParams.get("f") : "all";
  const before = ctx.url.searchParams.get("before");
  const ref = await ctx.ref();
  const { rows, more } = await listMatches(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, filter, before });
  const tz = ctx.user.tz;
  const body = html`
<div class="tabs">${Object.entries(FILTER_LABELS).map(([k, label]) => html`<a href="/games?f=${k}"${k === filter ? raw(' class="on"') : ""}>${label}</a>`)}</div>
${rows.length ? html`<table>
<thead><tr><th>Played</th><th>Map</th><th>Heroes · goal counts</th><th>Status</th></tr></thead>
<tbody>${rows.map((m) => html`<tr>
  <td class="num"><a href="/games/${m.id}">${fmtDateTime(m.played_at, tz)}</a></td>
  <td><span style="font:600 15px var(--cond);letter-spacing:.05em;text-transform:uppercase">${ref.name(m.map_id)}</span> <span class="tiny mono faint">${ref.name(m.mode_id)}</span></td>
  <td><div class="herolist">${m.heroes.map((h, i) => html`<span>${i ? html`<span class="arrow">→</span>` : ""}${heroName(ref, h.hero_id)}${partTags(ref, h.parts)}${h.total != null ? html` <span class="num muted small">${h.correct}/${h.total}</span>` : ""}</span>`)}</div></td>
  <td>${statusTags(m)}${ctx.signedIn && !m.reviewed_at && m.source === "app" ? html`<a class="small" href="/games/${m.id}/review">Review →</a>` : ""}</td>
</tr>`)}</tbody></table>` : html`<div class="empty">No games here.</div>`}
${more && html`<a class="small" href="/games?f=${filter}&before=${encodeURIComponent(more)}">Older games →</a>`}`;
  return page(ctx, {
    title: "Games",
    heading: "Games",
    eyebrow: `${ctx.game.name} · newest first`,
    actions: ctx.signedIn && html`<a class="btn solid" href="/log">Log a match</a>`,
    body,
  });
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
  const deadline = await replayDeadline(ctx.db, ctx.game, m);
  m.open_gaps = m.gaps.filter((g) => !g.closed).length;
  const allies = m.others.filter((o) => o.side === "ally");
  const enemies = m.others.filter((o) => o.side === "enemy");
  const side = (list) => (list.length ? html`<div class="herolist">${list.map((o) => heroName(ref, o.hero_id))}</div>` : html`<span class="faint">not logged</span>`);
  const body = html`
<div class="narrow">
<div class="row small muted"><span class="mono">${fmtDateTime(m.played_at, tz)} · ${queueLine(ref, m)}</span> ${statusTags(m)}</div>
<div class="grid2">
  <section class="panel"><dl class="kv">
    ${ctx.user.track_results && m.result ? html`<dt>Result</dt><dd>${m.result}</dd>` : ""}
    ${m.stack_size && html`<dt>Stack</dt><dd>${m.stack_size === 1 ? "solo" : m.stack_size}</dd>`}
    <dt>Replay</dt><dd>${m.replay_code ? html`<span class="mono">${m.replay_code}</span> <span class="faint small">${
      !deadline ? "" : deadline.at == null ? "valid until the next wiping patch" : Date.parse(deadline.at) < Date.now() ? `expired ${fmtDate(deadline.at, tz)}` : `valid until ${fmtDate(deadline.at, tz)}`
    }</span>` : html`<span class="faint">none</span>`}</dd>
    ${m.reviewed_at && html`<dt>Reviewed</dt><dd>${fmtDateTime(m.reviewed_at, tz)}</dd>`}
  </dl></section>
  <section class="panel"><dl class="kv"><dt>With</dt><dd>${side(allies)}</dd><dt>Against</dt><dd>${side(enemies)}</dd></dl></section>
</div>
<section class="panel">
  <div class="panel-h"><span class="num-tag">A</span><h2>Goals</h2></div>
  ${m.heroes.map((h) => html`<div class="goal-row">
    <div class="what"><span class="small muted">${heroName(ref, h.hero_id)}${partTags(ref, h.parts)}</span>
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
  <div class="panel-h"><span class="num-tag">C</span><h2>Lesson</h2></div>
  ${m.lesson ? html`<div class="lesson-now"><div style="display:flex;flex-direction:column;gap:2px"><span class="tiny mono" style="color:var(--accent)">${m.lesson.kind === "new" ? "new cue" : "sharpened cue"}</span><span>${cueSentence(m.lesson)}</span>${
    m.lesson.kind === "sharpen" && m.lesson.before_then ? html`<span class="was">${cueSentence({ if_text: m.lesson.before_if, then_text: m.lesson.before_then })}</span>` : ""
  }</div></div>` : html`<span class="small faint">None yet.</span>`}
</section>
${m.legacy_note && html`<section class="panel"><h2>Old tracker note</h2><div class="note">${m.legacy_note}</div></section>`}
${ctx.signedIn && html`<form method="post" action="/games/${m.id}/delete" class="row"><button class="btn danger">Delete this game</button>
<span class="small faint">Removes its heroes, counts, grades and lesson. Cue schedules are recomputed.</span></form>`}
</div>`;
  return page(ctx, {
    title: ref.name(m.map_id),
    heading: ref.name(m.map_id),
    eyebrow: "Game",
    actions: ctx.signedIn && html`<a class="btn" href="/games/${m.id}/edit">Edit</a><a class="btn solid" href="/games/${m.id}/review">Review</a>`,
    body,
  });
}

export async function remove(ctx) {
  await loadMatch(ctx);
  await deleteMatch(ctx.db, ctx.user.id, ctx.params.id);
  return redirect("/games");
}
