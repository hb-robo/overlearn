import { html, options, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fmtDate, fmtDateTime, fromLocalInput, nowIso, toLocalInput } from "../lib/time.js";
import { activeGoals } from "../data/goals.js";
import { allCues, GRADES } from "../data/cues.js";
import {
  deleteMatch, FILTERS, getMatch, listMatches, replayDeadline, reviewGaps, saveMatch, saveReview, surfacedCues,
} from "../data/matches.js";
import { cueScope, cueText, gradeTag } from "./cue-bits.js";
import { errorBox, meter, page } from "./layout.js";

const FILTER_LABELS = { all: "All", to_review: "To review", owes_grades: "Owes cue grades", reviewed: "Reviewed", imported: "Imported" };

function statusTags(m) {
  return [
    m.source === "owdb" && html`<span class="tag">imported</span>`,
    m.reviewed_at ? html`<span class="tag good">reviewed</span>` : m.source === "app" && html`<span class="tag accent">to review</span>`,
    m.open_gaps > 0 && html`<span class="tag bad">owes ${m.open_gaps} grade${m.open_gaps > 1 ? "s" : ""}</span>`,
  ].filter(Boolean).map((t) => html`${t} `);
}

export async function list(ctx) {
  const filter = FILTERS[ctx.url.searchParams.get("f")] ? ctx.url.searchParams.get("f") : "all";
  const before = ctx.url.searchParams.get("before");
  const ref = await ctx.ref();
  const { rows, more } = await listMatches(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, filter, before });
  const tz = ctx.user.tz;
  const body = html`
<div class="bar">
  <div><h1>Games</h1><p class="sub">${ctx.game.name}. Newest first.</p></div>
  ${ctx.signedIn && html`<a class="btn primary" href="/games/new">Log a game</a>`}
</div>
<div class="bar"><div class="tabs">${Object.entries(FILTER_LABELS).map(
    ([k, label]) => html`<a href="/games?f=${k}"${k === filter ? raw(' class="on"') : ""}>${label}</a>`,
  )}</div></div>
${rows.length ? html`<table>
<thead><tr><th>Played</th><th>Map</th><th>Heroes and goal counts</th><th>Status</th></tr></thead>
<tbody>${rows.map(
    (m) => html`<tr>
  <td class="num"><a href="/games/${m.id}">${fmtDateTime(m.played_at, tz)}</a></td>
  <td>${ref.name(m.map_id)} <span class="faint">${ref.name(m.mode_id)}</span></td>
  <td>${m.heroes.map((h) => html`<span class="hero">${ref.name(h.hero_id)}${h.total != null ? html` <span class="num muted">${h.correct}/${h.total}</span>` : ""}</span>`)}</td>
  <td>${statusTags(m)}</td>
</tr>`,
  )}</tbody></table>` : html`<div class="card empty">No games here.</div>`}
${more && html`<p class="more"><a href="/games?f=${filter}&before=${encodeURIComponent(more)}">Older games</a></p>`}`;
  return page(ctx, { title: "Games", body });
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
  const body = html`
<div class="bar">
  <div><h1>${ref.name(m.map_id)}</h1><p class="sub">${fmtDateTime(m.played_at, tz)} · ${statusTags(m)}</p></div>
  ${ctx.signedIn && html`<div class="actions">
    <a class="btn" href="/games/${m.id}/edit">Edit</a>
    <a class="btn primary" href="/games/${m.id}/review">Review</a>
  </div>`}
</div>
<div class="grid2">
  <div class="card"><dl class="kv">
    <dt>Mode</dt><dd>${ref.name(m.mode_id)}</dd>
    ${m.format_id && html`<dt>Format</dt><dd>${ref.name(m.format_id)}</dd>`}
    ${m.competitive != null && html`<dt>Queue</dt><dd>${m.competitive ? "Competitive" : "Quick play"}${m.stack_size ? `, ${m.stack_size === 1 ? "solo" : `stack of ${m.stack_size}`}` : ""}</dd>`}
    ${ctx.user.track_results && m.result ? html`<dt>Result</dt><dd>${m.result}</dd>` : ""}
    <dt>Replay</dt><dd>${m.replay_code ? html`<span class="num">${m.replay_code}</span> <span class="faint">${
      !deadline ? "" : deadline.at == null ? "valid until the next wiping patch" : Date.parse(deadline.at) < Date.now() ? `expired ${fmtDate(deadline.at, tz)}` : `valid until ${fmtDate(deadline.at, tz)}`
    }</span>` : html`<span class="faint">none</span>`}</dd>
    ${m.reviewed_at && html`<dt>Reviewed</dt><dd>${fmtDateTime(m.reviewed_at, tz)}</dd>`}
  </dl></div>
  <div class="card"><dl class="kv">
    <dt>With</dt><dd>${allies.length ? allies.map((o) => html`<span class="hero">${ref.name(o.hero_id)}</span>`) : html`<span class="faint">not logged</span>`}</dd>
    <dt>Against</dt><dd>${enemies.length ? enemies.map((o) => html`<span class="hero">${ref.name(o.hero_id)}</span>`) : html`<span class="faint">not logged</span>`}</dd>
  </dl></div>
</div>

<h2>Heroes and goals</h2>
<table><thead><tr><th>Hero</th><th>Goal</th><th>Counts</th><th>Note</th></tr></thead><tbody>
${m.heroes.map((h) => html`<tr>
  <td>${h.hero_name}${h.part_id ? html` <span class="faint">${ref.name(h.part_id)}</span>` : ""}</td>
  <td>${h.goal_id ? html`<a href="/goals/${h.goal_id}">${h.goal_title}</a>` : html`<span class="faint">no goal</span>`}</td>
  <td>${h.goal_id ? meter(h.correct ?? 0, h.total ?? 0) : ""}</td>
  <td class="note">${h.note}</td>
