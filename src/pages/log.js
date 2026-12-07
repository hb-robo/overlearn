// The quick log as one panel (mockup A): a row per field, label on the
// left, the review queue on the right as one line per game. Works
// without JavaScript; /app.js adds shorthand suggestions, hero chips, the
// swapped-hero rows and the tilt prompt.
import { html, raw } from "../lib/html.js";
import { HttpError, readForm, redirect } from "../lib/http.js";
import { fmtDateTime, fromLocalInput, nowIso, toLocalInput } from "../lib/time.js";
import { goalsForPicking, preQueue } from "../data/goals.js";
import { carriedCheckin, FILTERS, getMatch, lastLogged, pickGoal, reviewQueue, saveMatch } from "../data/matches.js";
import { listPatches, liveToReviewCount, nextWipe, replayState } from "../data/patches.js";
import { replayTag, wipeNotice } from "./patches.js";
import { errorBox, heroName, mapThumb, page, partTag, partTags, portrait } from "./layout.js";
import { CONTROL, isSpike, moodGrid, moodText, parseMood } from "./mood.js";
import { goalPanel } from "./goal-bits.js";

const QUEUES = [
  { value: "competitive", label: "Competitive" },
  { value: "quickplay", label: "Quick Play" },
  { value: "stadium", label: "Stadium" },
];
// Group size: who you queued with, by party size. Max from the game module.
export const STACK_NAMES = { 1: "Solo", 2: "Duo", 3: "Trio" };
export const stackName = (n) => STACK_NAMES[n] ?? `${n}-stack`;
const stacks = (max) => Array.from({ length: max }, (_, i) => ({ value: i + 1, label: stackName(i + 1) }));
const shortFormat = (name) => name.replace(/ role queue$/i, " RQ").replace(/ open queue$/i, " OQ");
const ago = (iso) => {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return mins < 1 ? "just now" : `${mins} min ago`;
};

const panel = (title, aside, body) => html`<section class="lp-row">
  <div class="lp-k"><h2>${title}</h2>${aside ? html`<span class="aside">${aside}</span>` : ""}</div>
  <div class="lp-v">${body}</div>
</section>`;

function seg(name, items, value, { sub = false, label } = {}) {
  return html`<div class="seg${sub ? " sub-seg" : ""}" role="radiogroup" aria-label="${label ?? name}">${items.map(
    (o) => html`<label><input type="radio" name="${name}" value="${o.value}"${String(o.value) === String(value ?? "") ? raw(" checked") : ""}${o.disabled ? raw(" disabled") : ""}${o.toggle ? raw(" data-toggleable") : ""}>${o.label}</label>`,
  )}</div>`;
}

// Hero and map lists for the browser's suggestions, in the page as JSON.
export function refData(ref) {
  const json = JSON.stringify({
    heroes: ref.heroEntries.map(({ id, name, tag, aliases }) => ({ name, tag, aliases, pic: "heroes", slug: ref.byId.get(id)?.slug })),
    maps: ref.mapEntries.map(({ id, name, tag, aliases }) => ({ name, tag, aliases, pic: "maps", slug: ref.byId.get(id)?.slug, parts: ref.partsFor(id, false).map(chipPart) })),
    rounds: roundsOf(ref).map(chipPart),
  }).replace(/</g, "\\u003c");
  return html`<script type="application/json" id="ref-data">${raw(json)}</script>`;
}

const chipPart = (p) => ({ slug: p.slug, label: partTag(p.label) });
// Stadium rounds are the same on every map; take them from the first map.
const roundsOf = (ref) => (ref.maps.length ? ref.partsFor(ref.maps[0].id, true) : []);

// Sides, sub-maps or rounds a hero was played on, as toggles. All start on;
// pv_<i> marks that the toggles were shown, so none ticked means none.
function partChips(i, available, picked) {
  if (!available.length) return "";
  const on = (p) => (picked == null ? true : picked.includes(p.slug));
  return html`<div class="seg sub-seg" role="group" aria-label="Sides or rounds played on this hero" data-parts><input type="hidden" name="pv_${i}" value="1">${available.map(
    (p) => html`<label><input type="checkbox" name="parts_${i}" value="${p.slug}"${on(p) ? raw(" checked") : ""}>${partTag(p.label)}</label>`,
  )}</div>`;
}

