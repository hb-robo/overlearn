// The quick log as one panel (mockup A): a row per field, label on the
// left, the review queue on the right as one line per game. The goals to
// take into a match live on the Next up home, not here: the log is for
// after the game. Check-ins fold into one optional row at the end. Works
// without JavaScript; /app.js adds shorthand suggestions, hero chips, the
// swapped-hero rows and the tilt prompt.
import { setFlag } from "../data/people/user-settings.js";
import { html, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fromLocalInput, nowIso, toLocalInput } from "../lib/time.js";
import { goalsForPicking } from "../data/practice/goals.js";
import { carriedCheckin, fillComingIn, getMatch, lastLogged, saveMatch } from "../data/log/matches.js";
import { partialOnly, saveReview, surfacedCues } from "../data/log/review.js";
import { pickGoal } from "../data/practice/goal-rank.js";
import { GRADES } from "../data/practice/cues.js";
import { cueLine } from "./cue-bits.js";
import { gradeChip } from "./review.js";
import { partialLabel } from "../data/ref.js";
import { queueFor, reviewList } from "./review-queue.js";
import { errorBox, mapThumb, page, partTag, portrait } from "./layout.js";
import { formRow as panel, seg } from "./form-bits.js";
import { CONTROL, isSpike, moodGrid, moodText, parseMood } from "./mood.js";
import { MAP_ID } from "../data/log/match-sql.js";

const QUEUES = [
  { value: "competitive", label: "Competitive" },
  { value: "quickplay", label: "Quick Play" },
  { value: "stadium", label: "Stadium" },
];
// Group size: who you queued with, by party size. Max from the game module.
const STACK_NAMES = { 1: "Solo", 2: "Duo", 3: "Trio" };
export const stackName = (n) => STACK_NAMES[n] ?? `${n}-stack`;
// Six-stack only exists in a 6v6 format; the form keeps its radio so picking one shows it.
// Solo, Duo, Trio... on desktop; on a phone the bar shows 2 to 6 so all six fit (Solo stays Solo).
// The full name is the tooltip and what the folded queue line shows.
const stacks = (max, sixOk) => Array.from({ length: max }, (_, i) => ({
  value: i + 1,
  label: i ? html`<span class="n-s">${String(i + 1)}</span><span class="n-l">${stackName(i + 1)}</span>` : "Solo",
  title: stackName(i + 1),
  hidden: i + 1 === 6 && !sixOk,
}));
const shortFormat = (name) => name.replace(/ role queue$/i, " RQ").replace(/ open queue$/i, " OQ");
// How a carried-over Coming in is described, relative to the game's time.
function carriedNote(carried, atMs = Date.now()) {
  if (!carried) return "";
  const mins = Math.round((atMs - Date.parse(carried.created_at)) / 60000);
  const from = carried.phase === "now" ? "game" : "check-in";
  return `Carried over from your last ${from}, ${mins < 1 ? "right before this one" : `${mins} min before this one`} (outlined)`;
}
// The Coming in a game played at atMs inherits: the latest check-in in the
// 30 minutes before it. Used on load, on save, and when Played changes.
async function carriedAt(ctx, atMs) {
  return carriedCheckin(ctx.db, ctx.user.id, ctx.game.id, Number.isFinite(atMs) ? atMs : Date.now());
}

// Hero and map lists for the browser's suggestions, in the page as JSON.
export function refData(ref) {
  const json = JSON.stringify({
    heroes: ref.heroEntries.map(({ id, name, tag, aliases }) => ({ name, tag, aliases, pic: "heroes", slug: ref.byId.get(id)?.slug })),
    maps: ref.mapEntries.map(({ id, name, tag, aliases }) => ({ name, tag, aliases, pic: "maps", slug: ref.byId.get(id)?.slug })),
  }).replace(/</g, "\\u003c");
  return html`<script type="application/json" id="ref-data">${raw(json)}</script>`;
}


// Every map but Stadium's rounds logs in steps that open as they are needed.
// First the match: which places it visited (sections, sub-maps or points; a
// full game is not a full map) and, in Quick Play on a map with sides, which
// side was played, since Quick Play is one side all game. Then per hero: on
// for the full game unless the player says "Some of game", and only then do the
// chips show (the places the match visited, the sides, OT). Competitive plays
// both sides, so its chips include them. Push has no places and no sides, so
// there is nothing to pick. Stadium keeps its round toggles.
const toggled = (queue) => queue !== "stadium";
const isSided = (available) => available.some((p) => p.situation);
const isSide = (p) => p.situation && p.kind === "side";
// The chips a queue offers.
const shownParts = (available, queue) => (queue === "quickplay" ? available.filter((p) => !isSide(p)) : available);
// What the browser compares to know whether to swap the toggles in: the chips
// on offer and, on a map with sides, whether the queue changes how they work.
const partsKey = (available, queue) => `${shownParts(available, queue).map((p) => p.slug).join(",")}${isSided(available) ? `|${queue === "quickplay" ? "qp" : "all"}` : ""}`;
// The stages of a map (sections, sub-maps, points) as the places a match can visit.
const stagesOf = (available) => available.filter((p) => !p.situation);
const hasPlaces = (available, queue) => toggled(queue) && stagesOf(available).length > 1;
const chipTag = (p) => (p.kind === "swap" ? html`<span title="Swapped to this hero in round clutch time">OT</span>` : partTag(p.label));

