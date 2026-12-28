// Self VOD review, as rows: goals (one row per hero: correct / total and a
// note behind a toggle), cues that came up (one row each, graded with an
// icon strip), the lesson (If chips in one wrapping row plus a Then, or
// sharpen a cue you graded), then Mark reviewed. Progress sits beside it.
import { html, options, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fmtDateTime } from "../lib/time.js";
import { GRADES } from "../data/practice/cues.js";
import { goalsForPicking } from "../data/practice/goals.js";
import { checksFor } from "../data/practice/goal-checks.js";
import { goalScopeCell } from "./goal-bits.js";
import { listPatches } from "../data/ow/patches.js";
import { newerGames, replayState } from "../data/log/replay.js";
import { replayLine } from "./patches.js";
import { queueLine } from "./games.js";
import { getMatch, saveLobby } from "../data/log/matches.js";
import { cueRates, owedAfterWidening, partialOnly, recentGoalNotes, reviewGaps, saveReview, surfacedCues } from "../data/log/review.js";
import { pickGoal } from "../data/practice/goal-rank.js";
import { mentions } from "../lib/match.js";
import { cueMap, scopeKey, toScope } from "../lib/refs.js";
import { cueLine, cueScope, cueSentence, cueSource, ifParts, isScopeRef, lessonSummary, scopePhrase, scopeSelectOptions } from "./cue-bits.js";
import { lobbyOthers, refData, sideBlock } from "./log.js";
import { errorBox, mapThumb, page, partTags, portrait, tok } from "./layout.js";
import { moodText } from "./mood.js";
import { GRADE_ICONS } from "../icons.js";
import { partialLabel } from "../data/ref.js";
import { scopeJson, withScope, withScopes } from "../data/practice/scope.js";

const GRADE_HINT = {
  missed: "only saw it in the VOD",
  late: "remembered too late or half did it",
  applied: "did it, had to think",
  automatic: "did it without thinking",
  not_seen: "never happened; the schedule doesn't move",
};

// Is the cue scoped to exactly this one map?
const onMapOf = (c, mapId) => c.scope.map.length === 1 && c.scope.map[0] === mapId;
const GRADE_ORDER = { missed: 0, late: 1, not_seen: 2, applied: 3, automatic: 4 };

function panel(title, aside, body, id = null) {
  return html`<section class="rv-sec"${id ? raw(` id="${id}"`) : ""}>
  <div class="rv-h"><h2>${title}</h2>${aside ? html`<span class="aside">${aside}</span>` : ""}</div>
  ${body}
</section>`;
}

// The goal tally, shared with the home page's example: the goal and its two
// criteria, each beside the button that counts it, and the running count.
// demo: static copy, buttons shown, counts as text.
const tallyBtn = (kind, demo) => kind === "hit"
  ? html`<button type="button" class="tally hit" data-tally="hit" aria-label="Correct: add one to both"${demo ? "" : raw(" hidden")}>${raw(GRADE_ICONS.applied)}+1</button>`
  : html`<button type="button" class="tally miss" data-tally="miss" aria-label="Miss: add one to the total"${demo ? "" : raw(" hidden")}>${raw(GRADE_ICONS.missed)}+1</button>`;
const crit = (kind, text, demo) => html`<div class="rg-crit">${tallyBtn(kind, demo)}<span>${kind === "hit" ? html`<span class="ok-t">Correct</span>` : html`<span class="fail-t">Miss</span>`}${text ? html`<span class="faint"> when</span> ${text}` : ""}</span></div>`;
export const rgWhat = (g, demo = false) => html`<div class="rg-what">
      <span class="gr-title">${g.title}</span>
      ${crit("hit", g.success_text, demo)}
      ${crit("miss", g.failure_text, demo)}
    </div>`;
export const score = (prefix, id, c, t, target, demo = false) => {
  const p = t ? Math.round((100 * c) / t) : 0;
  return html`<div class="rg-score">
  <div class="counts">${demo ? html`<span class="mono">${c}</span><span class="faint">/</span><span class="mono">${t}</span>` : html`<input type="number" min="0" name="${prefix}c_${id}" value="${c}" inputmode="numeric" aria-label="Correct" data-c><span class="faint">/</span><input type="number" min="0" name="${prefix}t_${id}" value="${t}" inputmode="numeric" aria-label="Total" data-t>`}</div>
  <span class="rg-pct${target != null && t && p >= target ? " hit" : ""}" data-pct><span data-ratio>${t ? `${p}%` : "—"}</span>${target != null ? html`<span class="rg-tgt">target ${target}%</span>` : ""}</span>
  <span class="gmeter rg-meter"><i data-meter style="width:${p}%"></i>${target != null ? html`<b style="left:${target}%"></b>` : ""}</span>
  ${demo ? "" : html`<button type="button" class="linkish tally-undo" data-tally="undo" hidden>undo last</button>`}
</div>`;
};
// One grade button: the icon, with the name for screen readers and as a
// tooltip.
export const gradeChip = (name, g, on) =>
  html`<label class="gr-${g.value}" title="${g.label}"><input type="radio" name="${name}" value="${g.value}"${on ? raw(" checked") : ""} data-toggleable>${raw(GRADE_ICONS[g.value])}<span class="vh">${g.label}</span></label>`;