</tr>`)}
</tbody></table>

<h2>Cues</h2>
${m.grades.length || m.gaps.some((g) => !g.closed) ? html`<table><tbody>
${m.grades.map((g) => html`<tr><td>${cueText(g)}</td><td class="r"><a href="/cues/${g.cue_id}">${gradeTag(g.grade)}</a></td></tr>`)}
${m.gaps.filter((g) => !g.closed).map((g) => html`<tr><td>${cueText(g)}</td><td class="r"><span class="tag bad">owed</span></td></tr>`)}
</tbody></table>` : html`<p class="faint">No cues graded.</p>`}

<h2>Lesson</h2>
${m.lesson ? html`<div class="card">${cueText(m.lesson)}<p class="faint">${m.lesson.kind === "new" ? "New cue" : "Sharpened cue"}${
  m.lesson.kind === "sharpen" && m.lesson.before_if ? html`, was: ${m.lesson.before_if} → ${m.lesson.before_then}` : ""
}</p></div>` : html`<p class="faint">None yet.</p>`}

${m.legacy_note && html`<h2>Old tracker note</h2><div class="card note">${m.legacy_note}</div>`}

${ctx.signedIn && html`<h2>Delete</h2>
<form method="post" action="/games/${m.id}/delete"><button class="danger">Delete this game</button>
<span class="faint">Removes its heroes, counts, grades and lesson. Cue schedules are recomputed.</span></form>`}`;
  return page(ctx, { title: ref.name(m.map_id), body });
}

// ---------- log / edit ----------

const blankHero = () => ({ hero_id: "", part_id: "", goal_id: "", correct: "", total: "", note: "" });

function valuesFromMatch(m, ref, tz) {
  const names = (side) => m.others.filter((o) => o.side === side).map((o) => ref.name(o.hero_id)).join(", ");
  return {
    played_at: toLocalInput(m.played_at, tz),
    map_id: m.map_id, mode_id: m.mode_id, format_id: m.format_id ?? "",
    competitive: m.competitive, stack_size: m.stack_size ?? "", replay_code: m.replay_code ?? "", result: m.result ?? "",
    heroes: m.heroes.map((h) => ({ hero_id: h.hero_id, part_id: h.part_id ?? "", goal_id: h.goal_id ?? "", correct: h.correct ?? "", total: h.total ?? "", note: h.note ?? "" })),
    allies: names("ally"), enemies: names("enemy"),
  };
}