// The portrait of the hero a row's text resolves to, or an empty square.
const rowFace = (ref, text) => {
  const h = text ? ref.findHero(text) : null;
  return html`<span class="pic-slot" data-face>${h ? portrait(ref, h.id) : html`<span class="portrait empty" aria-hidden="true"></span>`}</span>`;
};

function heroRow(ref, i, row, available, { spare = false, first = false } = {}) {
  return html`<div class="row${spare ? " spare" : ""}" data-hero-row>
  ${rowFace(ref, row.text)}
  <div class="grow" style="flex-basis:220px"><input class="field" name="hero_${i}" value="${row.text}" placeholder="${first ? "rein, jpc, cass…" : "swapped to…"}" aria-label="Hero played" autocomplete="off" data-combo="heroes"></div>
  <div data-parts-slot>${partChips(i, available, row.parts)}</div>
  <button type="button" class="icon-btn jsonly" aria-label="Remove hero" data-remove-row>×</button>
</div>`;
}

function sideBlock(id, title, value, hint) {
  return html`<div class="side" data-chips>
  <label class="lbl" for="${id}">${title}</label>
  <div class="grow"><input class="field" id="${id}" name="${id}" value="${value}" placeholder="hero, Enter to add" autocomplete="off" data-combo="heroes"></div>
  <div class="chips jsonly"></div>
  <span class="hint">${hint}<span class="nojs"> Separate heroes with commas.</span></span>
</div>`;
}

