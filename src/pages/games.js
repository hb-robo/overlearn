import { html, raw } from "../lib/html.js";
import { HttpError, redirect } from "../lib/http.js";
import { fmtDateTime, fmtPlayed } from "../lib/time.js";
import { deleteMatch, FILTERS, getMatch, listMatches, reviewExpected } from "../data/matches.js";
import { listPatches, liveToReviewCount, newerGames, nextWipe, replaySince, replayState } from "../data/patches.js";
import { replayTag, replayWarn, wipeNotice } from "./patches.js";
import { cueLine, cueParts, cueSentence } from "./cue-bits.js";
import { heroFace, mapBadge, mapImage, meter, modeIcon, page, partTags, portrait, statusTag } from "./layout.js";
import { GRADE_ICONS, STACK_ICONS } from "../icons.js";
import { stackName } from "./log.js";
import { goalCount } from "./goal-bits.js";
import { backfillPreviews, sourceFeed } from "../data/sources.js";
import { fetchPreview } from "../lib/link-preview.js";

const FILTER_LABELS = { all: "All", to_review: "Needs review", optional: "Optional review", reviewed: "Reviewed" };

// One game per row, laid out like the in-game match history: day over
// time, the map's banner with its name and mode on it, one hero per line
// (portrait, name, parts, goal counts), status tags stacked. The whole row opens the
// game (/app.js); the date is the real link. Also used by the example
// profile, whose rows have no href.
// feed: the followed-players list on Next up. Same rows, with a Player
// column and without the review columns (goal counts, status, cues), which
// belong to the player.
// Queue colour band on the Played cell (red Comp, blue QP, orange Stadium).
const QKEY = { Competitive: "comp", "Quick Play": "qp", Stadium: "stadium" };
const QSHORT = { Competitive: "Comp", "Quick Play": "QP", Stadium: "Stadium" };
export const gamesTable = (rows, { feed = false, head = true } = {}) => html`<table class="games${feed ? " feed" : ""}">
${head ? html`<thead><tr><th>Played</th>${feed ? html`<th>Player</th>` : ""}<th>Map</th><th>Heroes</th>${feed ? "" : html`<th class="result"></th>`}</tr></thead>` : ""}
<tbody>${rows.map((g) => g.kind === "source" ? sourceRow(g, feed) : html`<tr class="${g.href ? "rowlink" : ""}${g.heroes.length === 1 ? " one" : ""}">
  <td class="when${g.queue ? ` q-${QKEY[g.queue]}` : ""}">${g.href ? html`<a class="stretch" href="${g.href}">${g.played.day}</a>` : g.played.day}<span>${g.played.time}</span>${g.queue ? html`<em class="qn">${QSHORT[g.queue]}</em>` : ""}</td>
  ${feed ? html`<td class="player">${g.player}</td>` : ""}
  <td class="map"><div class="banner">${g.mapImg}${mapBadge(g.format, g.stack?.n)}<div><b>${g.map}</b><span>${g.modeIcon ?? ""}${g.mode}</span></div></div></td>
  <td class="heroes"><div class="hero-lines">${g.heroes.map((h, i) => html`<div>${h.face}${h.parts}${feed ? "" : html`<span class="goal-inline">${g.cues ? heroGoal(h) : i === 0 ? reviewBtn(g) : ""}</span>`}</div>`)}</div></td>
  ${feed ? "" : html`<td class="result${!g.cues && !g.tags.length ? " solo" : ""}">${g.cues
    ? html`<div class="result-in"><div class="hero-lines goals">${g.heroes.map((h) => html`<div>${heroGoal(h)}</div>`)}</div><span class="vsep"></span>${cueLines(g.cues, g.lessons, g.tags, g.heroes.length)}</div>`
    : html`<div class="pending"><span class="rv-desk">${reviewBtn(g)}</span>${g.tags}</div>`}</td>`}
</tr>`)}</tbody></table>`;