// Sides, sections, sub-maps or rounds a hero was played on, as toggles.
// Elsewhere all start on; pv_<i> marks that the toggles were shown, so none
// ticked means none. On a map with sides, pm_<i> is "full" or "some" and
// the toggles start off: nothing ticked under "Some of game" is the full game.
function partChips(i, available, picked, { queue = "competitive", mode = null, places = null } = {}) {
  if (!available.length) return "";
  const shown = shownParts(available, queue);
  if (toggled(queue)) {
    const some = mode === "some" || (picked?.length ?? 0) > 0;
    const on = (p) => Array.isArray(picked) && picked.includes(p.slug);
    // Chips for places the match did not visit stay out of the way.
    const out = (p) => !p.situation && places?.length && !places.includes(p.slug);
    return html`<div class="parts-pick" data-parts>
  <div class="seg sub-seg parts-mode" role="radiogroup" aria-label="How much of the game this hero played"><label><input type="radio" name="pm_${i}" value="full"${some ? "" : raw(" checked")}>Full game</label><label><input type="radio" name="pm_${i}" value="some"${some ? raw(" checked") : ""}>Some of game</label></div>
  <div class="seg sub-seg parts-chips" role="group" aria-label="Which parts of the game">${shown.map((p) => html`<label${p.situation ? "" : raw(` data-place="${p.slug}"`)}${out(p) ? raw(" hidden") : ""}><input type="checkbox" name="parts_${i}" value="${p.slug}"${on(p) && !out(p) ? raw(" checked") : ""}>${chipTag(p)}</label>`)}</div>
</div>`;
  }
  const on = (p) => (picked == null || picked === ALL_PARTS ? true : picked.includes(p.slug));
  return html`<div class="seg sub-seg" role="group" aria-label="Sub-maps or rounds played on this hero" data-parts><input type="hidden" name="pv_${i}" value="1">${shown.map(
    (p) => html`<label><input type="checkbox" name="parts_${i}" value="${p.slug}"${on(p) ? raw(" checked") : ""}>${partTag(p.label)}</label>`,
  )}</div>`;
}

// Quick Play on a map with sides is one side all game: asked once per match.
function sideChoice(available, queue, side) {
  if (!isSided(available) || queue !== "quickplay") return "";
  const sides = available.filter(isSide);
  return html`<div class="seg sub-seg side-choice" role="radiogroup" aria-label="Your side"><span class="seg-k">Your side</span>${sides.map((p) => html`<label><input type="radio" name="side" value="${p.slug}" required${side === p.slug ? raw(" checked") : ""}>${p.label}</label>`)}</div>`;
}

// Which places the match visited (sections, sub-maps or points). Empty means
// not recorded, and every place is then offered to each hero.
function placesBlock(available, queue, places) {
  if (!hasPlaces(available, queue)) return "";
  const stages = stagesOf(available);
  return html`<div class="seg sub-seg places" role="group" aria-label="Places this match visited" data-places data-places-key="${stages.map((p) => p.slug).join(",")}"><span class="seg-k">Places played</span>${stages.map((p) => html`<label><input type="checkbox" name="place" value="${p.slug}"${places?.includes(p.slug) ? raw(" checked") : ""}>${partTag(p.label)}</label>`)}<span class="hint">tick what the match reached. Cues for a section, sub-map or point can't come up without it, for a hero on the full game</span></div>`;
}

// The portrait of the hero a row's text resolves to, or an empty square.
const rowFace = (ref, text) => {
  const h = text ? ref.findHero(text) : null;
  return html`<span class="pic-slot" data-face>${h ? portrait(ref, h.id) : html`<span class="portrait empty" aria-hidden="true"></span>`}</span>`;
};

// aria-invalid for a field named in a rejected save, so a screen reader says
// which one to fix, not only that something is wrong.
const flag = (invalid, name) => (invalid?.has(name) ? raw(' aria-invalid="true"') : "");

function heroRow(ref, i, row, available, { spare = false, first = false, invalid = null, queue = "competitive", places = null } = {}) {
  return html`<div class="row${spare ? " spare" : ""}" data-hero-row>
  ${rowFace(ref, row.text)}
  <div class="grow u-fb220"><input class="field" name="hero_${i}" value="${row.text}" placeholder="${first ? "Kiriko, or kiri" : "swapped to…"}" aria-label="Hero played" autocomplete="off" data-combo="heroes"${flag(invalid, `hero_${i}`)}></div>
  <div data-parts-slot>${partChips(i, available, row.parts, { queue, mode: row.mode, places })}</div>
  <button type="button" class="icon-btn jsonly" aria-label="Remove hero" data-remove-row>×</button>
</div>`;
}

export function sideBlock(id, title, value, hint, invalid = null) {
  return html`<div class="side" data-chips>
  <label class="lbl" for="${id}">${title}</label>
  <div class="grow"><input class="field" id="${id}" name="${id}" value="${value}" placeholder="hero, Enter to add" autocomplete="off" data-combo="heroes"${flag(invalid, id)}></div>
  <div class="chips jsonly"></div>
  <span class="hint">${hint}<span class="nojs"> Separate heroes with commas.</span></span>
</div>`;
}