// One form for logging a new game and editing an existing one. Editing
// leaves out the check-in panels: check-ins are edited on their own page.
export function logForm(ctx, { ref, v, errors = [], editing = null, back = null, carried = null, queue = null, saved = null, prequeue = null }) {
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
  const moods = !editing && !!ctx.user.track_checkins;
  if (moods) {
    sections.push(panel("Coming in", null, html`<div class="row" style="align-items:flex-start;gap:24px">
  <div style="flex:1 1 300px;display:flex;flex-direction:column;gap:4px">
    <span style="font-weight:600" data-start-text>${start && !v.startSkip ? moodText(start.valence, start.arousal) : "Not recorded"}</span>
    <span class="small muted">${v.start ? "Set by you for this game." : carried ? `Carried over from your last ${carried.phase === "now" ? "game" : "check-in"} (${ago(carried.created_at)}), within the 30-minute window.` : "First game of the session. Optional: pick how you felt going in."}</span>
    ${carried && html`<label class="check small"><input type="checkbox" name="start_skip" value="1" data-start-skip${v.startSkip ? raw(" checked") : ""}>Leave blank for this game</label>`}
  </div>
  <details${!carried || v.start ? raw(" open") : ""}>
    ${carried ? html`<summary class="btn sm">Not right? Adjust</summary>` : html`<summary hidden></summary>`}
    <div style="margin-top:10px">${moodGrid({ name: "start", value: v.start, label: "How you felt coming in" })}</div>
  </details>
</div>
${start && html`<input type="hidden" name="carried" value="${start.valence},${start.arousal}">`}`));
  }
  sections.push(panel("Queue", null, html`<div class="row">
  ${seg("queue", QUEUES, v.queue, { label: "Queue" })}
  ${seg("format_id", formats, v.format_id, { label: "Format" })}
  ${seg("stack_size", stacks(ctx.gameModule?.maxStack ?? 6), v.stack_size, { label: "Group" })}
</div>`));
  sections.push(panel(html`<label for="map">Map</label>`, null, html`<div class="row">
  <span class="pic-slot" data-map-thumb>${map ? mapThumb(ref, map.id, "lg") : html`<span class="mapthumb lg empty" aria-hidden="true"></span>`}</span>
  <div class="grow"><input class="field" id="map" name="map" value="${v.map}" placeholder="kr, gib, nqs, lij…" autocomplete="off" data-combo="maps" required></div>
  <span class="mode-tag" data-mode-label>${v.map ? ref.findMap(v.map) ? ref.name(ref.findMap(v.map).mode_id) : "—" : "—"}</span>
</div>`));
  sections.push(panel("Played", null, html`<div style="display:flex;flex-direction:column;gap:10px" data-hero-rows>
  ${heroes.map((h, i) => heroRow(ref, i, h, available, { first: i === 0 }))}
  ${Array.from({ length: spares }, (_, k) => heroRow(ref, heroes.length + k, { text: "", parts: null }, available, { spare: true }))}
  <button type="button" class="btn dashed jsonly" style="align-self:flex-start" data-add-row>+ Swapped hero</button>
</div>`));
  sections.push(panel("Lobby", null, html`<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:20px">
  ${sideBlock("allies", "Played with", v.allies, "allies your cues care about; add their swaps too")}
  ${sideBlock("enemies", "Played against", v.enemies, "every enemy hero seen, swaps included")}
</div>`));
  if (moods) {
    const now = v.now;
    sections.push(panel("Now", "optional", html`<details class="now-d"${now ? raw(" open") : ""}><summary class="linkish">How do you feel after this game?</summary><div class="row" style="align-items:flex-start;gap:24px;margin-top:10px" data-now${start ? raw(` data-start="${start.valence},${start.arousal}"`) : ""}>
  ${moodGrid({ name: "now", value: now, was: start, label: "How you feel now" })}
  <div style="flex:1 1 220px;min-width:0;display:flex;flex-direction:column;gap:14px">
    <div style="display:flex;flex-direction:column;gap:2px"><span class="tiny muted">After this game</span><span style="font-size:16px;font-weight:600" data-now-text>${now ? moodText(now.valence, now.arousal) : "Not recorded"}</span></div>
    ${start && html`<div class="row tiny muted" style="gap:8px"><span style="width:14px;height:14px;border:2px solid var(--accent);border-radius:3px"></span>your state coming in</div>`}
    <div style="display:flex;flex-direction:column;gap:8px" data-spike${isSpike(start, now) ? "" : raw(" data-spike-hidden")}>
      <span class="small" id="ctrl-l">That's a big drop from how you came in. What pushed it?</span>
      ${seg("ctrl", CONTROL.map((c) => ({ ...c, toggle: true })), v.ctrl, { label: "Was the cause in your control" })}
    </div>
    <span class="tiny faint">Tap a selected square again to clear it.</span>
  </div>
</div></details>`));
  }
  // The first log asks once whether to track win/loss; the answer becomes
  // the setting. Without JavaScript both seg rows show.
  if (!editing && !ctx.user.results_asked_at) {
    sections.push(panel("Result", "asked once", html`<div class="ask-results">
  <p class="small muted" style="margin:0">Track wins and losses? Some players find the score pulls focus from the goal; others want it for their own notes. It never shows in game lists either way, and Settings changes it later.</p>
  ${seg("track_results", [{ value: "1", label: "Track it" }, { value: "0", label: "Don't track" }], v.trackChoice, { label: "Track wins and losses" })}
  <div class="if-tracked">${seg("result", ["win", "loss", "draw"].map((r) => ({ value: r, label: r[0].toUpperCase() + r.slice(1), toggle: true })), v.result, { label: "Result" })}</div>
</div>`));
  } else if (ctx.user.track_results) {
    sections.push(panel("Result", "optional, never shown in lists",
      seg("result", ["win", "loss", "draw"].map((r) => ({ value: r, label: r[0].toUpperCase() + r.slice(1), toggle: true })), v.result, { label: "Result" })));
  }

  const form = html`<form class="main" method="post" action="${action}" data-log>
${errorBox(errors)}
${saved && html`<div class="notice ok" role="status">${saved}</div>`}
<div class="lp">${sections}</div>
<div class="row small" style="gap:10px;padding-top:6px">
  <span class="muted">Played</span>
  <details${v.played_at ? raw(" open") : ""} class="row" style="gap:10px">
    <summary class="row" style="gap:10px"><span class="mono">${v.played_at ? "" : "now, when you save"}</span><span class="btn sm">Change</span></summary>
    <input class="field sm" type="datetime-local" name="played_at" value="${v.played_at}" max="${toLocalInput(nowIso(), tz)}" aria-label="When this game was played">
  </details>
</div>
<div class="row" style="gap:14px">
  <button class="btn big">${editing ? "Save changes" : "Save, review later"}</button>
  ${editing && html`<a class="btn" href="${leave}">Cancel</a>`}
</div>
<p class="hint jsonly">↑ ↓ move · Enter or Tab picks · Esc closes. Shorthand, initials and loose spelling all match.</p>
<p class="hint nojs">Shorthand works: kr, gib, nqs for maps; rein, jpc, cass for heroes.</p>
</form>`;

  const hints = !editing && ctx.user.log_hints_left > 0 && html`<div class="first-notes">
  <h2>First log</h2>
  <p><b>Only map and hero are required.</b> The rest makes reviews and cues sharper, so add what you remember.</p>
  <p><b>Shorthand works.</b> "kr" is King's Row, "rein" is Reinhardt. Enter saves from any field.</p>
  <p><b>Replay codes expire</b> on patches that wipe replays. Each game shows its deadline.</p>
  <p class="tiny faint">These notes show on your first three logs, then go.</p>
</div>`;
  const aside = queue && html`<aside>
  ${hints}
  <div class="card-h"><h2>To review</h2><span class="small muted">${queue.total} match${queue.total === 1 ? "" : "es"}</span></div>
  ${wipeNotice(queue.next, queue.live, tz)}
  ${queue.items.length ? html`<div class="q-list">${queue.items.map(({ m, goalsDone, cuesDone, lessonDone, replay }) => html`<a class="q-row" href="/games/${m.id}/review">
    <span class="q-top"><span><b>${ref.name(m.map_id)}</b>${replay?.state === "wiped" ? html` ${replayTag(replay, tz)}` : ""}</span><span class="num faint tiny">${fmtDateTime(m.played_at, tz)}</span></span>
    <span class="q-sub"><span class="muted">${m.heroes.map((h, i) => `${i ? " → " : ""}${ref.name(h.hero_id)}`).join("")}${m.source === "owdb" ? " · imported" : ""}</span><span class="todo"><span class="box${goalsDone ? " done" : ""}">counts</span><span class="box${cuesDone ? " done" : ""}">cues</span><span class="box${lessonDone ? " done" : ""}">lesson</span></span></span>
    <span class="q-go">Review →</span>
  </a>`)}</div>` : html`<div class="empty">Nothing waiting. Log a game and it shows up here.</div>`}
  ${queue.total > queue.items.length && html`<a class="small" href="/profile?f=to_review">All ${queue.total} →</a>`}
</aside>`;

  const actions = !editing && html`<a class="small muted" href="/settings#tracking">Check-ins and win/loss are in settings</a>`;

  return page(ctx, {
    title: editing ? "Edit game" : "Log a match",
    heading: editing ? "Edit game" : "Log a match",
    actions,
    status: errors.length ? 400 : 200,
    body: html`${prequeue && goalPanel(ref, prequeue)}${refData(ref)}<div class="cols">${form}${aside}</div>`,
  });
}