// A source in the History feed (Hayden 2026-12-21): one row in the games
// table, dated by when it was added, with its title, what hangs off it and
// an Edit link. Only the owner's own feed shows these.
// A source entry's changes as lines: "+ goal  Title", "+ 3 notes", "- cue ...".
// Three or more of one kind collapse to a count.
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
export function changeLines(changes) {
  const lines = [];
  for (const sign of ["+", "-"]) {
    const kind = sign === "+" ? "added" : "removed";
    for (const ik of ["goal", "cue", "note"]) {
      const list = changes.filter((c) => c.kind === kind && c.item_kind === ik);
      if (list.length > 2) lines.push({ sign, what: plural(list.length, ik), label: "" });
      else for (const c of list) lines.push({ sign, what: ik, label: c.label });
    }
  }
  if (changes.some((c) => c.kind === "renamed")) lines.push({ sign: "+", what: "renamed", label: "" });
  if (changes.some((c) => c.kind === "relinked")) lines.push({ sign: "+", what: "link changed", label: "" });
  return lines.slice(0, 5);
}
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
const sourceRow = (g) => html`<tr class="study"><td class="when q-study"><a class="stretch" href="/sources/${g.id}">${g.played.day}</a><span>${g.played.time}</span><em class="qn">${g.updated ? "Updated" : "Study"}</em></td>
  <td class="map"><div class="banner link-banner">${g.preview.image ? html`<img src="${g.preview.image}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}<div><b>${g.preview.title ?? g.title}</b><span>${g.preview.desc ?? hostOf(g.url)}</span></div></div></td>
  <td class="heroes"><div class="hero-lines src-counts">${g.changes.length ? g.changes.map((c) => html`<div><b class="sign ${c.sign === "+" ? "add" : "rm"}">${c.sign}</b><span class="ct">${c.what}</span>${c.label ? html`<span class="lab">${c.label}</span>` : ""}</div>`) : html`<div class="faint">New source</div>`}</div></td>
  <td class="result"><div class="src-line"><div class="grow"><a class="src-t" href="/sources/${g.id}">${g.title}</a>${g.url ? html` <a class="small faint" href="${g.url}" target="_blank" rel="noopener noreferrer" title="${hostOf(g.url)}">↗</a>` : ""}</div><a class="small" href="/sources/${g.id}/edit">Edit</a></div></td></tr>`;

// Where a reviewed game shows its goal counts, an unreviewed one offers the
// review instead: right of the heroes on desktop, on the first hero's line
// on phones.
const reviewBtn = (g) => (g.reviewHref ? (g.pending ? html`<a class="btn quiet sm" href="${g.reviewHref}">Optional review</a>` : html`<a class="btn accent sm" href="${g.reviewHref}">Review</a>`) : "");

// Goal counts get their own column on desktop, one line per hero lined up
// with the Heroes column; phones hide it and show the count inline instead.
const heroGoal = (h) => (h.goal ? goalCount(h.goal) : h.counts ? html`<span class="num muted small">${h.counts}</span>` : "");

// What the review found, in place of a "reviewed" tag: one line per cue
// that came up (its grade icon, the If muted, what to do bright), worst
// first, then the lessons it saved. Cues that didn't come up are left out.
const GRADE_LABEL = { missed: "Missed", late: "Late", applied: "Applied", automatic: "Automatic" };
export function cueLines(cues, lessons = null, tags = [], rows = 1) {
  const order = Object.keys(GRADE_LABEL);
  const came = cues.filter((c) => GRADE_LABEL[c.grade]).sort((a, b) => order.indexOf(a.grade) - order.indexOf(b.grade));
  const saved = lessons && [
    lessons.added && `+${lessons.added} cue${lessons.added > 1 ? "s" : ""}`,
    lessons.sharpened && `${lessons.sharpened} rewritten`,
    lessons.goals && `+${lessons.goals} goal${lessons.goals > 1 ? "s" : ""}`,
  ].filter(Boolean);
  const lines = [
    ...came.map((c) => html`<div class="cq"><span class="cg-${c.grade}" title="${GRADE_LABEL[c.grade]}">${raw(GRADE_ICONS[c.grade])}</span><span class="cq-t"><span class="cq-if">${c.ifp}</span> <span class="cq-then">${c.then}</span></span></div>`),
    ...(!came.length ? [html`<div class="cq faint small">No cues came up</div>`] : []),
    ...(saved?.length ? [html`<div class="cq"><span class="lesson-note">${saved.join(" · ")}</span></div>`] : []),
  ];
  // The row is as tall as its heroes, so that sets how many lines show;
  // the rest open in place under a "+N" toggle.
  const cap = Math.max(3, rows + 1);
  const over = lines.length > cap;
  const shown = over ? lines.slice(0, cap - 1) : lines;
  const rest = over ? lines.slice(cap - 1) : [];
  return html`<div class="cue-lines">${shown}${rest.length ? html`<details class="more"><summary><span class="mo-c">+${rest.length} more</span><span class="mo-o">Show less</span></summary>${rest}</details>` : ""}${tags}</div>`;
}

// st: the game's replay state (src/data/patches.js); its tag shows only
// while the game still needs reviewing.
// In the games list a finished review shows its cue strip instead of a
// "reviewed" tag (strip: true).
// Quick Play reviews are optional: an unreviewed one gets a quiet tag and
// no deadline, and its cue gaps aren't owed. Once its replay is gone there's
// nothing left to review, so the tag goes too.
function statusTags(m, st = null, tz = "UTC", { strip = false } = {}) {
  if (!reviewExpected(m)) {
    return [
      m.source === "owdb" && statusTag("imported", "", "imported", { short: "imported" }),
      m.reviewed_at ? !strip && statusTag("reviewed", "good", "reviewed", { short: "reviewed" }) : !strip && st?.state !== "wiped" && statusTag("to_review", "", "review optional", { short: "optional", title: "Quick Play: reviewing is optional" }),
    ].filter(Boolean);
  }
  const open = !m.reviewed_at || m.open_gaps > 0;
  return [
    m.source === "owdb" && statusTag("imported", "", "imported", { short: "imported" }),
    m.reviewed_at && !(m.open_gaps > 0) ? !strip && statusTag("reviewed", "good", "reviewed", { short: "reviewed" }) : !strip && statusTag("to_review", "accent", "to review", { short: "review" }),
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

// The game page's line under the banner: queue, format and group size,
// as the Queue column shows them. The map's mode sits by the title.
export const queueMeta = (ref, m) => {
  const { queue, format, stack } = queueCell(ref, m);
  const bits = [
    queue && html`<b class="q-${queue.toLowerCase().replace(/\s+/g, "")}">${queue}</b>`,
    format,
    stack && html`<span class="stack">${raw(STACK_ICONS[stack.n > 1 ? "group" : "solo"])}${stack.label}</span>`,
  ].filter(Boolean);
  return html`${bits.map((b, i) => html`${i ? " · " : ""}${b}`)}`;
};

// The rows of a games table, from listMatches rows.
export function gameRows(ctx, ref, patches, rows) {
  const tz = ctx.user.tz;
  const gone = (m) => !reviewExpected(m) && replayState(ctx.game, patches, m)?.state === "wiped";
  return rows.map((m) => ({
    href: `/games/${m.id}`,
    played: fmtPlayed(m.played_at, tz),
    map: ref.name(m.map_id),
    mapImg: mapImage(ref, m.map_id),
    mode: ref.name(m.mode_id),
    modeIcon: modeIcon(ref, m.mode_id),
    ...queueCell(ref, m),
    heroes: m.heroes.map((h) => ({ face: heroFace(ref, h.hero_id), parts: partTags(ref, h.parts), goal: h.total ? { correct: h.correct, total: h.total, target: h.target_pct } : null, counts: h.total != null ? `${h.correct}/${h.total}` : null })),
    // A Quick Play game whose replay is gone has nothing left to review.
    // Other players' pages (signedIn is false there) never offer a review.
    reviewHref: !ctx.signedIn || m.reviewed_at || gone(m) ? null : `/games/${m.id}/review`,
    pending: !ctx.signedIn || m.reviewed_at || reviewExpected(m) || gone(m) ? null : "optional",
    tags: statusTags(m, replayState(ctx.game, patches, m), tz, { strip: true }),
    cues: m.reviewed_at ? m.grades.map((g) => ({ grade: g.grade, ...cueParts(ref, g, { icons: true, size: "xs" }) })) : null,
    lessons: m.reviewed_at ? { added: m.lesson_counts.new, sharpened: m.lesson_counts.sharpen, goals: m.lesson_counts.goal } : null,
  }));
}

// The newest few games, for the profile page (no filters, no paging).
export async function recent(ctx, n = 5) {
  const ref = await ctx.ref();
  const patches = await listPatches(ctx.db, ctx.game.id);
  const { rows } = await listMatches(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, filter: "all", liveSince: replaySince(ctx.game, patches) });
  return rows.length ? gamesTable(gameRows(ctx, ref, patches, rows.slice(0, n))) : html`<div class="empty">No games yet. Log your first one and it starts here.</div>`;
}

// The Games list: /games for you, /u/<name>/games for others.
// strip: the filters as a header strip flush with the table (History page).
// sources: also list the player's sources among the games, by date (only on
// the unfiltered list). base: where the filter and paging links point.
export async function section(ctx, { strip = false, sources = false, base = "/profile" } = {}) {
  const sep = base.includes("?") ? "&" : "?";
  const filter = FILTERS[ctx.url.searchParams.get("f")] ? ctx.url.searchParams.get("f") : "all";
  const before = ctx.url.searchParams.get("before");
  const ref = await ctx.ref();
  const patches = await listPatches(ctx.db, ctx.game.id);
  // History feed (sources: true): a type filter, Everything / Games / Study.
  // The review filters only exist while it is on Games.
  // Old links (?f=to_review, ?reviewed=) mean Games.
  const q = ctx.url.searchParams;
  const type = sources ? (["games", "study"].includes(q.get("t")) ? q.get("t") : filter !== "all" || q.has("reviewed") ? "games" : "all") : "games";
  const { rows, more } = type === "study" ? { rows: [], more: null } : await listMatches(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, filter, before, liveSince: replaySince(ctx.game, patches) });
  const next = nextWipe(patches);
  const live = next && (filter === "all" || filter === "to_review" || filter === "optional") && !before
    ? await liveToReviewCount(ctx.db, ctx.game, ctx.user.id, patches, FILTERS.to_review) : 0;
  const tz = ctx.user.tz;
  // After a review the player lands here, on what's left to review.
  const doneId = ctx.url.searchParams.get("reviewed");
  const done = doneId && (await ctx.db.prepare("SELECT map_id FROM matches WHERE id = ? AND user_id = ?").bind(doneId, ctx.user.id).first());
  let items = gameRows(ctx, ref, patches, rows);
  const feedStrip = html`<div class="filt">${[["all", "Everything"], ["games", "Games"], ["study", "Study"]].map(([k, l]) => html`<a href="/profile?t=${k}"${k === type ? raw(' class="on"') : ""}>${l}</a>`)}${type === "games" ? html`<span class="filt-sep"></span>${Object.entries(FILTER_LABELS).map(([k, l]) => html`<a href="/profile?t=games&f=${k}"${k === filter ? raw(' class="on"') : ""}>${l}</a>`)}` : ""}</div>`;
  if (sources && type !== "games" && filter === "all") {
    // This page covers games from the cursor down to the last game shown;
    // sources dated inside that window go in with them.
    const upper = before ?? "\uffff";
    const lower = more ? rows[rows.length - 1].played_at : "";
    const feedAll = await sourceFeed(ctx.db, ctx.user.id, ctx.game.id);
    // Sources never previewed get theirs read in the background; the banner
    // appears on the next load.
    const catchUp = backfillPreviews(ctx.db, ctx.env.FETCH ?? fetch, feedAll, fetchPreview);
    if (ctx.waitUntil) ctx.waitUntil(catchUp); else await catchUp;
    const srcs = feedAll.filter((x) => x.at < upper && x.at >= lower);
    items = [...items.map((g, i) => ({ ...g, at: rows[i].played_at })), ...srcs.map((x) => ({ kind: "source", at: x.at, id: x.id, title: x.title, url: x.url, preview: { image: x.preview_image, title: x.preview_title, desc: x.preview_desc }, played: fmtPlayed(x.at, tz), updated: !x.changes.some((c) => c.kind === "created"), changes: changeLines(x.changes) }))].sort((a, b) => (a.at < b.at ? 1 : -1));
  }
  const body = html`