const chip = (name, value, label, on, { type = "radio", toggle = true } = {}) =>
  html`<label><input type="${type}" name="${name}" value="${value}"${on ? raw(" checked") : ""}${toggle && type === "radio" ? raw(" data-toggleable") : ""}>${label}</label>`;

async function load(ctx) {
  const m = await getMatch(ctx.db, ctx.user.id, ctx.params.id);
  if (!m || m.game_id !== ctx.game.id) throw new HttpError(404, "No such game.");
  m.replay = replayState(ctx.game, await listPatches(ctx.db), m);
  m.newer = m.replay && m.replay.state !== "wiped" ? await newerGames(ctx.db, m) : 0;
  return m;
}

// Cues to grade: the ones in scope for this game, then any already graded
// or owed here (imported gaps), even if their scope has changed since.
async function cuesFor(ctx, ref, m) {
  const surfaced = await surfacedCues(ctx.db, ref, m);
  const ids = [...new Set([...surfaced.map((c) => c.id), ...m.grades.map((g) => g.cue_id), ...m.gaps.map((g) => g.cue_id)])];
  const rows = [];
  if (ids.length) {
    const { results } = await ctx.db.prepare(`SELECT c.*, ${scopeJson("c")} FROM cues c WHERE id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(ids)).all();
    for (const id of ids) {
      const c = withScopes(results).find((r) => r.id === id);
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
  return { notes, rates: await cueRates(ctx.db, cues.map((c) => c.id), m.id, { ref: await ctx.ref(), cues }) };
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
  <button type="button" class="btn sm accent jsonly u-self-start" data-draft="${JSON.stringify(e.draft)}">Draft a cue: ${ref.name(h.hero_id)} ${e.label}</button>
</div>`;
  });
}

// Shown after a cue is graded "Didn't come up" when, counting this game,
// its situation came up in 25% or fewer of at least 5 graded games.
const gradeColor = (g) => (g === "missed" || g === "late" ? "var(--bad)" : g === "not_seen" ? "var(--muted)" : "var(--good)");

const NARROW = { min: 5, rate: 0.25 };
// A game the cue fits only through partial group members (Kiriko in Speed
// supports) can't make it look narrow: the ult may just not have happened.
const isNarrow = (r, grade, partial = false) => {
  if (grade !== "not_seen" || partial) return false;
  const shown = (r?.shown ?? 0) + 1;
  return shown >= NARROW.min && (r?.cameUp ?? 0) / shown <= NARROW.rate;
};