// One form for logging a new game and editing an existing one. Editing
// leaves out the check-in panels: check-ins are edited on their own page.
export function logForm(ctx, { ref, v, errors = [], invalid = errors.fields, editing = null, back = null, carried = null, carriedFor = Date.now(), queue = null, saved = null, queueKnown = false }) {
  const tz = ctx.user.tz;
  const start = v.start ?? (carried ? { valence: carried.valence, arousal: carried.arousal } : null);
  const formats = ref.formats.map((f) => ({ value: f.id, label: shortFormat(f.name), stadiumOk: /5v5/.test(f.name) }));
  const heroes = v.heroes.length ? v.heroes : [{ text: "", parts: null }];
  const map = v.map ? ref.findMap(v.map) : null;
  const available = map ? ref.partsFor(map.id, v.queue === "stadium") : [];
  const spares = Math.max(1, 4 - heroes.length);
  // back=review: the edit was opened from the review page, so saving or
  // cancelling returns there instead of the game page.
  const action = editing ? `/games/${editing.id}/edit${back === "review" ? "?back=review" : ""}` : "/log";
  const leave = editing && (back === "review" ? `/games/${editing.id}/review` : `/games/${editing.id}`);
  const sections = [];
  // Check-ins are skipped when editing (they have their own page) and when
  // the player has turned them off.
  const moods = !editing && !!ctx.settings.track_checkins;
  // The queue usually stays the same all session, so once there's a last
  // game it shows as one line with Change, like Played below.
  const queueText = [QUEUES.find((q) => q.value === v.queue)?.label, formats.find((f) => f.value === v.format_id)?.label, stackName(Number(v.stack_size) || 1)].filter(Boolean).join(" · ");
  const sixOk = /6v6/i.test(ref.formats.find((f) => f.id === v.format_id)?.name ?? "") || Number(v.stack_size) === 6;
  const queueSegs = html`<div class="queue-segs">
  ${seg("queue", QUEUES, v.queue, { label: "Queue" })}
  ${seg("format_id", formats, v.format_id, { label: "Format" })}
  ${seg("stack_size", stacks(ctx.game.max_stack, sixOk), v.stack_size, { label: "Group" })}
</div>`;
  sections.push(panel("Queue", null, queueKnown && !errors.length
    ? html`<details class="q-d"><summary><span data-queue-text>${queueText}</span> <span class="btn sm">Change</span></summary>${queueSegs}</details>`
    : queueSegs));
  sections.push(panel(html`<label for="map">Map</label>`, null, html`<div class="row">
  <span class="pic-slot" data-map-thumb>${map ? mapThumb(ref, map.id, "lg") : html`<span class="mapthumb lg empty" aria-hidden="true"></span>`}</span>
  <div class="grow"><input class="field" id="map" name="map" value="${v.map}" placeholder="King's Row, or kr" autocomplete="off" data-combo="maps" required${flag(invalid, "map")}></div>
  <span class="mode-tag" data-mode-label>${v.map ? ref.findMap(v.map) ? ref.name(ref.findMap(v.map).mode_id) : "—" : "—"}</span>
</div>`));
  // Like the in-game report: map, mode, format, outcome and time come before
  // the scoreboard (heroes, lobby, check-ins).
  // The first log asks once whether to track win/loss; the answer becomes
  // the setting. Without JavaScript both seg rows show.
  if (!editing && !ctx.flags.results_asked) {
    sections.push(panel("Result", "asked once", html`<div class="ask-results">
  <p class="small muted u-m0">Track wins and losses? Some players find the score pulls focus from the goal; others want it for their own notes. It never shows in game lists either way, and Settings changes it later.</p>
  ${seg("track_results", [{ value: "1", label: "Track it" }, { value: "0", label: "Don't track" }], v.trackChoice, { label: "Track wins and losses" })}
  <div class="if-tracked">${seg("result", ["win", "loss", "draw"].map((r) => ({ value: r, label: r[0].toUpperCase() + r.slice(1), toggle: true })), v.result, { label: "Result" })}</div>
</div>`));
  } else if (ctx.settings.track_results) {
    sections.push(panel("Result", "optional, never shown in lists",
      seg("result", ["win", "loss", "draw"].map((r) => ({ value: r, label: r[0].toUpperCase() + r.slice(1), toggle: true })), v.result, { label: "Result" })));
  }

  const detail = [];
  let checkin = "";
  // Just now (saved as the moment of saving, played_at blank) or Earlier: a
  // few quick picks, or an exact time. Without JavaScript only the time field
  // shows, blank meaning now.
  const earlier = !!v.played_at;
  const ago = (m) => html`<button type="button" data-ago="${m}" aria-pressed="false" title="${m} minutes ago">${m < 60 ? `${m} min` : `${m / 60} h`}</button>`;
  detail.push(panel("Time", null, html`<div class="time-row" data-time>
  <div class="seg jsonly" role="group" aria-label="When it was played">
    <button type="button" data-when="now" aria-pressed="${earlier ? "false" : "true"}">Just now</button>
    <button type="button" data-when="earlier" aria-pressed="${earlier ? "true" : "false"}">Earlier</button>
  </div>
  <div class="time-earlier" data-earlier>
    <div class="seg jsonly seg-ago" role="group" aria-label="How long ago">${[15, 30, 60, 120].map(ago)}</div>
    <span class="small muted jsonly"><span data-time-text></span> <button type="button" class="linkish" data-time-pick>pick another time</button></span>
    <input class="field sm" type="datetime-local" name="played_at" data-tz="${tz}" value="${v.played_at}" max="${toLocalInput(nowIso(), tz)}" aria-label="When this game was played"${flag(invalid, "played_at")}>
    <span class="small faint nojs">Leave it blank for now.</span>
  </div>
</div>`));
  sections.push(panel("Played", null, html`<div class="u-col10" data-hero-rows data-parts-key="${partsKey(available, v.queue)}">
  <div data-side-slot>${sideChoice(available, v.queue, v.side)}</div>
  <div data-places-slot>${placesBlock(available, v.queue, v.places)}</div>
  ${heroes.map((h, i) => heroRow(ref, i, h, available, { first: i === 0, invalid, queue: v.queue, places: v.places }))}
  ${Array.from({ length: spares }, (_, k) => heroRow(ref, heroes.length + k, { text: "", parts: null }, available, { spare: true, invalid, queue: v.queue, places: v.places }))}
  <button type="button" class="btn dashed jsonly u-self-start" data-add-row>+ Swapped hero</button>
</div>`));
  detail.push(panel("Lobby", "optional · without it, cues about who you played with or against can't come up", html`<div class="u-grid-240">
  ${sideBlock("allies", "Played with", v.allies, "allies your cues care about; add their swaps too", invalid)}
  ${sideBlock("enemies", "Played against", v.enemies, "every enemy hero seen, swaps included", invalid)}
</div>`));
  // Cues that fit this game, graded while it's fresh. Filled in by the page
  // as the heroes, map and lobby change (POST /log/cues); empty without
  // JavaScript, where the review page grades them instead.
  if (!editing && gradesAtLog(ctx.settings)) {
    sections.push(panel("Cues", "optional · grade while it's fresh", html`<div data-log-cues data-url="/log/cues" hidden></div>
<span class="tiny faint" data-log-cues-hint hidden>Only the ones that fit this game's heroes, map and lobby. Skip any and grade them in the review.</span>`));
  }
  // Coming in and Now share one row at the end: both optional, and neither
  // is what the log is for.
  if (moods) {
    const now = v.now;
    const startShown = start && !v.startSkip;
    // One label per grid, the picked state under it. A Coming in carried
    // from the last game is outlined and says so.
    const ciBody = html`<div class="ci-grids">
  <div class="ci-col">
    <h3 class="ci-h">Coming in</h3>
    ${moodGrid({ name: "start", value: v.start, was: !v.start && carried ? { valence: carried.valence, arousal: carried.arousal } : null, label: "How you felt coming in" })}
    <span class="ci-v" data-start-text>${startShown ? moodText(start.valence, start.arousal) : "Not recorded"}</span>
    <span class="ci-note" data-carried-note${!carried || v.start || v.startSkip ? raw(" hidden") : ""}>${carriedNote(carried, carriedFor)}</span>
    <label class="check small" data-skip-wrap${carried ? "" : raw(" hidden")}><input type="checkbox" name="start_skip" value="1" data-start-skip${v.startSkip ? raw(" checked") : ""}>Leave blank for this game</label>
  </div>
  <div class="ci-col" data-now${start ? raw(` data-start="${start.valence},${start.arousal}"`) : ""}>
    <h3 class="ci-h">Now</h3>
    ${moodGrid({ name: "now", value: now, was: start, label: "How you feel now" })}
    <span class="ci-v" data-now-text>${now ? moodText(now.valence, now.arousal) : "Not recorded"}</span>
    <div class="u-col8" data-spike${isSpike(start, now) ? "" : raw(" data-spike-hidden")}>
      <span class="small" id="ctrl-l">That's a big drop from how you came in. What pushed it?</span>
      ${seg("ctrl", CONTROL.map((c) => ({ ...c, toggle: true })), v.ctrl, { label: "Was the cause in your control" })}
    </div>
  </div>
</div>
<span class="tiny faint">Tap a selected square again to clear it. <a href="/settings/log#tracking">Check-ins are off in Settings</a> if you'd rather not.</span>
<input type="hidden" name="carried" value="${carried ? `${carried.valence},${carried.arousal}` : ""}" data-carried-url="/log/carried">`;
    // Its own fold, apart from Add detail: unlike the lobby, a mood can't be
    // recalled at review time or from a VOD, so it's now or never.
    const ciOpen = v.start || v.now || v.startSkip || v.ctrl;
    checkin = html`<details class="lp-more lp-ci"${ciOpen ? raw(" open") : ""}>
  <summary><b>Check-in</b> <span class="faint">how you felt coming in and now</span><span class="faint lp-more-hint">Optional. A mood can't be recalled in the review or from a VOD, so this is the moment to log it.</span></summary>
  <div class="lp-row ci-row"><div class="lp-v">${ciBody}</div></div>
</details>`;
  }
  // Time and who you played with and against are optional, so they fold under
  // one row. It opens when there is something in it (an edit, a typed lobby,
  // a picked time) or an error to show.
  const filled = !!(v.played_at || v.allies || v.enemies);
  const more = html`<details class="lp-more"${editing || filled || errors.length ? raw(" open") : ""}>
  <summary><b>Add detail</b> <span class="faint">time and lobby</span><span class="faint lp-more-hint">Without the lobby, cues about who you played with or against can't come up.</span></summary>
  ${detail}
</details>`;
  const form = html`<form class="main" method="post" action="${action}" data-log>
${errorBox(errors)}
${saved && html`<div class="notice ok" role="status">${saved}</div>`}
<div class="lp">${sections}${more}${checkin}</div>
<div class="row u-gap14 savebar">
  <button class="btn big">${editing ? "Save changes" : "Save, review later"}</button>
  ${!editing && html`<button class="btn big ghost" name="next" value="review">Save and review now</button>`}
  ${editing && html`<a class="btn" href="${leave}">Cancel</a>`}
</div>
<p class="hint jsonly">↑ ↓ move · Enter or Tab picks · Esc closes. Shorthand, initials and loose spelling all match.</p>
<p class="hint nojs">Shorthand works: kr, gib, nqs for maps; rein, jpc, cass for heroes.</p>
</form>`;

  const hints = !editing && ctx.settings.log_hints_left > 0 && html`<div class="first-notes">
  <h2>First log</h2>
  <p><b>Only map and hero are required.</b> The rest makes reviews and cues sharper, so add what you remember.</p>
  <p><b>Shorthand works.</b> "kr" is King's Row, "rein" is Reinhardt. Enter saves from any field.</p>
  <p><b>Replay codes expire</b> on patches that wipe replays. Each game shows its deadline.</p>
  <p class="tiny faint">These notes show on your first three logs, then go.</p>
</div>`;
  const aside = queue && html`<aside>
  ${hints}
  ${reviewList(ref, queue, tz)}
</aside>`;

  const actions = !editing && html`<a class="small muted" href="/">Your goals for the next game are on Play</a>`;

  return page(ctx, {
    title: editing ? "Edit game" : "Log a match",
    heading: editing ? "Edit game" : "Log a match",
    actions,
    status: errors.length ? 400 : 200,
    body: html`${refData(ref)}<div class="cols">${form}${aside}</div>`,
  });
}