${done && html`<div class="notice ok" role="status">Review saved for ${ref.name(done.map_id)}.${filter === "to_review" && !rows.length ? " Nothing else to review." : ""}</div>`}
${type === "study" ? "" : wipeNotice(next, live, tz)}
${sources ? feedStrip : strip ? html`<div class="filt">${Object.entries(FILTER_LABELS).filter(([k]) => ctx.signedIn || (k !== "to_review" && k !== "optional")).map(([k, label]) => html`<a href="${base}${sep}f=${k}"${k === filter ? raw(' class="on"') : ""}>${label}</a>`)}</div>` : html`<div class="bar"><div class="tabs">${Object.entries(FILTER_LABELS).filter(([k]) => ctx.signedIn || (k !== "to_review" && k !== "optional")).map(([k, label]) => html`<a href="${base}${sep}f=${k}"${k === filter ? raw(' class="on"') : ""}>${label}</a>`)}</div></div>`}
${items.length ? gamesTable(items, { head: !sources }) : html`<div class="empty">${type === "study" ? "No sources yet. Add one from the button above." : "No games here."}</div>`}
${more && html`<a class="small" href="${sources ? `/profile?t=${type}&` : `${base}${sep}`}f=${filter}&before=${encodeURIComponent(more)}">Older games →</a>`}`;
  return { body, stat: "newest first" };
}

async function loadMatch(ctx) {
  const m = await getMatch(ctx.db, ctx.user.id, ctx.params.id);
  if (!m || m.game_id !== ctx.game.id) throw new HttpError(404, "No such game.");
  return m;
}

// The game page's cue list: one line per cue, a grade mark on the left
// (worst first, "didn't come up" last) and the cue sentence. Cues this
// review wrote sit in the same list marked "New"; a sharpened cue keeps
// its grade row and shows its old wording under it.
const PLUS_ICON = '<svg class="gi" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M8 3v10M3 8h10"/></svg>';
const SHARPEN_ICON = '<svg class="gi" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 13 11.5 4.5M9 3.5l3.5 3.5M3 13l1-3 2 2Z"/></svg>';
const CUE_ORDER = ["missed", "late", "applied", "automatic", "not_seen"];
export function gameCueList(ref, m) {
  const sharpened = new Map(m.lessons.filter((l) => l.kind === "sharpen").map((l) => [l.cue_id, l]));
  const was = (l) => (l?.before_then ? html`<span class="was">${cueSentence({ if_text: l.before_if, then_text: l.before_then })}</span>` : "");
  const row = (cls, mark, c, extra = "") =>
    html`<li class="cl-row ${cls}"><span class="cl-mark">${mark}</span><span class="cl-main"><a class="cl-text" href="/cues/${c.cue_id}">${cueLine(ref, c)}</a>${extra}</span></li>`;
  const graded = [...m.grades].sort((a, b) => CUE_ORDER.indexOf(a.grade) - CUE_ORDER.indexOf(b.grade));
  const gradedIds = new Set(graded.map((g) => g.cue_id));
  const rows = [
    ...m.lessons.filter((l) => l.kind === "new").map((l) => row("cl-new", html`${raw(PLUS_ICON)}New`, l)),
    // A sharpened cue not graded on this game still shows, as a lesson.
    ...m.lessons.filter((l) => l.kind === "sharpen" && !gradedIds.has(l.cue_id)).map((l) => row("cl-new", html`${raw(SHARPEN_ICON)}Sharpened`, l, was(l))),
    ...graded.map((g) => {
      const l = sharpened.get(g.cue_id);
      return row(`gr-${g.grade}`, html`${raw(GRADE_ICONS[g.grade])}${GRADE_LABEL[g.grade] ?? "Didn't come up"}`, g, l ? html`<span class="lesson-note">${raw(SHARPEN_ICON)} rewritten in review</span>${was(l)}` : "");
    }),
    ...m.gaps.filter((g) => !g.closed).map((g) => row("cl-owed", "owed", g)),
  ];
  return rows.length ? html`<ul class="cue-list">${rows}</ul>` : html`<span class="small faint">No cues graded.</span>`;
}

export async function show(ctx) {
  const m = await loadMatch(ctx);
  const ref = await ctx.ref();
  const tz = ctx.user.tz;
  const st = replayState(ctx.game, await listPatches(ctx.db, ctx.game.id), m);
  const line = replayWarn(st, tz, { hasCode: !!m.replay_code, newer: st?.state === "wiped" ? 0 : await newerGames(ctx.db, m), reviewed: !!m.reviewed_at });
  m.open_gaps = m.gaps.filter((g) => !g.closed).length;
  const allies = m.others.filter((o) => o.side === "ally");
  const enemies = m.others.filter((o) => o.side === "enemy");
  // Portraits only; the name is the tooltip and the accessible label.
  // Tanks, then damage, then supports, each alphabetical.
  const ROLE_RANK = { tank: 0, damage: 1, support: 2 };
  const rank = (id) => ROLE_RANK[(ref.roleOf.get(id) ?? "").toLowerCase()] ?? 3;
  const byRole = (list) => [...list].sort((a, b) => rank(a.hero_id) - rank(b.hero_id) || (ref.name(a.hero_id) ?? "").localeCompare(ref.name(b.hero_id) ?? ""));
  const side = (others) => { const list = byRole(others); return list.length ? html`<div class="facelist">${list.map((o) => html`<span class="face" title="${ref.name(o.hero_id) ?? "?"}" role="img" aria-label="${ref.name(o.hero_id) ?? "?"}">${portrait(ref, o.hero_id)}</span>`)}</div>` : html`<span class="faint">not logged</span>`; };
  const body = html`