function matchForm(ctx, { ref, goals, v, errors, action, title }) {
  const heroes = [...v.heroes];
  while (heroes.length < Math.max(3, v.heroes.length + 1)) heroes.push(blankHero());
  const heroOpts = [{ value: "", label: "—" }, ...ref.heroes.map((h) => ({ value: h.id, label: h.name }))];
  const goalOpts = [{ value: "", label: "No goal" }, ...goals.map((g) => ({ value: g.id, label: g.status === "active" ? g.title : `${g.title} (${g.status})` }))];
  const partOpts = [{ value: "", label: "Whole game" }, ...ref.parts.map((p) => ({ value: p.id, label: `${ref.name(p.map_id)}: ${p.label}` }))];
  const body = html`
<h1>${title}</h1>
<p class="sub">Times are ${ctx.user.tz}.</p>
${errorBox(errors)}
<form class="edit" method="post" action="${action}">
  <div class="row">
    <label>Played<input type="datetime-local" name="played_at" value="${v.played_at}" required></label>
    <label>Map<select name="map_id" required>${options([{ value: "", label: "—" }, ...ref.maps.map((m) => ({ value: m.id, label: m.name }))], v.map_id)}</select></label>
    <label>Mode<select name="mode_id">${options([{ value: "", label: "Map's mode" }, ...ref.modes.map((m) => ({ value: m.id, label: m.name }))], v.mode_id)}</select></label>
  </div>
  <div class="row">
    <label>Format<select name="format_id">${options([{ value: "", label: "—" }, ...ref.formats.map((f) => ({ value: f.id, label: f.name }))], v.format_id)}</select></label>
    <label>Queue<select name="competitive">${options([{ value: "", label: "—" }, { value: "1", label: "Competitive" }, { value: "0", label: "Quick play" }], v.competitive ?? "")}</select></label>
    <label>Stack size<input type="number" name="stack_size" min="1" max="${ctx.gameModule?.maxStack ?? 6}" value="${v.stack_size}"></label>
    <label>Replay code<input name="replay_code" value="${v.replay_code}" autocomplete="off"></label>
    ${ctx.user.track_results ? html`<label>Result<select name="result">${options([{ value: "", label: "—" }, { value: "win", label: "Win" }, { value: "loss", label: "Loss" }, { value: "draw", label: "Draw" }], v.result)}</select></label>` : ""}
  </div>
  <fieldset class="heroes-edit"><legend>Heroes played</legend>
  ${heroes.map((h) => html`<div class="row">
    <label>Hero<select name="h_hero">${options(heroOpts, h.hero_id)}</select></label>
    ${ref.parts.length ? html`<label>Part<select name="h_part">${options(partOpts, h.part_id)}</select></label>` : html`<input type="hidden" name="h_part" value="">`}
    <label>Goal<select name="h_goal">${options(goalOpts, h.goal_id)}</select></label>
    <label style="max-width:90px">Correct<input type="number" min="0" name="h_correct" value="${h.correct}"></label>
    <label style="max-width:90px">Total<input type="number" min="0" name="h_total" value="${h.total}"></label>
    <label style="flex:2">Note<input name="h_note" value="${h.note}"></label>
  </div>`)}
  <p class="faint">Leave the hero blank to drop a row. Save and edit again for more rows.</p>
  </fieldset>
  <div class="row">
    <label>With (comma-separated heroes)<input name="allies" value="${v.allies}" placeholder="Zarya, Ana"></label>
    <label>Against<input name="enemies" value="${v.enemies}" placeholder="Orisa, Kiriko"></label>
  </div>
  <div><button class="primary">Save</button> <a href="${ctx.params.id ? `/games/${ctx.params.id}` : "/games"}" class="btn">Cancel</a></div>
</form>`;
  return page(ctx, { title, body, status: errors?.length ? 400 : 200 });
}

