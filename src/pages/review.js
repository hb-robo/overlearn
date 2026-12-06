// Self VOD review, laid out as in the game log sketch: A goals (counts with
// - / + steppers and a note), B cues that came up (one grade each), C the
// lesson (write a new cue from this game's heroes, map and lobby, or sharpen
// one you graded), then Mark reviewed.
import { html, options, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fmtDateTime } from "../lib/time.js";
import { GRADES } from "../data/cues.js";
import { goalsForPicking } from "../data/goals.js";
import { cueRates, getMatch, pickGoal, recentGoalNotes, reviewGaps, saveReview, surfacedCues } from "../data/matches.js";
import { mentions } from "../lib/match.js";
import { cueScope, cueSentence, cueSource, lessonSummary } from "./cue-bits.js";
import { errorBox, heroName, page, partTags } from "./layout.js";
import { moodText } from "./mood.js";

const GRADE_ORDER = { missed: 0, late: 1, not_seen: 2, applied: 3, automatic: 4 };

function panel(letter, title, aside, body) {
  return html`<section class="panel">
  <div class="panel-h"><span class="num-tag">${letter}</span><h2>${title}</h2>${aside ? html`<span class="aside">${aside}</span>` : ""}</div>
  ${body}
</section>`;
}

const chip = (name, value, label, on, { type = "radio", toggle = true } = {}) =>
  html`<label><input type="${type}" name="${name}" value="${value}"${on ? raw(" checked") : ""}${toggle && type === "radio" ? raw(" data-toggleable") : ""}>${label}</label>`;

async function load(ctx) {
  const m = await getMatch(ctx.db, ctx.user.id, ctx.params.id);
  if (!m || m.game_id !== ctx.game.id) throw new HttpError(404, "No such game.");
  return m;
}