// ---------- parsing ----------

// Hero rows arrive as hero_<i> with their parts_<i>; a plain repeated
// "hero" field (no parts) is accepted too.
function readHeroes(f) {
  const rows = [];
  for (const k of f.keys()) {
    const i = /^hero_(\d+)$/.exec(k)?.[1];
    const text = i == null ? "" : f.get(k);
    if (!text) continue;
    rows.push({ i: Number(i), text, parts: f.has(`pv_${i}`) ? f.getAll(`parts_${i}`) : null });
  }
  rows.sort((a, b) => a.i - b.i);
  for (const text of f.getAll("hero")) if (text.trim()) rows.push({ text: text.trim(), parts: null });
  return rows.map(({ text, parts }) => ({ text, parts }));
}

function readValues(f, editing) {
  return {
    queue: f.get("queue"), format_id: f.get("format_id"), stack_size: f.get("stack_size"), map: f.get("map"),
    heroes: readHeroes(f), allies: f.get("allies"), enemies: f.get("enemies"),
    start: editing ? null : parseMood(f.get("start")), carried: parseMood(f.get("carried")), startSkip: f.get("start_skip") === "1",
    now: parseMood(f.get("now")), ctrl: f.get("ctrl"), result: f.get("result"), played_at: f.get("played_at"),
    trackChoice: f.get("track_results"),
  };
}