// ---------- cues at log time ----------

// Does this player grade cues in the log (setting: log or both)?
const gradesAtLog = (s) => s.cue_grading === "log" || s.cue_grading === "both";

// The game as typed so far, shaped like a saved one, so the same scope
// matching decides which cues fit.
function draftMatch(ctx, ref, v) {
  const errors = [];
  const { map, heroes, others } = resolveAll(ref, v, errors);
  const played = (v.played_at && fromLocalInput(v.played_at, ctx.user.tz)) || nowIso();
  return map && heroes.length
    ? { user_id: ctx.user.id, game_id: ctx.game.id, played_at: played, map_id: map.id, heroes: heroes.map((h) => ({ hero_id: h.id, parts: h.parts })), others, lessons: [] }
    : null;
}

// POST /log/cues: the graded-cue rows for the form's current values, as an
// HTML fragment. Nothing is saved.
export async function cueRows(ctx) {
  const ref = await ctx.ref();
  const v = readValues(await readForm(ctx.request), false);
  const m = gradesAtLog(ctx.settings) ? draftMatch(ctx, ref, v) : null;
  const cues = m ? await surfacedCues(ctx.db, ref, m) : [];
  const body = cues.map((c) => {
    const partial = partialOnly(ref, c, m);
    return html`<div class="cue-row" data-cue="${c.id}">
  <div class="cr-main"><span class="cue-text">${cueLine(ref, c)}</span>${partial.length ? html`<span class="why" title="These heroes count for the group only some of the time. If it never happened, grade Didn't come up.">only if ${partial.map((x) => partialLabel(ref, x)).join(" or ")}</span>` : ""}</div>
  <div class="seg grades-seg" role="radiogroup" aria-label="Grade this cue">${GRADES.map((g) => gradeChip(`g_${c.id}`, g, false))}</div>
</div>`;
  });
  return new Response(String(body.length ? html`<div class="rv-rows">${body}</div>` : ""), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

// POST /log/parts: the sides, sub-maps or rounds toggles for each hero row,
// as an HTML fragment, for the map and queue picked. The form swaps it in when
// the choices change. Every box starts on; rows=N is how many hero rows the
// form has. Nothing is saved.
export async function partsRows(ctx) {
  const ref = await ctx.ref();
  const f = await readForm(ctx.request);
  const map = f.get("map") ? ref.findMap(f.get("map")) : null;
  const available = map ? ref.partsFor(map.id, f.get("queue") === "stadium") : [];
  const n = Math.min(Math.max(Math.trunc(Number(f.get("rows"))) || 1, 1), 8);
  const queue = f.get("queue");
  const body = html`<div data-parts-key="${partsKey(available, queue)}"><div data-side>${sideChoice(available, queue, null)}</div><div data-places-wrap>${placesBlock(available, queue, null)}</div>${Array.from({ length: n }, (_, i) => html`<div data-row-parts="${i}">${partChips(i, available, null, { queue })}</div>`)}</div>`;
  return new Response(String(body), { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

// Grades sent with the log save, kept for the cues that fit the saved game.
async function saveLogGrades(ctx, ref, f, gameId) {
  const given = {};
  const valid = new Set(GRADES.map((g) => g.value));
  const m = await getMatch(ctx.db, ctx.user.id, gameId);
  const fit = new Set((await surfacedCues(ctx.db, ref, m)).map((c) => c.id));
  for (const id of fit) {
    const g = f.get(`g_${id}`);
    if (valid.has(g)) given[id] = g;
  }
  if (Object.keys(given).length) await saveReview(ctx.db, { m, grades: given, reviewed: false });
}

// ---------- parsing ----------

// Hero rows arrive as hero_<i> with their parts_<i>; a plain repeated
// "hero" field (no parts) is accepted too.
const ALL_PARTS = Symbol("all parts");
function readHeroes(f) {
  const all = f.get("parts_all") === "1"; // the browser couldn't refresh the toggles: every side counts
  const rows = [];
  for (const k of f.keys()) {
    const i = /^hero_(\d+)$/.exec(k)?.[1];
    const text = i == null ? "" : f.get(k);
    if (!text) continue;
    rows.push({ i: Number(i), text, parts: all ? ALL_PARTS : f.has(`pv_${i}`) || f.has(`pm_${i}`) ? f.getAll(`parts_${i}`) : null, mode: f.get(`pm_${i}`) });
  }
  rows.sort((a, b) => a.i - b.i);
  for (const text of f.getAll("hero")) if (text.trim()) rows.push({ text: text.trim(), parts: null });
  return rows.map(({ text, parts, mode }) => ({ text, parts, mode }));
}

function readValues(f, editing) {
  return {
    queue: f.get("queue"), format_id: f.get("format_id"), stack_size: f.get("stack_size"), map: f.get("map"), side: f.get("side"), places: f.getAll("place"),
    heroes: readHeroes(f), allies: f.get("allies"), enemies: f.get("enemies"),
    start: editing ? null : parseMood(f.get("start")), startSkip: f.get("start_skip") === "1",
    now: parseMood(f.get("now")), ctrl: f.get("ctrl"), result: f.get("result"), played_at: f.get("played_at"),
    trackChoice: f.get("track_results"),
  };
}

// An errors list that also remembers which fields the messages are about.
const withFields = (list) => Object.assign(list, { fields: new Set() });

// "Played with" and "Played against" text as the picks to store; unknown
// names are errors on the field they were typed in.
export function lobbyOthers(ref, allies, enemies, errors) {
  const others = [];
  for (const side of ["ally", "enemy"]) {
    const text = side === "ally" ? allies : enemies;
    for (const name of text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean)) {
      const h = ref.findHero(name);
      if (!h) { errors.push(`No hero matches "${name}".`); errors.fields?.add(side === "ally" ? "allies" : "enemies"); }
      else if (!others.some((o) => o.side === side && o.hero_id === h.id)) others.push({ side, hero_id: h.id });
    }
  }
  return others;
}

function resolveAll(ref, v, errors) {
  const map = v.map ? ref.findMap(v.map) : null;
  if (!map) { errors.push(v.map ? `No map matches "${v.map}".` : "Add a map."); errors.fields?.add("map"); }
  const available = map ? ref.partsFor(map.id, v.queue === "stadium") : [];
  const heroes = [];
  // On a map with sides a hero is on for the full game (no parts saved) unless
  // "Some of game" was picked, and Quick Play's one side goes on every hero.
  const sided = isSided(available);
  const shown = shownParts(available, v.queue);
  const side = sided && v.queue === "quickplay" ? available.find((p) => isSide(p) && p.slug === v.side) : null;
  if (sided && v.queue === "quickplay" && !side) { errors.push("Pick your side: Quick Play is one side all game."); errors.fields?.add("side"); }
  // The places the match visited; a hero's chips only offer those.
  const places = hasPlaces(available, v.queue) ? stagesOf(available).filter((p) => (v.places ?? []).includes(p.slug)) : [];
  const visited = new Set(places.map((p) => p.slug));
  for (const [idx, row] of v.heroes.entries()) {
    const h = ref.findHero(row.text);
    if (!h) { errors.push(`No hero matches "${row.text}".`); errors.fields?.add(`hero_${idx}`); continue; }
    const picked = toggled(v.queue)
      ? (row.mode === "some" && row.parts !== ALL_PARTS ? shown.filter((p) => (row.parts ?? []).includes(p.slug) && (p.situation || !visited.size || visited.has(p.slug))) : [])
      : available.filter((p) => row.parts === ALL_PARTS || (row.parts ?? []).includes(p.slug));
    heroes.push({ ...h, parts: [...picked, ...(side ? [side] : [])].map((p) => p.id) });
  }
  if (!v.heroes.length) errors.push("Add at least one hero.");
  const others = lobbyOthers(ref, v.allies, v.enemies, errors);
  return { map, heroes, others, places: places.map((p) => p.id) };
}

function matchFields(ctx, ref, v, map, errors) {
  let played = nowIso();
  if (v.played_at) {
    played = fromLocalInput(v.played_at, ctx.user.tz);
    if (!played || played > nowIso(Date.now() + 5 * 60000)) errors.fields?.add("played_at");
    if (!played) errors.push("Played needs a date and time.");
    else if (played > nowIso(Date.now() + 5 * 60000)) errors.push("Played can't be in the future.");
  }
  if (!QUEUES.some((q) => q.value === v.queue)) errors.push("Pick a queue.");
  if (v.format_id && !ref.formats.some((f) => f.id === v.format_id)) errors.push("Unknown format.");
  const stadium = ref.modes.find((m) => m.slug === "stadium");
  return {
    played_at: played,
    map_id: map?.id,
    mode_id: v.queue === "stadium" && stadium ? stadium.id : map?.mode_id,
    format_id: v.format_id || null,
    competitive: v.queue === "competitive" ? 1 : v.queue === "quickplay" ? 0 : null,
    stack_size: Number.isInteger(Number(v.stack_size)) && v.stack_size >= 1 && v.stack_size <= (ctx.game.max_stack) ? Number(v.stack_size) : null,
    replay_code: null,
    result: ctx.settings.track_results && ["win", "loss", "draw"].includes(v.result) ? v.result : null,
  };
}

// ---------- handlers ----------

export async function show(ctx) {
  const ref = await ctx.ref();
  const last = await lastLogged(ctx.db, ctx.user.id, ctx.game.id);
  const stadium = ref.modes.find((m) => m.slug === "stadium");
  const v = {
    queue: last ? (stadium && last.mode_id === stadium.id ? "stadium" : last.competitive === 0 ? "quickplay" : "competitive") : "competitive",
    format_id: last?.format_id ?? ref.formats[0]?.id ?? "",
    // Groups tend to last a session, so the last game's size carries over.
    stack_size: last?.stack_size ?? 1,
    map: "", heroes: [], allies: "", enemies: "", start: null, now: null, ctrl: "", result: "", played_at: "",
  };
  const carried = await carriedAt(ctx, Date.now());
  const savedId = ctx.url.searchParams.get("saved") ?? ctx.url.searchParams.get("reviewed");
  let saved = null;
  if (savedId) {
    const m = await ctx.db.prepare(`SELECT ${MAP_ID} AS map_id FROM matches m WHERE m.id = ? AND m.user_id = ?`).bind(savedId, ctx.user.id).first();
    if (m) saved = ctx.url.searchParams.has("reviewed") ? `Review saved for ${ref.name(m.map_id)}.` : `Saved ${ref.name(m.map_id)}. Queue and format kept for the next game.`;
  }
  return logForm(ctx, { ref, v, carried, queue: await queueFor(ctx, ref), saved, queueKnown: !!last });
}

// GET /log/carried?at=<datetime-local>: the Coming in a game played then
// would carry over, for the log to update when Played changes.
export async function carriedFor(ctx) {
  const at = ctx.url.searchParams.get("at");
  const iso = at ? fromLocalInput(at, ctx.user.tz) : nowIso();
  const ms = iso ? Math.min(Date.parse(iso), Date.now()) : Date.now();
  const c = await carriedAt(ctx, ms);
  const body = c ? { mood: `${c.valence},${c.arousal}`, text: moodText(c.valence, c.arousal), note: carriedNote(c, ms) } : { mood: null };
  return new Response(JSON.stringify(body), { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

export async function save(ctx) {
  const ref = await ctx.ref();
  const f = await readForm(ctx.request);
  const v = readValues(f, false);
  const errors = withFields([]);
  const { map, heroes, others, places } = resolveAll(ref, v, errors);
  // First log: the win/loss answer applies to this game too.
  const answered = !ctx.flags.results_asked && (v.trackChoice === "1" || v.trackChoice === "0");
  if (answered) ctx.settings.track_results = Number(v.trackChoice);
  const match = matchFields(ctx, ref, v, map, errors);
  if (errors.length) {
    const at = match.played_at ? Date.parse(match.played_at) : Date.now();
    const carried = await carriedAt(ctx, at);
    return logForm(ctx, { ref, v, errors: [...new Set(errors)], invalid: errors.fields, carried, carriedFor: at, queue: await queueFor(ctx, ref) });
  }
  const goals = await goalsForPicking(ctx.db, ctx.user.id, ctx.game.id);
  const rows = heroes.map((h) => ({ hero_id: h.id, parts: h.parts, goal_id: pickGoal(goals, ref, h.id, match.played_at)?.id ?? null, correct: null, total: null, note: null }));
  // A grid tap wins over "leave blank"; nothing is saved with check-ins off.
  // The carry-over is worked out again for the time the game was played,
  // so changing Played picks up the check-in from around then.
  let carried = null;
  if (ctx.settings.track_checkins && !v.start && !v.startSkip) {
    const c = await carriedAt(ctx, Date.parse(match.played_at));
    carried = c && { valence: c.valence, arousal: c.arousal };
  }
  const start = ctx.settings.track_checkins ? (v.start ?? carried) : null;
  if (!ctx.settings.track_checkins) v.now = null;
  const checkins = [];
  if (start) checkins.push({ phase: "coming_in", ...start, created_at: match.played_at });
  // Kept so an edited Played time never fills a Coming in left blank on purpose.
  match.coming_in_skipped = ctx.settings.track_checkins && !v.start && v.startSkip;
  if (v.now) {
    const tilt = isSpike(start, v.now);
    checkins.push({ phase: "now", ...v.now, in_control: CONTROL.some((c) => c.value === v.ctrl) ? v.ctrl : null, tilt_flag: tilt, created_at: match.played_at });
  }
  const id = await saveMatch(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, match, heroes: rows, others, places, checkins });
  if (answered || ctx.settings.log_hints_left > 0) {
    await ctx.db.batch([
      ctx.db.prepare("UPDATE user_settings SET track_results = ?, log_hints_left = MAX(0, log_hints_left - 1) WHERE user_id = ?").bind(ctx.settings.track_results, ctx.user.id),
      ...(answered ? [setFlag(ctx.db, ctx.user.id, "results_asked")] : []),
    ]);
  }
  if (gradesAtLog(ctx.settings)) await saveLogGrades(ctx, ref, f, id);
  // Reviewing right away (replay open, game fresh) skips the log's landing.
  if (f.get("next") === "review") return redirect(`/games/${id}/review`);
  return redirect(`/log?saved=${id}`);
}

// Edit an existing game in the same form. Goal counts and notes stay with
// their hero; heroes that are new get their current goal.
export async function editForm(ctx) {
  const ref = await ctx.ref();
  const m = await getMatch(ctx.db, ctx.user.id, ctx.params.id);
  if (!m || m.game_id !== ctx.game.id) throw new HttpError(404, "No such game.");
  const stadium = ref.modes.find((x) => x.slug === "stadium");
  const names = (side) => m.others.filter((o) => o.side === side).map((o) => ref.name(o.hero_id)).join(", ");
  const v = {
    queue: stadium && m.mode_id === stadium.id ? "stadium" : m.competitive === 0 ? "quickplay" : "competitive",
    format_id: m.format_id ?? "", stack_size: m.stack_size ?? "", map: ref.name(m.map_id), ...editParts(ref, m),
    allies: names("ally"), enemies: names("enemy"), result: m.result ?? "", played_at: toLocalInput(m.played_at, ctx.user.tz),
  };
  return logForm(ctx, { ref, v, editing: m, back: ctx.url.searchParams.get("back") });
}

// The saved parts as the form shows them. On a map with sides, a Quick Play
// game's one side is the match's "Your side", not a chip, and a hero with no
// other parts was on for the full game.
function editParts(ref, m) {
  const heroes = m.heroes.map((h) => ({ text: h.hero_name, parts: h.parts.map((id) => ref.byId.get(id)).filter(Boolean) }));
  const sided = heroes.some((h) => h.parts.some((p) => p.situation));
  const qp = m.competitive === 0 && !ref.modes.some((x) => x.slug === "stadium" && x.id === m.mode_id);
  let side = null;
  if (sided && qp) {
    side = heroes.flatMap((h) => h.parts).find((p) => isSide(p))?.slug ?? null;
  }
  return {
    side,
    places: (m.places ?? []).map((id) => ref.byId.get(id)?.slug).filter(Boolean),
    heroes: heroes.map((h) => {
      const parts = h.parts.filter((p) => !(sided && qp && isSide(p))).map((p) => p.slug);
      return { text: h.text, parts, mode: parts.length ? "some" : "full" };
    }),
  };
}

export async function editSave(ctx) {
  const ref = await ctx.ref();
  const m = await getMatch(ctx.db, ctx.user.id, ctx.params.id);
  if (!m || m.game_id !== ctx.game.id) throw new HttpError(404, "No such game.");
  const f = await readForm(ctx.request);
  const v = readValues(f, true);
  const errors = withFields([]);
  const { map, heroes, others, places } = resolveAll(ref, v, errors);
  const match = matchFields(ctx, ref, v, map, errors);
  if (!v.played_at) match.played_at = m.played_at;
  match.replay_code = m.replay_code;
  if (!ctx.settings.track_results) match.result = m.result;
  const back = ctx.url.searchParams.get("back");
  if (errors.length) return logForm(ctx, { ref, v, errors: [...new Set(errors)], invalid: errors.fields, editing: m, back });
  const goals = await goalsForPicking(ctx.db, ctx.user.id, ctx.game.id);
  const pool = [...m.heroes];
  const rows = heroes.map((h) => {
    const i = pool.findIndex((x) => x.hero_id === h.id);
    const old = i >= 0 ? pool.splice(i, 1)[0] : null;
    if (old) return { hero_id: h.id, parts: h.parts, goal_id: old.goal_id, correct: old.correct, total: old.total, note: old.note };
    return { hero_id: h.id, parts: h.parts, goal_id: pickGoal(goals, ref, h.id, match.played_at)?.id ?? null, correct: null, total: null, note: null };
  });
  await saveMatch(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, id: m.id, match, heroes: rows, others, places });
  // An empty Coming in (not left blank) takes the carry-over at the new time.
  await fillComingIn(ctx.db, ctx.user.id, ctx.game.id, m.id);
  return redirect(back === "review" ? `/games/${m.id}/review?edited=1` : `/games/${m.id}`);
}