// Cues to grade: the ones in scope for this game, then any already graded
// or owed here (imported gaps), even if their scope has changed since.
async function cuesFor(ctx, ref, m) {
  const surfaced = await surfacedCues(ctx.db, ref, m);
  const ids = [...new Set([...surfaced.map((c) => c.id), ...m.grades.map((g) => g.cue_id), ...m.gaps.map((g) => g.cue_id)])];
  const rows = [];
  if (ids.length) {
    const { results } = await ctx.db.prepare(`SELECT * FROM cues WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all();
    for (const id of ids) {
      const c = results.find((r) => r.id === id);
      if (c) rows.push(c);
    }
  }
  return { surfaced, rows };
}

// History the hints need: recent notes per goal and, per cue, how often
// its situation came up in other graded games.
async function hintData(ctx, m, cues) {
  const notes = {};
  for (const h of m.heroes) {
    const goalId = h.goal_id;
    if (goalId && !notes[goalId]) notes[goalId] = await recentGoalNotes(ctx.db, goalId, m.id);
  }
  return { notes, rates: await cueRates(ctx.db, cues.map((c) => c.id), m.id) };
}

// Things in this game a goal note can name, each with the words that count
// as naming it and what a drafted cue would scope to.
function noteEntities(ref, m, aliases, heroId) {
  const words = (id, name) => [name, ...(aliases.get(id) ?? []).filter((a) => a.length >= 3)];
  const out = [];
  for (const o of m.others) {
    const name = ref.name(o.hero_id);
    out.push({ key: `${o.side}:${o.hero_id}`, terms: words(o.hero_id, name), label: `${o.side === "ally" ? "with" : "vs"} ${name}`, draft: { me: heroId, [o.side]: o.hero_id } });
  }
  out.push({ key: `map:${m.map_id}`, terms: words(m.map_id, ref.name(m.map_id)), label: `on ${ref.name(m.map_id)}`, draft: { me: heroId, map: "1" } });
  for (const pid of new Set(m.heroes.flatMap((h) => h.parts))) {
    const label = ref.name(pid);
    if (/^R\d+$/.test(label)) continue; // rounds aren't named in notes
    out.push({ key: `part:${pid}`, terms: [label], label: `on ${ref.name(m.map_id)} ${label}`, draft: { me: heroId, map: "1", part: pid } });
  }
  return out;
}

function splitHints(ref, m, h, note, past, tz) {
  if (!past?.length) return "";
  const aliases = new Map([...ref.heroEntries, ...ref.mapEntries].map((e) => [e.id, e.aliases]));
  return noteEntities(ref, m, aliases, h.hero_id).map((e) => {
    const hits = past.filter((p) => p.note && mentions(p.note, e.terms));
    if (hits.length < 2) return "";
    return html`<div class="dashed split" data-split data-terms="${JSON.stringify(e.terms)}"${mentions(note, e.terms) ? "" : raw(" hidden")}>
  <span class="small"><b>Same thing again?</b> Your notes on this goal named it in ${hits.length} of the last ${past.length} games:</span>
  ${hits.slice(0, 3).map((p) => html`<span class="small muted">${fmtDateTime(p.played_at, tz)}: ${p.note}</span>`)}
  <span class="small">If it keeps costing you, it may be its own cue.</span>
  <button type="button" class="btn sm accent jsonly" style="align-self:flex-start" data-draft="${JSON.stringify(e.draft)}">Draft a cue: ${ref.name(h.hero_id)} ${e.label}</button>
</div>`;
  });
}

// Shown after a cue is graded "Didn't come up" when, counting this game,
// its situation came up in 25% or fewer of at least 5 graded games.
const gradeColor = (g) => (g === "missed" || g === "late" ? "var(--bad)" : g === "not_seen" ? "var(--muted)" : "var(--good)");

const NARROW = { min: 5, rate: 0.25 };
const isNarrow = (r, grade) => {
  if (grade !== "not_seen") return false;
  const shown = (r?.shown ?? 0) + 1;
  return shown >= NARROW.min && (r?.cameUp ?? 0) / shown <= NARROW.rate;
};

function render(ctx, { ref, m, surfaced, cues, goals, errors = [], notice = null, values = null, hints = { notes: {}, rates: {} } }) {
  const tz = ctx.user.tz;
  const current = values?.grades ?? Object.fromEntries(m.grades.map((g) => [g.cue_id, g.grade]));
  const missing = reviewGaps(m, surfaced, current, m.lesson);
  const done = { goals: !missing.some((x) => x.startsWith("goal")), cues: !missing.some((x) => x.includes("ungraded")), lesson: !!m.lesson };
  const allies = m.others.filter((o) => o.side === "ally").map((o) => o.hero_id);
  const enemies = m.others.filter((o) => o.side === "enemy").map((o) => o.hero_id);
  const mode = [m.competitive == null ? null : m.competitive ? "Competitive" : "Quick Play", m.format_id ? ref.name(m.format_id) : null, ref.name(m.mode_id)].filter(Boolean).join(" · ");
  const lobby = html`${m.heroes.map((h, i) => html`${i ? " → " : ""}${h.hero_name}`)}${allies.length ? ` · with ${allies.map((id) => ref.name(id)).join(", ")}` : ""}${enemies.length ? ` · vs ${enemies.map((id) => ref.name(id)).join(", ")}` : ""}`;
  const goalOpts = [{ value: "", label: "No goal" }, ...goals.filter((g) => !g.archived_at).map((g) => ({ value: g.id, label: g.status === "active" ? g.title : `${g.title} (${g.status})` }))];

  // A. goals
  const goalRows = m.heroes.map((h) => {
    const g = goals.find((x) => x.id === h.goal_id);
    const c = values?.goals?.[h.id]?.correct ?? h.correct ?? 0;
    const t = values?.goals?.[h.id]?.total ?? h.total ?? 0;
    const note = values?.goals?.[h.id]?.note ?? h.note ?? "";
    return html`<div class="goal-row" data-goal-row>
  <div class="what">
    <span class="small muted">${heroName(ref, h.hero_id)}${partTags(ref, h.parts)}</span>
    ${g ? html`<span style="font-size:16px;font-weight:600">${g.title}</span>` : html`<span class="faint">No goal for this hero.</span>`}
    ${g?.success_text && html`<span class="small"><span class="ok-t">success</span> ${g.success_text}</span>`}
    ${g?.failure_text && html`<span class="small"><span class="fail-t">failure</span> ${g.failure_text}</span>`}
    <details class="small"${g ? "" : raw(" open")}><summary class="linkish">${g ? "Change goal" : "Pick a goal"}</summary>
      <select class="field sm" name="goal_${h.id}" style="margin-top:6px;max-width:100%">${options(goalOpts, h.goal_id ?? "")}</select>
    </details>
  </div>
  <div class="steppers">
    <div class="stepper">correct<div><button type="button" class="jsonly" data-step="-1" aria-label="One fewer correct">−</button><input type="number" min="0" name="c_${h.id}" value="${c}" inputmode="numeric" aria-label="Correct" data-c><button type="button" class="jsonly" data-step="1" aria-label="One more correct">+</button></div></div>
    <div class="stepper">total<div><button type="button" class="jsonly" data-step="-1" aria-label="One fewer attempt">−</button><input type="number" min="0" name="t_${h.id}" value="${t}" inputmode="numeric" aria-label="Total" data-t><button type="button" class="jsonly" data-step="1" aria-label="One more attempt">+</button></div></div>
    <span class="ratio" data-ratio>${t ? `${Math.round((100 * c) / t)}%` : "—"}</span>
  </div>
  <input class="field" name="note_${h.id}" value="${note}" placeholder="Note on this goal (optional): what made the misses misses?" aria-label="Note on this goal" data-note>
  ${g && splitHints(ref, m, h, note, hints.notes[g.id], tz)}
</div>`;
  });

  // B. cues
  const cueRows = cues.map((c) => {
    const why = cueScope(ref, c).split(" · ").filter((x) => x !== "any game");
    const gap = m.gaps.find((g) => g.cue_id === c.id && !g.closed);
    const owed = !!gap;
    const r = hints.rates[c.id];
    return html`<div class="cue-row" data-cue-row data-cue="${c.id}" data-shown="${r?.shown ?? 0}" data-came-up="${r?.cameUp ?? 0}">
  <span class="cue-text">${cueSentence(c)}</span>
  <div class="row" style="gap:6px">${why.map((w) => html`<span class="why">${w}</span>`)}<span class="tiny mono muted">${cueSource(c)}</span>${owed ? html`<span class="tag bad">${gap.reason === "widened" ? "owed: scope widened" : "owed from the old tracker"}</span>` : ""}${surfaced.some((s) => s.id === c.id) ? "" : html`<span class="tag">out of scope now</span>`}</div>
  <div class="seg" role="radiogroup" aria-label="Grade this cue">${GRADES.map((g) => chip(`g_${c.id}`, g.value, g.label, current[c.id] === g.value))}</div>
  <div class="dashed" data-narrow${isNarrow(r, current[c.id]) ? "" : raw(" hidden")}>
    <span class="small"><b>May be too narrow.</b> Counting this game, its situation came up in <span data-narrow-text>${r?.cameUp ?? 0} of ${(r?.shown ?? 0) + 1}</span> games where the cue was in play. If the moment happens but looks different from how the cue describes it, rewrite the then so you'd recognize it.</span>
    <button type="button" class="btn sm jsonly" style="align-self:flex-start" data-sharpen="${c.id}">Sharpen it</button>
  </div>
</div>`;
  });

  // C. lesson
  const heroIds = [...new Set(m.heroes.map((h) => h.hero_id))];
  // Parts this game was played on; if none were logged, the map's parts
  // for this kind of game.
  const played = new Set(m.heroes.flatMap((h) => h.parts));
  const stadium = ref.byId.get(m.mode_id)?.slug === "stadium";
  const parts = played.size ? ref.parts.filter((p) => played.has(p.id)) : ref.partsFor(m.map_id, stadium);
  const d = values?.draft ?? { me: heroIds[0], map: "1", part: "", ally: "", enemy: "", then: "" };
  const group = (title, hint, body) => html`<div class="ifgroup"><div class="t"><b>${title}</b><span>${hint}</span></div><div class="chipsel">${body}</div></div>`;
  const gradedHere = cues.filter((c) => current[c.id]).sort((a, b) => GRADE_ORDER[current[a.id]] - GRADE_ORDER[current[b.id]]);
  const lessonMode = values?.lessonMode ?? "new";
  const builder = html`<div class="builder when-new">
  <span class="tiny mono muted">If… pick what the lesson depends on. Leave a row empty to cover any.</span>
  <div class="ifgroups" data-if>
    ${group("I'm playing", "pick one", heroIds.map((id) => chip("if_me", id, ref.name(id), d.me === id)))}
    ${group("On map", "optional", chip("if_map", "1", `on ${ref.name(m.map_id)}`, d.map === "1", { type: "checkbox" }))}
    ${parts.length ? group("Part", "optional", parts.map((p) => chip("if_part", p.id, p.label, d.part === p.id))) : ""}
    ${allies.length ? group("With", "optional", allies.map((id) => chip("if_ally", id, `with ${ref.name(id)}`, d.ally === id))) : ""}
    ${enemies.length ? group("Against", "optional", enemies.map((id) => chip("if_enemy", id, `vs ${ref.name(id)}`, d.enemy === id))) : ""}
  </div>
  <label class="lbl" for="rv-then">…then</label>
  <input class="field" id="rv-then" name="then" value="${d.then}" placeholder="clear the high ground on 1st attack" autocomplete="off">
  <span class="small muted jsonly" data-preview></span>
  <div class="dashed" data-goal-nudge${d.me && d.map !== "1" && !d.part && !d.ally && !d.enemy ? "" : raw(" hidden")}><span class="small"><b>This saves as a goal.</b> With only your hero set, nothing in the game triggers it: it applies every game, so you count it correct/total instead of waiting for it to come up. If a goal already covers this hero, the new one queues behind it. Add a map, part, ally or enemy to make it a cue.</span></div>
</div>`;
  const sharpen = html`<div class="builder when-sharpen" style="flex-direction:column">
  <span class="small muted" data-sharpen-has${gradedHere.length ? "" : raw(" hidden")}>Pick a cue you graded above and rewrite its then.</span>
  <span class="small muted" data-sharpen-none${gradedHere.length ? raw(" hidden") : ""}>Grade a cue in section B first, then pick it here.</span>
  <div class="pick">${[...gradedHere, ...cues.filter((c) => !current[c.id])].map((c) => html`<label${current[c.id] ? "" : raw(" hidden")} data-sharpen-pick="${c.id}"><input type="radio" name="sharpen_cue" value="${c.id}" data-then="${c.then_text}"${values?.sharpenCue === c.id ? raw(" checked") : ""}><span class="tiny mono" data-grade-label style="color:${gradeColor(current[c.id])}">${current[c.id] ? GRADES.find((g) => g.value === current[c.id]).label.toLowerCase() : ""}</span><span>${cueSentence(c)}</span></label>`)}</div>
  <label class="lbl" for="rv-sharpen">…then, sharpened</label>
  <input class="field" id="rv-sharpen" name="sharpen_then" value="${values?.sharpenThen ?? ""}" placeholder="the sharper version" autocomplete="off">
</div>`;
  const lessonBody = html`<div class="lesson" style="display:flex;flex-direction:column;gap:12px">
  ${m.lesson && lessonSummary(ref, m.lesson)}
  <details${m.lesson && !values ? "" : raw(" open")} style="display:flex;flex-direction:column;gap:12px">
    ${m.lesson ? html`<summary class="btn sm" style="margin-bottom:12px">Change</summary>` : html`<summary hidden></summary>`}
    <div class="seg" role="radiogroup" aria-label="Lesson type" style="margin-bottom:12px">${chip("lesson_mode", "new", "New cue", lessonMode === "new", { toggle: false })}${chip("lesson_mode", "sharpen", "Sharpen a cue", lessonMode === "sharpen", { toggle: false })}</div>
    ${builder}${sharpen}
  </details>
</div>`;

  const mark = (ok, label) => html`<span class="${ok ? "ok" : ""}">${ok ? "✓" : "○"} ${label}</span>`;
  const body = html`<form class="narrow" method="post" action="/games/${m.id}/review" data-review>
  <div class="row" style="justify-content:space-between">
    <a class="btn" href="/log">← Back to log</a>
    <span class="small muted mono">${fmtDateTime(m.played_at, tz)} · ${mode}</span>
  </div>
  <div style="display:flex;flex-direction:column;gap:4px">
    <span class="eyebrow">Self VOD review</span>
    <h1 class="sm">${ref.name(m.map_id)}</h1>
    <span class="small muted">${lobby}</span>
  </div>
  <div class="marks">${mark(done.goals, "goal counts")}${mark(done.cues, "cues graded")}${mark(done.lesson, "lesson")}${m.reviewed_at ? html`<span class="ok">reviewed ${fmtDateTime(m.reviewed_at, tz)}</span>` : ""}</div>
  ${errorBox(errors)}
  ${notice && html`<div class="notice">${notice}</div>`}
  ${m.tilt && html`<div class="dashed"><span style="font-weight:600;color:var(--accent)">Tilt game</span><span class="small">${m.tilt}</span><span class="tiny muted">Flagged automatically from your check-ins. Only shown here.</span></div>`}
  <div class="row"><label class="lbl" style="flex:0 1 260px">Replay code<input class="field mono" name="replay_code" value="${values?.replay ?? m.replay_code ?? ""}" placeholder="from the replays tab" autocomplete="off" style="text-transform:uppercase"></label></div>
  ${panel("A", "Goals", null, goalRows)}
  ${panel("B", "Cues that came up", null, html`<span class="legend"><b>Missed</b> only saw it in the VOD · <b>Late</b> remembered too late or half did it · <b>Applied</b> did it, had to think · <b>Automatic</b> did it without thinking · <b>Didn't come up</b> the situation never happened, so the schedule doesn't move</span>
  ${cueRows.length ? cueRows : html`<span class="small muted">No cues match this game's heroes, map, allies or enemies yet.</span>`}`)}
  ${panel("C", "Lesson", "required · one cue from this map or matchup, or a goal", lessonBody)}
  <div class="finish">
    <button class="btn big" name="action" value="finish" data-finish>Mark reviewed</button>
    <button class="btn" name="action" value="save">Save for later</button>
    <span class="small muted" data-finish-hint>${missing.length ? `Still needed: ${missing.join(", ")}.` : "Ready to save."}</span>
  </div>
</form>`;
  return page(ctx, { title: `Review ${ref.name(m.map_id)}`, body, status: errors.length ? 400 : 200 });
}

async function tiltLine(ctx, m) {
  if (!ctx.user.track_checkins) return null;
  const { results } = await ctx.db
    .prepare("SELECT phase, valence, arousal, in_control, tilt_flag FROM checkins WHERE match_id = ? ORDER BY created_at")
    .bind(m.id)
    .all();
  const now = results.find((c) => c.phase === "now");
  if (!now?.tilt_flag) return null;
  const from = results.find((c) => c.phase === "coming_in");
  const ctrl = { yes: "in my control", partly: "partly", no: "not in my control" }[now.in_control];
  return `${from ? moodText(from.valence, from.arousal) : "?"} → ${moodText(now.valence, now.arousal)}${ctrl ? ` · cause: ${ctrl}` : ""}`;
}

export async function form(ctx) {
  const ref = await ctx.ref();
  const m = await load(ctx);
  m.tilt = await tiltLine(ctx, m);
  const { surfaced, rows } = await cuesFor(ctx, ref, m);
  const goals = await goalsForPicking(ctx.db, ctx.user.id, ctx.game.id);
  const notice = ctx.url.searchParams.has("saved") ? "Saved. Not marked reviewed yet." : null;
  return render(ctx, { ref, m, surfaced, cues: rows, goals, notice, hints: await hintData(ctx, m, rows) });
}

const lc = (s) => s.charAt(0).toLowerCase() + s.slice(1);

export async function save(ctx) {
  const ref = await ctx.ref();
  const m = await load(ctx);
  const f = await readForm(ctx.request);
  const { surfaced, rows } = await cuesFor(ctx, ref, m);
  const goalsList = await goalsForPicking(ctx.db, ctx.user.id, ctx.game.id);
  const errors = [];
  const int = (s) => (s === "" ? null : /^\d+$/.test(s) ? Number(s) : NaN);

  // A. goal counts
  const goals = [];
  const values = { goals: {}, grades: {}, replay: f.get("replay_code").toUpperCase() };
  for (const h of m.heroes) {
    const goal_id = f.has(`goal_${h.id}`) ? f.get(`goal_${h.id}`) || null : h.goal_id;
    if (goal_id && !goalsList.some((g) => g.id === goal_id)) errors.push("Unknown goal.");
    let correct = int(f.get(`c_${h.id}`));
    let total = int(f.get(`t_${h.id}`));
    const note = f.get(`note_${h.id}`) || null;
    values.goals[h.id] = { correct, total, note };
    if (Number.isNaN(correct) || Number.isNaN(total)) errors.push(`${h.hero_name}: counts are whole numbers.`);
    else if ((correct ?? 0) > (total ?? 0)) errors.push(`${h.hero_name}: correct can't be more than total.`);
    if (!total) { correct = null; total = null; }
    goals.push({ match_hero_id: h.id, goal_id, correct: correct ?? 0, total, note });
    h.goal_id = goal_id;
    h.total = total;
  }

  // B. grades
  const valid = new Set(GRADES.map((g) => g.value));
  const grades = {};
  for (const c of rows) {
    const g = f.get(`g_${c.id}`);
    grades[c.id] = valid.has(g) ? g : "";
    values.grades[c.id] = grades[c.id];
  }

  // C. lesson
  let lesson = { kind: "keep" };
  const mode = f.get("lesson_mode") === "sharpen" ? "sharpen" : "new";
  values.lessonMode = mode;
  values.draft = { me: f.get("if_me"), map: f.get("if_map"), part: f.get("if_part"), ally: f.get("if_ally"), enemy: f.get("if_enemy"), then: f.get("then") };
  values.sharpenCue = f.get("sharpen_cue");
  values.sharpenThen = f.get("sharpen_then");
  const heroIds = m.heroes.map((h) => h.hero_id);
  const others = (side) => m.others.filter((o) => o.side === side).map((o) => o.hero_id);
  if (mode === "new" && values.draft.then) {
    const d = values.draft;
    const me = heroIds.includes(d.me) ? d.me : null;
    const ally = others("ally").includes(d.ally) ? d.ally : null;
    const enemy = others("enemy").includes(d.enemy) ? d.enemy : null;
    const onMap = d.map === "1";
    const part = onMap && ref.parts.some((p) => p.id === d.part && p.map_id === m.map_id) ? d.part : null;
    if (!me && !onMap && !ally && !enemy) errors.push("Pick at least one thing the lesson depends on.");
    else if (!onMap && !ally && !enemy) {
      // Only the hero: nothing in the game triggers it, so it's a goal.
      // It queues behind whatever goal that hero plays under now.
      const current = pickGoal(goalsList, ref, me, m.played_at);
      const title = d.then.replace(/[.\s]+$/, "");
      lesson = { kind: "goal", goal: { scope_ref: me, title: title.charAt(0).toUpperCase() + title.slice(1), status: current ? "queued" : "active" } };
    } else {
      const ifText = [
        me && `I'm ${ref.name(me)}`,
        onMap && `on ${ref.name(m.map_id)}${part ? ` ${ref.name(part)}` : ""}`,
        ally && `with ${ref.name(ally)}`,
        enemy && `vs ${ref.name(enemy)}`,
      ].filter(Boolean).join(" ");
      lesson = { kind: "new", cue: { if_text: ifText.charAt(0).toUpperCase() + ifText.slice(1), then_text: lc(d.then.replace(/[.\s]+$/, "")), me_ref: me, map_id: onMap ? m.map_id : null, part_id: part, ally_ref: ally, enemy_ref: enemy } };
    }
  } else if (mode === "sharpen" && values.sharpenCue) {
    if (!rows.some((c) => c.id === values.sharpenCue)) errors.push("Pick a cue from this game to sharpen.");
    else if (!values.sharpenThen) errors.push("Write the sharpened then.");
    else lesson = { kind: "sharpen", cue_id: values.sharpenCue, then_text: values.sharpenThen.replace(/[.\s]+$/, "") };
  }

  if (errors.length) {
    m.tilt = await tiltLine(ctx, m);
    return render(ctx, { ref, m, surfaced, cues: rows, goals: goalsList, errors: [...new Set(errors)], values, hints: await hintData(ctx, m, rows) });
  }
  const hasLesson = lesson.kind !== "keep" || !!m.lesson;
  const missing = reviewGaps(m, surfaced, grades, hasLesson);
  const finish = f.get("action") === "finish";
  await saveReview(ctx.db, { m, replay_code: values.replay || null, goals, grades, lesson, reviewed: finish && !missing.length ? true : finish ? false : !!m.reviewed_at && !missing.length });
  if (finish && !missing.length) return redirect(`/log?reviewed=${m.id}`);
  return redirect(`/games/${m.id}/review?saved=1`);
}