function resolveAll(ref, v, errors) {
  const map = v.map ? ref.findMap(v.map) : null;
  if (!map) errors.push(v.map ? `No map matches "${v.map}".` : "Add a map.");
  const available = map ? ref.partsFor(map.id, v.queue === "stadium") : [];
  const heroes = [];
  for (const row of v.heroes) {
    const h = ref.findHero(row.text);
    if (!h) errors.push(`No hero matches "${row.text}".`);
    else heroes.push({ ...h, parts: available.filter((p) => (row.parts ?? []).includes(p.slug)).map((p) => p.id) });
  }
  if (!v.heroes.length) errors.push("Add at least one hero.");
  const others = [];
  for (const side of ["ally", "enemy"]) {
    const text = side === "ally" ? v.allies : v.enemies;
    for (const name of text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean)) {
      const h = ref.findHero(name);
      if (!h) errors.push(`No hero matches "${name}".`);
      else if (!others.some((o) => o.side === side && o.hero_id === h.id)) others.push({ side, hero_id: h.id });
    }
  }
  return { map, heroes, others };
}

function matchFields(ctx, ref, v, map, errors) {
  let played = nowIso();
  if (v.played_at) {
    played = fromLocalInput(v.played_at, ctx.user.tz);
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
    stack_size: Number.isInteger(Number(v.stack_size)) && v.stack_size >= 1 && v.stack_size <= (ctx.gameModule?.maxStack ?? 6) ? Number(v.stack_size) : null,
    replay_code: null,
    result: ctx.user.track_results && ["win", "loss", "draw"].includes(v.result) ? v.result : null,
  };
}

// ---------- handlers ----------

// The review queue plus each game's replay state and, when a wipe is
// coming, how many games to review can still be watched before it. Rows
// only tag a wiped replay: the coming wipe is one date for every live game,
// so the notice says it once.
async function queueFor(ctx, ref) {
  const [queue, patches] = await Promise.all([reviewQueue(ctx.db, ref, ctx.user.id, ctx.game.id), listPatches(ctx.db, ctx.game.id)]);
  for (const it of queue.items) it.replay = replayState(ctx.game, patches, it.m);
  queue.next = nextWipe(patches);
  queue.live = queue.next ? await liveToReviewCount(ctx.db, ctx.game, ctx.user.id, patches, FILTERS.to_review) : 0;
  return queue;
}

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
  const carried = await carriedCheckin(ctx.db, ctx.user.id, ctx.game.id);
  const savedId = ctx.url.searchParams.get("saved") ?? ctx.url.searchParams.get("reviewed");
  let saved = null;
  if (savedId) {
    const m = await ctx.db.prepare("SELECT map_id FROM matches WHERE id = ? AND user_id = ?").bind(savedId, ctx.user.id).first();
    if (m) saved = ctx.url.searchParams.has("reviewed") ? `Review saved for ${ref.name(m.map_id)}.` : `Saved ${ref.name(m.map_id)}. Queue and format kept for the next game.`;
  }
  return logForm(ctx, { ref, v, carried, queue: await queueFor(ctx, ref), saved, prequeue: await preQueue(ctx.db, ctx.user.id, ctx.game.id) });
}