function parseMatchForm(f, ctx, ref) {
  const errors = [];
  const int = (s) => (s === "" ? null : Number.isInteger(Number(s)) ? Number(s) : NaN);
  const v = {
    played_at: f.get("played_at"), map_id: f.get("map_id"), mode_id: f.get("mode_id"), format_id: f.get("format_id"),
    competitive: f.get("competitive"), stack_size: f.get("stack_size"), replay_code: f.get("replay_code").toUpperCase(),
    result: f.get("result"), allies: f.get("allies"), enemies: f.get("enemies"),
  };
  const [hh, hp, hg, hc, ht, hn] = ["h_hero", "h_part", "h_goal", "h_correct", "h_total", "h_note"].map((k) => f.getAll(k));
  v.heroes = hh.map((hero_id, i) => ({ hero_id, part_id: hp[i] ?? "", goal_id: hg[i] ?? "", correct: hc[i] ?? "", total: ht[i] ?? "", note: hn[i] ?? "" })).filter((h) => h.hero_id);

  const played = fromLocalInput(v.played_at, ctx.user.tz);
  if (!played) errors.push("Played needs a date and time.");
  else if (played > nowIso(Date.now() + 5 * 60000)) errors.push("Played can't be in the future.");
  const map = ref.byId.get(v.map_id);
  if (!map || !ref.maps.includes(map)) errors.push("Pick a map.");
  if (v.mode_id && !ref.modes.some((m) => m.id === v.mode_id)) errors.push("Unknown mode.");
  if (v.format_id && !ref.formats.some((m) => m.id === v.format_id)) errors.push("Unknown format.");
  const stack = int(v.stack_size);
  if (Number.isNaN(stack) || (stack != null && stack < 1)) errors.push("Stack size is a whole number from 1.");
  if (!v.heroes.length) errors.push("Add at least one hero.");
  const heroes = v.heroes.map((h) => {
    const correct = int(h.correct);
    const total = int(h.total);
    if (!ref.heroes.some((x) => x.id === h.hero_id)) errors.push("Unknown hero.");
    if (Number.isNaN(correct) || Number.isNaN(total) || (correct ?? 0) < 0 || (total ?? 0) < 0) errors.push("Counts are whole numbers.");
    else if ((correct == null) !== (total == null)) errors.push(`${ref.name(h.hero_id)}: give both correct and total, or neither.`);
    else if (correct > total) errors.push(`${ref.name(h.hero_id)}: correct can't be more than total.`);
    if (!h.goal_id && total != null) errors.push(`${ref.name(h.hero_id)}: counts need a goal.`);
    return { hero_id: h.hero_id, part_id: h.part_id || null, goal_id: h.goal_id || null, correct, total, note: h.note || null };
  });
  const others = [];
  for (const side of ["ally", "enemy"]) {
    const text = side === "ally" ? v.allies : v.enemies;
    for (const name of text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean)) {
      const h = ref.findHero(name);
      if (h) others.push({ side, hero_id: h.id });
      else errors.push(`No hero called "${name}".`);
    }
  }
  const match = {
    played_at: played, map_id: v.map_id, mode_id: v.mode_id || map?.mode_id, format_id: v.format_id || null,
    competitive: v.competitive === "" ? null : v.competitive === "1" ? 1 : 0, stack_size: stack,
    replay_code: v.replay_code || null,
    result: ctx.user.track_results && ["win", "loss", "draw"].includes(v.result) ? v.result : null,
  };
  return { v, errors, match, heroes, others };
}

export async function form(ctx) {
  const ref = await ctx.ref();
  const goals = await activeGoals(ctx.db, ctx.user.id, ctx.game.id);
  if (ctx.params.id) {
    const m = await loadMatch(ctx);
    return matchForm(ctx, { ref, goals, v: valuesFromMatch(m, ref, ctx.user.tz), action: `/games/${m.id}/edit`, title: "Edit game" });
  }
  const v = { played_at: toLocalInput(nowIso(), ctx.user.tz), map_id: "", mode_id: "", format_id: "", competitive: "", stack_size: "", replay_code: "", result: "", heroes: [], allies: "", enemies: "" };
  return matchForm(ctx, { ref, goals, v, action: "/games/new", title: "Log a game" });
}

export async function save(ctx) {
  const ref = await ctx.ref();
  if (ctx.params.id) await loadMatch(ctx);
  const f = await readForm(ctx.request);
  const { v, errors, match, heroes, others } = parseMatchForm(f, ctx, ref);
  if (!errors.length) {
    try {
      const id = await saveMatch(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, id: ctx.params.id, match, heroes, others });
      return redirect(`/games/${id}`);
    } catch (e) {
      errors.push(`The database refused the change: ${e.message}`);
    }
  }
  const goals = await activeGoals(ctx.db, ctx.user.id, ctx.game.id);
  const action = ctx.params.id ? `/games/${ctx.params.id}/edit` : "/games/new";
  return matchForm(ctx, { ref, goals, v, errors: [...new Set(errors)], action, title: ctx.params.id ? "Edit game" : "Log a game" });
}

export async function remove(ctx) {
  await loadMatch(ctx);
  await deleteMatch(ctx.db, ctx.user.id, ctx.params.id);
  return redirect("/games");
}

// ---------- review ----------