function render(ctx, { ref, m, surfaced, cues, goals, checks = [], errors = [], notice = null, justSaved = false, justLobby = false, values = null, hints = { notes: {}, rates: {} } }) {
  const tz = ctx.user.tz;
  const current = values?.grades ?? Object.fromEntries(m.grades.map((g) => [g.cue_id, g.grade]));
  const has = m.lessons.length > 0;
  // "Nothing new this game": only offered before any lesson is saved, and
  // only ticked when the player ticked it.
  const noLesson = !has && (values ? values.noLesson : !!m.no_lesson);
  const checkVals = checks.map((k) => values?.checks?.[k.id] ?? { correct: k.saved ? k.correct : 0, total: k.saved ? k.total : 0, none: k.saved && !k.total, answered: k.saved });
  const missing = reviewGaps(m, surfaced, current, has || noLesson, checkVals);
  const done = { goals: !missing.some((x) => x.startsWith("goal") || x === "the spot check"), cues: !missing.some((x) => x.includes("ungraded")), lesson: has || noLesson };
  const allies = m.others.filter((o) => o.side === "ally").map((o) => o.hero_id);
  const enemies = m.others.filter((o) => o.side === "enemy").map((o) => o.hero_id);
  // Allies and enemies as faces, named on hover.
  const faces = (ids) => html`<span class="faces">${ids.map((id) => html`<span title="${ref.name(id)}" role="img" aria-label="${ref.name(id)}">${portrait(ref, id, "sm")}</span>`)}</span>`;
  const names = (ids) => ids.map((id) => ref.name(id)).join(", ");
  const lobbyErr = errors.fields ?? null;
  const goalOpts = [{ value: "", label: "No goal" }, ...goals.filter((g) => !g.archived_at).map((g) => ({ value: g.id, label: g.status === "live" ? g.title : `${g.title} (${g.status})` }))];

  // A. goals
  // One card per hero: who and which goal on top, then the goal's two
  // criteria, each beside the button that counts it (correct adds to both
  // numbers, a miss to the total only), and the running count against the
  // target on the right. /app.js shows the buttons; without JavaScript the
  // two boxes are typed in as before and the criteria read as text.
  const goalRows = m.heroes.map((h) => {
    const g = goals.find((x) => x.id === h.goal_id);
    const c = values?.goals?.[h.id]?.correct ?? h.correct ?? 0;
    const t = values?.goals?.[h.id]?.total ?? h.total ?? 0;
    const note = values?.goals?.[h.id]?.note ?? h.note ?? "";
    return html`<div class="rg" data-goal-row${g ? raw(` data-target="${g.target_pct}"`) : ""}>
  <div class="rg-head">
    <span class="rg-who">${portrait(ref, h.hero_id, "sm")}<b>${ref.name(h.hero_id)}</b>${partTags(ref, h.parts)}</span>
    <details class="rg-change"${g ? "" : raw(" open")}><summary class="linkish small">${g ? "Change goal" : "Pick a goal"}</summary>
      <select class="field sm" name="goal_${h.id}" aria-label="Goal for ${ref.name(h.hero_id)}">${options(goalOpts, h.goal_id ?? "")}</select>
    </details>
  </div>
  ${g ? html`<div class="rg-body">
    ${rgWhat(g)}
    ${score("", h.id, c, t, g.target_pct)}
  </div>` : html`<span class="small faint">No goal for this hero. Pick one to count it this game.</span>${score("", h.id, c, t, null)}`}
  <label class="rg-note"><span class="rg-note-k">Note</span>
    <textarea class="field" name="note_${h.id}" rows="2" placeholder="What did the misses have in common? What made the hits work?" aria-label="Note on this goal" data-note>${note}</textarea>
  </label>
  ${g && splitHints(ref, m, h, note, hints.notes[g.id], tz)}
</div>`;
  });

  // A2. spot checks: a done goal, counted without having been carried in.
  // The player wasn't told before the game, which is the point.
  const checkRows = checks.map((k, i) => {
    const v = checkVals[i];
    return html`<div class="rg check-row${v.none ? " off" : ""}" data-goal-row data-check-row data-target="${k.target_pct}">
  <div class="rg-head">
    <span class="rg-who">${k.hero_id ? html`${portrait(ref, k.hero_id, "sm")}<b>${ref.name(k.hero_id)}</b><span class="faint" aria-hidden="true"> · </span>` : ""}${goalScopeCell(ref, k)}</span>
    <label class="small check"><input type="checkbox" name="ck_none_${k.id}" value="1"${v.none ? raw(" checked") : ""} data-check-none> Didn't come up</label>
  </div>
  <div class="rg-body">
    ${rgWhat(k)}
    ${score("ck_", k.id, v.correct, v.total, k.target_pct)}
  </div>
</div>`;
  });

  // B. cues
  const cueRows = cues.map((c) => {
    // The sentence already names the scope (with pictures) unless its If
    // was typed by hand; only then are the scope tags shown under it.
    const ip = ifParts(ref, c);
    const why = ip.art && !ip.extra ? [] : cueScope(ref, c).split(" · ").filter((x) => x !== "any game");
    const gap = m.gaps.find((g) => g.cue_id === c.id && !g.closed);
    const owed = !!gap;
    const r = hints.rates[c.id];
    const partial = partialOnly(ref, c, m);
    return html`<div class="cue-row" data-cue-row data-cue="${c.id}" data-shown="${r?.shown ?? 0}" data-came-up="${r?.cameUp ?? 0}"${partial.length ? raw(" data-partial") : ""}>
  <div class="cr-main">
    <span class="cue-text">${cueLine(ref, c)}</span>
    <div class="row u-gap6">${why.map((w) => html`<span class="why">${w}</span>`)}${partial.length ? html`<span class="why" title="These heroes count for the group only some of the time. If it never happened, grade Didn't come up.">only if ${partial.map((x) => partialLabel(ref, x)).join(" or ")}</span>` : ""}<span class="tiny muted">${cueSource(c)}</span>${owed ? html`<span class="tag bad">${gap.reason === "widened" ? "owed: scope widened" : "owed from the old tracker"}</span>` : ""}${surfaced.some((s) => s.id === c.id) ? "" : html`<span class="tag">out of scope now</span>`}</div>
  </div>
  <div class="seg grades-seg" role="radiogroup" aria-label="Grade this cue">${GRADES.map((g) => gradeChip(`g_${c.id}`, g, current[c.id] === g.value))}</div>
  <div class="dashed" data-narrow${isNarrow(r, current[c.id], partial.length > 0) ? "" : raw(" hidden")}>
    <span class="small"><b>May be too narrow.</b> Counting this game, its situation came up in <span data-narrow-text>${r?.cameUp ?? 0} of ${(r?.shown ?? 0) + 1}</span> games where the cue was in play. If the moment happens but looks different from how the cue describes it, rewrite the then so you'd recognize it.</span>
    <button type="button" class="btn sm jsonly u-self-start" data-sharpen="${c.id}">Rewrite it</button>
  </div>
</div>`;
  });

  // C. lesson
  // One If builder for both lesson types. New cue: starts from your hero
  // and this map. Sharpen: starts from the picked cue's If, so a context
  // that was a bit off can be fixed along with the then. Each slot has
  // quick picks for what was in this game, plus a select with every hero
  // and hero group (roles, curated groups, your own).
  const heroIds = [...new Set(m.heroes.map((h) => h.hero_id))];
  // Parts this game was played on (if none were logged, the map's parts
  // for this kind of game), plus any part a cue here is scoped to.
  const played = new Set(m.heroes.flatMap((h) => h.parts));
  const stadium = ref.byId.get(m.mode_id)?.slug === "stadium";
  const cueParts = new Set(cues.filter((c) => c.scope.map.length === 1 && c.scope.map[0] === m.map_id && c.part_id).map((c) => c.part_id));
  const parts = ref.parts.filter((p) => (played.size ? played.has(p.id) : ref.partsFor(m.map_id, stadium).includes(p)) || cueParts.has(p.id));
  const lessonMode = values?.lessonMode ?? "new";
  const d = values?.draft ?? { me: heroIds[0], map: "1", part: "", ally: "", enemy: "", then: "" };
  const group = (title, hint, body) => html`<div class="ifgroup" role="group" aria-label="${title} (${hint})">${body}</div>`;
  // Quick picks, then the select for anything else; the select holds the
  // slot's value only when it isn't one of the quick picks.
  const slot = (name, ids, word, value) => {
    const other = value && !ids.includes(value) ? value : "";
    return html`${ids.map((id) => chip(`if_${name}`, id, html`${portrait(ref, id, "xs")}${word === "as" ? "" : `${word} `}${ref.name(id)}`, value === id))}<select class="more" name="if_${name}_more" aria-label="${word} another hero or group" data-word="${word}">${scopeSelectOptions(ref, `${word} other…`, other)}</select>`;
  };
  const gradedHere = cues.filter((c) => current[c.id]).sort((a, b) => GRADE_ORDER[current[a.id]] - GRADE_ORDER[current[b.id]]);
  // What the builder loads when a cue is picked to sharpen.
  const builderScope = (c) => ({ me: c.scope.me.join(","), map: onMapOf(c, m.map_id) ? "1" : "", part: onMapOf(c, m.map_id) ? c.part_id ?? "" : "", ally: c.scope.ally.join(","), enemy: c.scope.enemy.join(","), then: c.then_text });
  const sharpenPick = html`<div class="when-sharpen u-col10-mb12">
  <span class="small muted" data-sharpen-has${gradedHere.length ? "" : raw(" hidden")}>Pick a cue you graded above. Its If and Then load below: fix the context if it was off, and rewrite the then.</span>
  <span class="small muted" data-sharpen-none${gradedHere.length ? raw(" hidden") : ""}>Grade a cue in section B first, then pick it here.</span>
  <div class="pick">${[...gradedHere, ...cues.filter((c) => !current[c.id])].map((c) => html`<label${current[c.id] ? "" : raw(" hidden")} data-sharpen-pick="${c.id}"><input type="radio" name="sharpen_cue" value="${c.id}" data-scope="${JSON.stringify(builderScope(c))}"${values?.sharpenCue === c.id ? raw(" checked") : ""}><span class="tiny" data-grade-label style="color:${gradeColor(current[c.id])}">${current[c.id] ? GRADES.find((g) => g.value === current[c.id]).label.toLowerCase() : ""}</span><span>${cueSentence(c)}</span></label>`)}</div>
  <input type="hidden" name="sharpen_from" value="${values?.sharpenFrom ?? ""}">
</div>`;
  // The If starts as one line (your hero, this map by default) with Change, so
  // the page isn't a wall of chips; the line follows the picks (review-form.js).
  const ifText = [d.me && `As ${ref.name(d.me)}`, d.map === "1" && `on ${ref.name(m.map_id)}`, d.ally && `with ${ref.name(d.ally)}`, d.enemy && `vs. ${ref.name(d.enemy)}`].filter(Boolean).join(", ") || "Pick your hero";
  const builder = html`<div class="builder">
  <div class="if-row"><b class="cue-k">If</b>
  <details class="if-d">
    <summary><span data-if-summary>${ifText}</span> <span class="btn sm">Change</span></summary>
  <div class="ifgroups chipsel" data-if>
    ${group("I'm playing", "pick one", slot("me", heroIds, "as", d.me))}
    ${group("On map", "optional", chip("if_map", "1", html`${mapThumb(ref, m.map_id, "xs")}on ${ref.name(m.map_id)}`, d.map === "1", { type: "checkbox" }))}
    ${parts.length ? group("Part", "optional", parts.map((p) => chip("if_part", p.id, p.label, d.part === p.id))) : ""}
    ${group("With", "optional", slot("ally", allies, "with", d.ally))}
    ${group("Against", "optional", slot("enemy", enemies, "vs", d.enemy))}
  </div>
  </details></div>
  <span class="tiny muted when-new">Pick your hero, then anything else the lesson depends on.</span>
  <div class="if-row"><label class="cue-k" for="rv-then">Then</label>
  <input class="field" id="rv-then" name="then" value="${d.then}" placeholder="clear the high ground on 1st attack" autocomplete="off"></div>
  <span class="small muted jsonly" data-preview></span>
  <div class="dashed when-new" data-goal-nudge${d.me && d.map !== "1" && !d.part && !d.ally && !d.enemy ? "" : raw(" hidden")}><span class="small"><b>This saves as a goal.</b> With only your hero set, nothing in the game triggers it: it applies every game, so you count it correct/total instead of waiting for it to come up. If a goal already covers this hero, the new one queues behind it. Add a map, part, ally or enemy to make it a cue.</span></div>
</div>`;
  // Lessons so far, then the builder for one more. "Save lesson" keeps the
  // rest of the review and brings the builder back empty for the next one.
  const lessonBody = html`<div class="lesson u-col12">
  ${has && html`<div class="lessons">${m.lessons.map((l) => lessonSummary(ref, l))}</div>`}
  <details${has && !values && !justSaved ? "" : raw(" open")} class="u-col12">
    ${has ? html`<summary class="btn sm u-mb12">Add another lesson</summary>` : html`<summary hidden></summary>`}
    <div class="seg u-mb12" role="radiogroup" aria-label="Lesson type" >${chip("lesson_mode", "new", "New cue", lessonMode === "new", { toggle: false })}${chip("lesson_mode", "sharpen", "Rewrite a cue", lessonMode === "sharpen", { toggle: false })}</div>
    ${sharpenPick}${builder}
    <div class="row u-mt12"><button class="btn" name="action" value="lesson">Save lesson</button><span class="small muted">Keeps the rest of the review and clears this for another.</span></div>
  </details>
  ${!has && html`<label class="check small no-lesson"><input type="checkbox" name="no_lesson" value="1" data-no-lesson${noLesson ? raw(" checked") : ""}>Nothing new this game <span class="muted">· finish without a lesson. A lesson typed above still saves.</span></label>`}
</div>`;

  const mark = (ok, label) => html`<span class="${ok ? "ok" : ""}">${ok ? "✓" : "○"} ${label}</span>`;
  const legend = html`<ul class="glegend-list">${GRADES.map((g) => html`<li class="gr-${g.value}">${raw(GRADE_ICONS[g.value])}<span><b>${g.label}</b> ${GRADE_HINT[g.value]}</span></li>`)}</ul>`;
  const body = html`${refData(ref)}<form class="review" id="rv-form" method="post" action="/games/${m.id}/review" data-review>
  <div class="rv-facts">
    <div class="rv-f rv-played"><span class="rv-k">Played</span><div class="rv-line"><span class="num">${fmtDateTime(m.played_at, tz)}</span><span class="muted">${queueLine(ref, m)}</span></div></div>
    <div class="rv-f rv-replay"><label class="rv-k" for="rv-code">Replay</label><div class="rv-line"><input class="field mono u-upper" id="rv-code" name="replay_code" value="${values?.replay ?? m.replay_code ?? ""}" placeholder="ABC123" autocomplete="off" >
    ${m.replay && html`<span class="small ${m.replay.state === "live" ? "muted" : "rv-due"}">${replayLine(m.replay, tz, { hasCode: !!m.replay_code, newer: m.newer })}</span>`}</div></div>
    <div class="rv-f"><span class="rv-k">As</span><div class="rv-line">${m.heroes.map((h, i) => html`${i ? html`<span class="faint">→</span>` : ""}${tok(portrait(ref, h.hero_id, "sm"), h.hero_name)}`)}</div></div>
    <div class="rv-f"><span class="rv-k">With</span><div class="rv-line">${allies.length ? faces(allies) : html`<span class="faint">not logged</span>`}</div></div>
    <div class="rv-f"><span class="rv-k">Against</span><div class="rv-line">${enemies.length ? faces(enemies) : html`<span class="faint">not logged</span>`}</div></div>
    <details class="rv-lobby" id="lobby"${lobbyErr?.size || justLobby ? raw(" open") : ""}>
      <summary><span class="btn sm">${allies.length || enemies.length ? "Edit lobby" : "Add lobby"}</span>${!allies.length && !enemies.length && html`<span class="small muted">optional · cues about who you played with or against can't come up without it</span>`}</summary>
      <div class="lobby-box">
        <p class="small muted u-m0">The replay shows both teams. Add who you saw, swaps included; cues that match them will come up to grade.</p>
        <div class="lobby-cols">
          ${sideBlock("allies", "Played with", values?.lobby?.allies ?? names(allies), "allies your cues care about; add their swaps too", lobbyErr)}
          ${sideBlock("enemies", "Played against", values?.lobby?.enemies ?? names(enemies), "every enemy hero seen, swaps included", lobbyErr)}
        </div>
        <div class="row"><button class="btn" name="action" value="lobby">Save lobby</button><span class="small muted">Keeps the rest of the review as it is.</span></div>
      </div>
    </details>
  </div>
  <div class="rv-cols">
  <div class="rv-main">
  ${errorBox(errors)}
  ${notice && html`<div class="notice">${notice}</div>`}
  ${!ctx.flags.first_loop && html`<div class="first-notes">
    <h2>Your first review</h2>
    <p><b>1.</b> Open the replay code in game. Free camera beats your own view: you see what you missed.</p>
    <p><b>2.</b> Watch once for the goal only. Tap ✓ +1 or ✕ +1 each time it comes up.</p>
    <p><b>3.</b> Pick the one moment you'd most like back. Write what to do next time that situation comes up. That's the lesson.</p>
    <p class="tiny faint">No replay? Review from memory; counts are rougher but the lesson still works.</p>
  </div>`}
  ${m.tilt && html`<div class="dashed"><span class="u-accent-b">Tilt game</span><span class="small">${m.tilt}</span><span class="tiny muted">Flagged automatically from your check-ins. Only shown here.</span></div>`}
  ${panel("Goals", null, html`<div class="rv-rows">${goalRows}</div>`)}
  ${checkRows.length ? panel("Spot check", "a goal you've marked done", html`<p class="small muted rv-note">You didn't carry this one into the game. Count it anyway: holding the target without thinking about it is how you know it stuck.</p><div class="rv-rows">${checkRows}</div>`) : ""}
  ${panel("Cues that came up", null, cueRows.length ? html`<div class="rv-rows">${cueRows}</div>` : ctx.flags.first_loop ? html`<span class="small muted">No cues match this game's heroes, map, allies or enemies yet.</span>` : html`<span class="small muted">None yet, which is expected. The lesson below becomes your first cue, and later reviews ask you to grade it whenever its situation shows up.</span>`)}
  ${panel("Lessons", "a new or rewritten cue, or a goal", lessonBody, "lessons")}
  <div class="finish">
    <span class="small muted" data-finish-hint aria-live="polite">${missing.length ? `Still needed: ${missing.join(", ")}.` : "Ready to save."}</span>
    <div class="row u-gap14">
      <button class="btn big" name="action" value="finish" data-finish>Mark reviewed</button>
      <button class="btn" name="action" value="save">Save for later</button>
    </div>
  </div>
  </div>
  <aside class="rv-side">
    <span class="eyebrow">Progress</span>
    <div class="marks">${mark(done.goals, "goal counts")}${mark(done.cues, "cues graded")}${mark(done.lesson, noLesson ? "nothing new this game" : "lesson")}${m.reviewed_at ? html`<span class="ok">reviewed ${fmtDateTime(m.reviewed_at, tz)}</span>` : ""}</div>
    <span class="eyebrow">Grades</span>
    ${legend}
  </aside>
  </div>
</form>`;
  // Edit game saves what's typed so far (like Save for later), then opens
  // the game's edit form, which comes back here.
  return page(ctx, {
    title: `Review ${ref.name(m.map_id)}`,
    crumb: [["/games", "Games"], ["/games?f=to_review", "To review"]],
    heading: html`<span class="rv-map">${mapThumb(ref, m.map_id, "lg")}${ref.name(m.map_id)}</span>`,
    actions: html`<button class="btn" form="rv-form" name="action" value="edit">Edit game</button>`,
    body,
    status: errors.length ? 400 : 200,
  });
}

async function tiltLine(ctx, m) {
  if (!ctx.settings.track_checkins) return null;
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
  const checks = await checksFor(ctx.db, ref, m);
  const sp = ctx.url.searchParams;
  const justSaved = sp.has("lesson");
  const owed = Number(sp.get("owed")) || 0;
  const lobbyN = sp.has("lobby") ? Number(sp.get("lobby")) || 0 : null;
  const notice = lobbyN !== null ? `Lobby saved. ${lobbyN > 0 ? `${lobbyN} more cue${lobbyN === 1 ? "" : "s"} came up for this game: grade ${lobbyN === 1 ? "it" : "them"} below.` : "No new cues matched."}` : owed > 0 ? `The rewritten If fits ${owed} earlier game${owed === 1 ? "" : "s"} whose replay you can still watch. ${owed === 1 ? "It owes" : "They owe"} that cue a grade.` : sp.has("saved") ? "Saved. Not marked reviewed yet." : sp.has("edited") ? "Game updated." : null;
  return render(ctx, { ref, m, surfaced, cues: rows, goals, checks, notice, justSaved, hints: await hintData(ctx, m, rows) });
}

const lc = (s) => s.charAt(0).toLowerCase() + s.slice(1);

export async function save(ctx) {
  const ref = await ctx.ref();
  let m = await load(ctx);
  const f = await readForm(ctx.request);
  let { surfaced, rows } = await cuesFor(ctx, ref, m);
  const goalsList = await goalsForPicking(ctx.db, ctx.user.id, ctx.game.id);
  const errors = Object.assign([], { fields: new Set() });
  // Save lobby: the Played with / against picks change first, so the cues
  // that now match this game are the ones graded below.
  let lobbyNew = 0;
  if (f.get("action") === "lobby") {
    const others = lobbyOthers(ref, f.get("allies"), f.get("enemies"), errors);
    if (!errors.length) {
      const before = surfaced.length;
      await saveLobby(ctx.db, { userId: ctx.user.id, matchId: m.id, others });
      m = await load(ctx);
      ({ surfaced, rows } = await cuesFor(ctx, ref, m));
      lobbyNew = Math.max(0, surfaced.length - before);
    }
  }
  const int = (s) => (s === "" ? null : /^\d+$/.test(s) ? Number(s) : NaN);

  // A. goal counts
  const goals = [];
  const values = { goals: {}, grades: {}, replay: f.get("replay_code").toUpperCase(), noLesson: f.get("no_lesson") === "1" };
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
    goals.push({ pick_id: h.id, goal_id, correct: correct ?? 0, total, note });
    h.goal_id = goal_id;
    h.total = total;
  }

  // A2. spot checks
  const checks = await checksFor(ctx.db, ref, m);
  values.checks = {};
  const checkSave = [];
  for (const k of checks) {
    const none = f.get(`ck_none_${k.id}`) === "1";
    let correct = int(f.get(`ck_c_${k.id}`) ?? "");
    let total = int(f.get(`ck_t_${k.id}`) ?? "");
    if (Number.isNaN(correct) || Number.isNaN(total)) errors.push(`${k.title}: counts are whole numbers.`);
    else if ((correct ?? 0) > (total ?? 0)) errors.push(`${k.title}: correct can't be more than total.`);
    if (none) { correct = 0; total = 0; }
    const answered = none || total > 0;
    values.checks[k.id] = { correct: correct ?? 0, total: total ?? 0, none, answered };
    checkSave.push({ goal_id: k.goal_id, hero_id: k.hero_id ?? null, correct: correct ?? 0, total: total ?? 0, answered });
  }

  // B. grades
  const valid = new Set(GRADES.map((g) => g.value));
  const grades = {};
  for (const c of rows) {
    const g = f.get(`g_${c.id}`);
    grades[c.id] = valid.has(g) ? g : "";
    values.grades[c.id] = grades[c.id];
  }

  // C. lesson. Each If slot is a quick pick or, failing that, the select.
  let lesson = { kind: "keep" };
  const mode = f.get("lesson_mode") === "sharpen" ? "sharpen" : "new";
  values.lessonMode = mode;
  const pickSlot = (n) => f.get(`if_${n}`) || f.get(`if_${n}_more`) || "";
  values.draft = { me: pickSlot("me"), map: f.get("if_map"), part: f.get("if_part"), ally: pickSlot("ally"), enemy: pickSlot("enemy"), then: f.get("then") };
  values.sharpenCue = f.get("sharpen_cue");
  values.sharpenFrom = f.get("sharpen_from");
  // The picked If as cue fields, or an error.
  const readScope = () => {
    const dr = values.draft;
    if (![dr.me, dr.ally, dr.enemy].every((id) => isScopeRef(ref, id))) return { error: "Unknown hero or group." };
    const onMap = dr.map === "1";
    const part = onMap && ref.parts.some((p) => p.id === dr.part && p.map_id === m.map_id) ? dr.part : null;
    return { part_id: part, scope: toScope({ me: dr.me, map: onMap ? m.map_id : "", ally: dr.ally, enemy: dr.enemy }) };
  };
  const context = (sc) => sc.scope.map.length || sc.scope.ally.length || sc.scope.enemy.length;
  const then = (values.draft.then ?? "").replace(/[.\s]+$/, "");
  if (mode === "new" && then) {
    const sc = readScope();
    if (sc.error) errors.push(sc.error);
    else if (!sc.scope.me.length && !context(sc)) errors.push("Pick at least one thing the lesson depends on.");
    else if (!context(sc)) {
      // Only the hero (or a group): nothing in the game triggers it, so
      // it's a goal. It queues behind the goal that already covers it.
      const me = sc.scope.me[0];
      const isGroup = ref.groups.some((g) => g.id === me);
      const current = isGroup ? goalsList.find((g) => g.status === "live" && !g.archived_at && g.scope_kind === "group" && g.scope_ref === me) : pickGoal(goalsList, ref, me, m.played_at);
      lesson = { kind: "goal", goal: { scope_ref: me, title: then.charAt(0).toUpperCase() + then.slice(1), queue: Boolean(current) } };
    } else {
      lesson = { kind: "new", cue: { if_text: scopePhrase(ref, sc), then_text: lc(then), ...sc } };
    }
  } else if (mode === "sharpen" && values.sharpenCue) {
    const c = rows.find((x) => x.id === values.sharpenCue);
    if (!c) errors.push("Pick a cue from this game to rewrite.");
    else if (!then) errors.push("Write the rewritten then.");
    else if (values.sharpenFrom !== c.id) {
      // The builder wasn't loaded from this cue (no JavaScript): only the
      // then changes.
      lesson = { kind: "sharpen", cue_id: c.id, then_text: then };
    } else {
      let sc = readScope();
      // A cue from another map keeps that map (this game's builder can't
      // show it); change it on the cue's own page.
      if (!sc.error && cueMap(c).length && !onMapOf(c, m.map_id) && !sc.scope.map.length) sc = { ...sc, scope: { ...sc.scope, map: c.scope.map }, part_id: c.part_id };
      // Likewise a hero slot holding several picks: the builder shows one,
      // so a slot left blank keeps the cue's list.
      if (!sc.error) for (const k of ["me", "ally", "enemy"]) if (!sc.scope[k].length && c.scope[k].length > 1) sc = { ...sc, scope: { ...sc.scope, [k]: c.scope[k] } };
      if (sc.error) errors.push(sc.error);
      else if (!context(sc)) errors.push("A cue needs a map, part, ally or enemy in its If. With only a hero it's a goal: save it as a new lesson instead.");
      else {
        const same = scopeKey(c.scope) === scopeKey(sc.scope) && (c.part_id ?? null) === (sc.part_id ?? null);
        lesson = { kind: "sharpen", cue_id: c.id, then_text: then, scope: same ? null : { ...sc, if_text: scopePhrase(ref, sc) } };
      }
    }
  }

  if (f.get("action") === "lesson" && lesson.kind === "keep" && !errors.length) errors.push(mode === "sharpen" ? "Pick a cue to rewrite and write the new then." : "Write the lesson's then first.");
  if (errors.length) {
    m.tilt = await tiltLine(ctx, m);
    return render(ctx, { ref, m, surfaced, cues: rows, goals: goalsList, checks, errors: Object.assign([...new Set(errors)], { fields: errors.fields }), values, hints: await hintData(ctx, m, rows) });
  }
  const hasLesson = lesson.kind !== "keep" || m.lessons.length > 0;
  // A lesson, typed or saved, wins over "Nothing new this game".
  const noLesson = !hasLesson && values.noLesson;
  const missing = reviewGaps(m, surfaced, grades, hasLesson || noLesson, checkSave);
  const finish = f.get("action") === "finish";
  await saveReview(ctx.db, { m, replay_code: values.replay || null, goals, grades, lesson, noLesson, checks: checkSave, reviewed: finish && !missing.length ? true : finish ? false : !!m.reviewed_at && !missing.length });
  // A rewritten If that reaches games it didn't before: the ones whose
  // replay can still be watched now owe the cue a grade.
  let owed = 0;
  if (lesson.kind === "sharpen" && lesson.scope) {
    const before = rows.find((c) => c.id === lesson.cue_id);
    const after = withScope(await ctx.db.prepare(`SELECT c.*, ${scopeJson("c")} FROM cues c WHERE id = ?`).bind(lesson.cue_id).first());
    if (!after.archived_at) owed = await owedAfterWidening(ctx.db, ref, ctx.game, before, after);
  }
  if (f.get("action") === "lobby") return redirect(`/games/${m.id}/review?lobby=${lobbyNew}#lobby`);
  if (f.get("action") === "lesson") return redirect(`/games/${m.id}/review?lesson=1${owed ? `&owed=${owed}` : ""}#lessons`);
  if (f.get("action") === "edit") return redirect(`/games/${m.id}/edit?back=review`);
  if (finish && !missing.length) return redirect(ctx.flags.first_loop ? `/games?f=to_review&reviewed=${m.id}` : "/start/done");
  return redirect(`/games/${m.id}/review?saved=1`);
}