export async function save(ctx) {
  const ref = await ctx.ref();
  const f = await readForm(ctx.request);
  const v = readValues(f, false);
  const errors = [];
  const { map, heroes, others } = resolveAll(ref, v, errors);
  // First log: the win/loss answer applies to this game too.
  const answered = !ctx.user.results_asked_at && (v.trackChoice === "1" || v.trackChoice === "0");
  if (answered) ctx.user.track_results = Number(v.trackChoice);
  const match = matchFields(ctx, ref, v, map, errors);
  if (errors.length) {
    const carried = await carriedCheckin(ctx.db, ctx.user.id, ctx.game.id);
    return logForm(ctx, { ref, v, errors: [...new Set(errors)], carried, queue: await queueFor(ctx, ref), prequeue: await preQueue(ctx.db, ctx.user.id, ctx.game.id) });
  }
  const goals = await goalsForPicking(ctx.db, ctx.user.id, ctx.game.id);
  const rows = heroes.map((h) => ({ hero_id: h.id, parts: h.parts, goal_id: pickGoal(goals, ref, h.id, match.played_at)?.id ?? null, correct: null, total: null, note: null }));
  // A grid tap wins over "leave blank"; nothing is saved with check-ins off.
  const start = ctx.user.track_checkins ? (v.start ?? (v.startSkip ? null : v.carried)) : null;
  if (!ctx.user.track_checkins) v.now = null;
  const checkins = [];
  if (start) checkins.push({ phase: "coming_in", ...start, created_at: match.played_at });
  if (v.now) {
    const tilt = isSpike(start, v.now);
    checkins.push({ phase: "now", ...v.now, in_control: CONTROL.some((c) => c.value === v.ctrl) ? v.ctrl : null, tilt_flag: tilt, created_at: nowIso() });
  }
  const id = await saveMatch(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, match, heroes: rows, others, checkins });
  if (answered || ctx.user.log_hints_left > 0) {
    await ctx.db
      .prepare("UPDATE users SET track_results = ?, results_asked_at = COALESCE(results_asked_at, ?), log_hints_left = MAX(0, log_hints_left - 1) WHERE id = ?")
      .bind(ctx.user.track_results, answered ? nowIso() : null, ctx.user.id)
      .run();
  }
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
    format_id: m.format_id ?? "", stack_size: m.stack_size ?? "", map: ref.name(m.map_id), heroes: m.heroes.map((h) => ({ text: h.hero_name, parts: h.parts.map((id) => ref.byId.get(id)?.slug).filter(Boolean) })),
    allies: names("ally"), enemies: names("enemy"), result: m.result ?? "", played_at: toLocalInput(m.played_at, ctx.user.tz),
  };
  return logForm(ctx, { ref, v, editing: m, back: ctx.url.searchParams.get("back") });
}

export async function editSave(ctx) {
  const ref = await ctx.ref();
  const m = await getMatch(ctx.db, ctx.user.id, ctx.params.id);
  if (!m || m.game_id !== ctx.game.id) throw new HttpError(404, "No such game.");
  const f = await readForm(ctx.request);
  const v = readValues(f, true);
  const errors = [];
  const { map, heroes, others } = resolveAll(ref, v, errors);
  const match = matchFields(ctx, ref, v, map, errors);
  if (!v.played_at) match.played_at = m.played_at;
  match.replay_code = m.replay_code;
  match.stack_size = m.stack_size;
  if (!ctx.user.track_results) match.result = m.result;
  const back = ctx.url.searchParams.get("back");
  if (errors.length) return logForm(ctx, { ref, v, errors: [...new Set(errors)], editing: m, back });
  const goals = await goalsForPicking(ctx.db, ctx.user.id, ctx.game.id);
  const pool = [...m.heroes];
  const rows = heroes.map((h) => {
    const i = pool.findIndex((x) => x.hero_id === h.id);
    const old = i >= 0 ? pool.splice(i, 1)[0] : null;
    if (old) return { hero_id: h.id, parts: h.parts, goal_id: old.goal_id, correct: old.correct, total: old.total, note: old.note };
    return { hero_id: h.id, parts: h.parts, goal_id: pickGoal(goals, ref, h.id, match.played_at)?.id ?? null, correct: null, total: null, note: null };
  });
  await saveMatch(ctx.db, { userId: ctx.user.id, gameId: ctx.game.id, id: m.id, match, heroes: rows, others });
  return redirect(back === "review" ? `/games/${m.id}/review?edited=1` : `/games/${m.id}`);
}