<div class="narrow">
<div class="map-banner">${mapImage(ref, m.map_id)}<div class="mb-title"><h1>${ref.name(m.map_id)}</h1>${m.mode_id ? html`<span class="mb-mode">${modeIcon(ref, m.mode_id)}${ref.name(m.mode_id)}</span>` : ""}</div></div>
<div class="row small muted"><span><span class="num">${fmtDateTime(m.played_at, tz)}</span> · ${queueMeta(ref, m)}</span> ${statusTags(m, st, tz)}</div>
<div class="grid2">
  <section class="panel"><dl class="kv">
    ${ctx.user.track_results && m.result ? html`<dt>Result</dt><dd>${m.result}</dd>` : ""}
    <dt>Replay</dt><dd class="rp-dd">${m.replay_code ? html`<span class="mono">${m.replay_code}</span>` : html`<span class="faint">no code</span>`}${line}</dd>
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
    <div style="min-width:140px">${h.goal_id ? meter(h.correct ?? 0, h.total ?? 0, h.target_pct) : ""}</div>
  </div>`)}
</section>
<section class="panel">
  <div class="panel-h"><span class="num-tag">B</span><h2>Cues</h2></div>
  ${gameCueList(ref, m)}
</section>
${m.legacy_note && html`<section class="panel"><h2>Old tracker note</h2><div class="note">${m.legacy_note}</div></section>`}
${ctx.signedIn && html`<form method="post" action="/games/${m.id}/delete" class="row"><button class="btn danger">Delete this game</button>
<span class="small faint">Removes its heroes, counts, grades and lessons. Cue schedules are recomputed.</span></form>`}
</div>`;
  return page(ctx, {
    title: ref.name(m.map_id),
    // The map name and mode sit on the banner art (body), not over it.
    heading: ref.name(m.map_id),
    headingInBody: true,
    crumb: [["/games", "Games"]],
    actions: ctx.signedIn && html`<a class="btn" href="/games/${m.id}/edit">Edit</a><a class="btn solid" href="/games/${m.id}/review">Review</a>`,
    body,
  });
}

export async function remove(ctx) {
  await loadMatch(ctx);
  await deleteMatch(ctx.db, ctx.user.id, ctx.params.id);
  return redirect("/games");
}