export async function reviewForm(ctx) {
  const m = await loadMatch(ctx);
  const ref = await ctx.ref();
  const surfaced = await surfacedCues(ctx.db, ref, m);
  const cues = await allCues(ctx.db, ctx.user.id, ctx.game.id);
  // Surfaced cues, plus any already graded or owed here (even if archived or
  // out of scope now), in that order.
  const ids = [...new Set([...surfaced.map((c) => c.id), ...m.grades.map((g) => g.cue_id), ...m.gaps.map((g) => g.cue_id)])];
  const full = new Map();
  if (ids.length) {
    const { results } = await ctx.db.prepare(`SELECT * FROM cues WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all();
    for (const id of ids) {
      const c = results.find((r) => r.id === id);
      if (c) full.set(id, c);
    }
  }
  const current = Object.fromEntries(m.grades.map((g) => [g.cue_id, g.grade]));
  const missing = reviewGaps(m, surfaced, current, m.lesson);
  const surfacedIds = new Set(surfaced.map((c) => c.id));
  const gradeOpts = [{ value: "", label: "Not graded" }, ...GRADES];
  const body = html`
<h1>Review: ${ref.name(m.map_id)}</h1>
<p class="sub">${fmtDateTime(m.played_at, ctx.user.tz)} · ${m.heroes.map((h) => html`<span class="hero">${h.hero_name}</span>`)}</p>
${ctx.url.searchParams.has("incomplete") && missing.length ? html`<div class="error">Saved, but not marked reviewed. Still missing: ${missing.join(", ")}.</div>` : ""}
${m.heroes.some((h) => h.goal_id && h.total == null) ? html`<div class="notice">Goal counts are set on the <a href="/games/${m.id}/edit">edit page</a>.</div>` : ""}
<form class="edit" method="post" action="/games/${m.id}/review">
<fieldset><legend>Cues that came up</legend>
${[...full.values()].length ? [...full.values()].map((c) => html`<div class="row">
  <div style="flex:3">${cueText(c)}<div class="faint">${cueScope(ref, c)}${surfacedIds.has(c.id) ? "" : " · not in scope for this game"}</div></div>
  <label>Grade<select name="g_${c.id}">${options(gradeOpts, current[c.id] ?? "")}</select></label>
</div>`) : html`<p class="faint">No cue matches this game's heroes, map or matchups.</p>`}
</fieldset>
<fieldset><legend>Lesson (one per game)</legend>
  <div class="row">
    <label style="flex:3">Cue<select name="lesson_cue">${options([{ value: "", label: "None" }, ...cues.map((c) => ({ value: c.id, label: `${c.if_text} → ${c.then_text}`.slice(0, 120) }))], m.lesson?.cue_id ?? "")}</select></label>
    <label>Kind<select name="lesson_kind">${options([{ value: "new", label: "New cue" }, { value: "sharpen", label: "Sharpened cue" }], m.lesson?.kind ?? "new")}</select></label>
  </div>
  <p class="faint">Write a new cue on the <a href="/cues/new">cues page</a> first, then pick it here. For a sharpen, pick the cue before you edit its wording so the old wording is kept.</p>
</fieldset>
<label class="check"><input type="checkbox" name="reviewed" value="1"${m.reviewed_at ? raw(" checked") : ""}> Mark reviewed (needs goal counts, every surfaced cue graded and a lesson)</label>
<div><button class="primary">Save review</button> <a class="btn" href="/games/${m.id}">Cancel</a></div>
</form>`;
  return page(ctx, { title: "Review", body });
}

export async function reviewSave(ctx) {
  const m = await loadMatch(ctx);
  const ref = await ctx.ref();
  const f = await readForm(ctx.request);
  const valid = new Set(GRADES.map((g) => g.value));
  const cueIds = new Set((await allCues(ctx.db, ctx.user.id, ctx.game.id)).map((c) => c.id));
  for (const g of m.grades) cueIds.add(g.cue_id);
  const grades = {};
  for (const id of cueIds) {
    if (!f.has(`g_${id}`)) continue;
    const g = f.get(`g_${id}`);
    grades[id] = valid.has(g) ? g : "";
  }
  const lessonCue = f.get("lesson_cue");
  const lesson = lessonCue && cueIds.has(lessonCue) ? { cue_id: lessonCue, kind: f.get("lesson_kind") === "sharpen" ? "sharpen" : "new" } : null;
  const surfaced = await surfacedCues(ctx.db, ref, m);
  const merged = { ...Object.fromEntries(m.grades.map((g) => [g.cue_id, g.grade])), ...grades };
  const complete = reviewGaps(m, surfaced, merged, lesson).length === 0;
  const wantReviewed = f.get("reviewed") === "1";
  await saveReview(ctx.db, { m, grades, lesson, reviewed: wantReviewed && complete });
  return redirect(wantReviewed && !complete ? `/games/${m.id}/review?incomplete=1` : `/games/${m.id}`);
}
