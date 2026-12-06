// Served at /app.css. Ported from the game log sketch
// (docs/design/game-log-sketch): dark slate, one amber accent, condensed
// uppercase headings, mono labels, numbered panels, segmented toggles.
// Tokens are CSS variables so custom themes can swap them later.
export const CSS = `
:root {
  --bg: #12161C; --panel: #1A2029; --raise: #232B36; --hover: #2E3847; --mid: #1F2732;
  --line: #252E3A; --line-2: #334052; --text: #E8E6E1; --muted: #9AA3AF; --faint: #6B7685; --off: #4A5361;
  --accent: #F2A541; --accent-2: #7FB8E6; --accent-2-soft: rgba(127,184,230,.12); --accent-2-line: #3E5A75; --good: #7CC4A0; --bad: #E58A7B; --err: #F08A7A; --tank: #7FA7D9;
  --sans: "Barlow", system-ui, sans-serif;
  --cond: "Barlow Semi Condensed", "Barlow", sans-serif;
  --display: "Fraunces", Georgia, serif;
  --mono: "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace;
}
* { box-sizing: border-box; }
html { background: var(--bg); color: var(--text); font: 15px/1.5 var(--sans); }
body { margin: 0; }
a { color: var(--accent); } a:hover { color: var(--text); }
input, select, button, textarea { font: inherit; color: inherit; }
::placeholder { color: var(--faint); }
input:focus, select:focus, textarea:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px rgba(242,165,65,.25); }
button:focus-visible, .seg label:has(input:focus-visible), .chipsel label:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
[hidden] { display: none !important; }

/* shell */
.wrap { max-width: 1160px; margin: 0 auto; padding: 20px 16px 72px; display: flex; flex-direction: column; gap: 24px; }
.topbar { display: flex; flex-wrap: wrap; gap: 8px 20px; align-items: center; justify-content: space-between; padding-bottom: 12px; border-bottom: 1px solid var(--line); }
.brand { font: 600 15px var(--cond); letter-spacing: .12em; text-transform: uppercase; color: var(--text); text-decoration: none; }
.brand b { color: var(--accent); font-weight: 600; }
.topnav { display: flex; flex-wrap: wrap; gap: 4px 18px; align-items: center; font: 12px var(--mono); letter-spacing: .08em; text-transform: uppercase; }
.topnav a { color: var(--muted); text-decoration: none; padding: 4px 0; }
.topnav a:hover, .topnav a.on { color: var(--accent); }
.topnav a.on { box-shadow: inset 0 -1px 0 var(--accent); }
.topnav form { display: inline; }
.topnav button { background: none; border: 0; padding: 0; cursor: pointer; color: var(--faint); font: inherit; letter-spacing: inherit; text-transform: inherit; }
.topnav button:hover { color: var(--text); }
.head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px; }
.head > div:first-child { display: flex; flex-direction: column; gap: 2px; }
.eyebrow { font: 12px var(--mono); letter-spacing: .08em; text-transform: uppercase; color: var(--accent); }
h1 { margin: 0; font: 700 36px/1.1 var(--cond); letter-spacing: .05em; text-transform: uppercase; }
h1.sm { font-size: 28px; font-weight: 600; }
h2 { margin: 0; font: 600 17px var(--cond); letter-spacing: .05em; text-transform: uppercase; color: var(--text); }
h2 .aside, .aside { font: 400 13px var(--sans); letter-spacing: 0; text-transform: none; color: var(--muted); }
.sub { margin: 0; color: var(--muted); font-size: 14px; }
.cols { display: flex; flex-wrap: wrap; gap: 28px; align-items: flex-start; }
.cols > .main { flex: 999 1 580px; min-width: 0; display: flex; flex-direction: column; gap: 14px; }
.cols > aside { flex: 1 1 300px; min-width: 0; display: flex; flex-direction: column; gap: 12px; }
.narrow { max-width: 860px; display: flex; flex-direction: column; gap: 14px; }

/* panels */
.panel { display: flex; flex-direction: column; gap: 12px; padding: 20px; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; }
.panel-h { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.num-tag { font: 12px var(--mono); color: var(--accent); }
.card { padding: 14px; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; display: flex; flex-direction: column; gap: 8px; }
.card-h { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
.card-title { font: 600 16px var(--cond); letter-spacing: .05em; text-transform: uppercase; color: var(--text); text-decoration: none; }
.mono { font-family: var(--mono); } .muted { color: var(--muted); } .faint { color: var(--faint); }
.small { font-size: 13px; } .tiny { font-size: 12px; }
.row { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
.grow { flex: 1 1 280px; min-width: 0; position: relative; }
.empty { padding: 28px; text-align: center; color: var(--faint); background: var(--panel); border: 1px dashed var(--line-2); border-radius: 6px; }
.notice { padding: 12px 14px; background: var(--bg); border: 1px solid var(--line-2); border-radius: 4px; font-size: 14px; color: var(--muted); }
.notice.ok { color: var(--good); border-color: #3c5a4c; }
.error { padding: 12px 14px; background: var(--bg); border: 1px solid var(--err); border-radius: 4px; color: var(--err); font-size: 14px; }
.error ul { margin: 0; padding-left: 18px; }
.callout { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; background: var(--bg); border-left: 2px solid var(--accent); border-radius: 0 4px 4px 0; }
.dashed { padding: 12px 14px; background: var(--bg); border: 1px dashed var(--accent); border-radius: 4px; display: flex; flex-direction: column; gap: 4px; }

/* fields */
.field { width: 100%; height: 44px; padding: 0 12px; border: 1px solid var(--line-2); border-radius: 4px; background: var(--panel); color: var(--text); }
textarea.field { height: auto; min-height: 72px; padding: 10px 12px; resize: vertical; }
select.field { padding-right: 8px; }
.field.sm { height: 36px; font-size: 14px; padding: 0 10px; color-scheme: dark; width: auto; }
label.lbl { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 600; color: var(--text); }
label.lbl .count { font: 400 14px var(--mono); color: var(--muted); }
.check { display: flex; align-items: center; gap: 10px; font-size: 14px; color: var(--muted); cursor: pointer; min-height: 44px; }
.check input { width: 18px; height: 18px; accent-color: var(--accent); }
.mode-tag { font: 12px var(--mono); text-transform: uppercase; letter-spacing: .06em; color: var(--muted); padding: 6px 10px; border: 1px solid var(--line-2); border-radius: 4px; }

/* segmented toggles: radios styled as the sketch's pressed buttons */
.seg { display: inline-flex; flex-wrap: wrap; align-self: flex-start; background: var(--bg); border: 1px solid var(--line-2); border-radius: 4px; padding: 3px; gap: 2px; }
.seg label { position: relative; display: inline-flex; align-items: center; height: 38px; padding: 0 14px; border-radius: 3px; font-size: 14px; font-weight: 600; color: var(--muted); cursor: pointer; }
.seg input { position: absolute; opacity: 0; pointer-events: none; }
.seg label:has(input:checked) { background: var(--accent); color: var(--bg); }
.seg label:has(input:disabled) { color: var(--off); cursor: not-allowed; }
.seg.sub-seg label:has(input:checked) { background: var(--hover); color: var(--accent); }

/* buttons */
.btn { display: inline-flex; align-items: center; gap: 8px; height: 40px; padding: 0 14px; border: 1px solid var(--line-2); border-radius: 4px; background: transparent; color: var(--text); cursor: pointer; font-size: 14px; text-decoration: none; }
.btn:hover { border-color: var(--accent); color: var(--text); }
.btn.sm { height: 36px; padding: 0 12px; font-size: 13px; }
.btn.accent { border-color: var(--accent); color: var(--accent); font-weight: 600; }
.btn.dashed { border-style: dashed; }
.btn.solid { border: 0; background: var(--accent); color: var(--bg); font-weight: 600; }
.btn.big { justify-content: center; height: 46px; padding: 0 22px; border: 0; background: var(--accent); color: var(--bg); font: 600 16px var(--cond); letter-spacing: .08em; text-transform: uppercase; }
.btn.big .k { font: 13px var(--mono); text-transform: none; opacity: .75; }
.btn.danger { color: var(--bad); border-color: #6a4039; }
.btn[disabled], .btn.big[disabled] { opacity: .45; cursor: not-allowed; }
.icon-btn { width: 44px; height: 44px; border: 1px solid var(--line-2); border-radius: 4px; background: transparent; color: var(--muted); cursor: pointer; font-size: 18px; }
.linkish { background: none; border: 0; padding: 0; color: var(--accent); cursor: pointer; text-decoration: underline; font-size: 13px; }

/* combobox */
.combo-list { position: absolute; top: 48px; left: 0; right: 0; z-index: 10; background: var(--raise); border: 1px solid var(--line-2); border-radius: 4px; box-shadow: 0 12px 32px rgba(0,0,0,.45); padding: 4px; display: flex; flex-direction: column; }
.combo-list button { display: flex; justify-content: space-between; gap: 12px; align-items: center; min-height: 40px; padding: 0 10px; border: 0; border-radius: 3px; text-align: left; cursor: pointer; font-size: 14px; color: var(--text); background: transparent; }
.combo-list button[aria-selected=true] { background: var(--hover); box-shadow: inset 2px 0 0 var(--accent); }
.combo-list .tag { font: 12px var(--mono); color: var(--muted); }
.role { display: inline-flex; align-items: center; gap: 6px; }
.role .ri { width: 14px; height: 14px; flex: none; }
.role.tank .ri { color: var(--tank); }
.role.damage .ri { color: var(--bad); }
.role.support .ri { color: var(--good); }

/* chips */
.chips { display: flex; flex-wrap: wrap; gap: 6px; min-height: 32px; }
.chip { height: 32px; padding: 0 8px; border: 1px solid var(--line-2); border-radius: 4px; background: var(--raise); color: var(--text); cursor: pointer; display: inline-flex; align-items: center; gap: 6px; font-size: 14px; }
.chip .x { color: var(--muted); }
.ptag { font: 10px/1 var(--mono); padding: 3px 5px; border: 1px solid var(--line-2); border-radius: 2px; background: var(--bg); color: var(--muted); letter-spacing: .04em; }
.why { font: 11px var(--mono); padding: 2px 8px; border: 1px solid var(--line-2); border-radius: 3px; color: var(--muted); }
.tag { display: inline-block; font: 11px var(--mono); padding: 2px 8px; border: 1px solid var(--line-2); border-radius: 3px; color: var(--muted); white-space: nowrap; }
.tag.accent { color: var(--accent); border-color: var(--accent); }
.tag.good { color: var(--good); border-color: #3c5a4c; }
.tag.bad { color: var(--bad); border-color: #6a4039; }
.tag.info { color: var(--tank); border-color: #3d5068; }

/* mood grid */
.mood { display: grid; grid-template-columns: auto auto; column-gap: 8px; row-gap: 6px; align-items: center; }
.mood .yax { display: flex; flex-direction: column; justify-content: space-between; height: 192px; font: 11px var(--mono); color: var(--muted); text-align: right; }
.mood .xax { display: flex; justify-content: space-between; width: 192px; font: 11px var(--mono); color: var(--muted); }
.mood .cells { display: grid; grid-template-columns: repeat(5, 36px); grid-template-rows: repeat(5, 36px); gap: 3px; }
.mood.lg .yax { height: 232px; } .mood.lg .xax { width: 232px; }
.mood.lg .cells { grid-template-columns: repeat(5, 44px); grid-template-rows: repeat(5, 44px); }
.mood .cells label { position: relative; border: 1px solid var(--line-2); border-radius: 3px; background: var(--raise); cursor: pointer; }
.mood .cells label.mid { background: var(--mid); }
.mood .cells label.was { border: 2px solid var(--accent); }
.mood .cells input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
.mood .cells label:has(input:checked) { background: var(--accent); border-color: var(--accent); }
.state-big { font-size: 18px; font-weight: 600; color: var(--text); }
details > summary { list-style: none; cursor: pointer; }
details > summary::-webkit-details-marker { display: none; }

/* to-review queue */
.todo { display: flex; flex-wrap: wrap; gap: 6px 12px; font-size: 13px; color: var(--muted); }
.todo .box { display: inline-flex; align-items: center; gap: 6px; }
.todo .box::before { content: ""; width: 12px; height: 12px; border: 1px solid var(--faint); border-radius: 2px; }
.todo .done { color: var(--accent); } .todo .done::before { content: "✓"; border: 0; width: auto; height: auto; font-size: 12px; }
.herolist { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; font-size: 14px; }
.herolist .arrow { color: var(--faint); margin-right: 4px; }

/* review */
.marks { display: flex; flex-wrap: wrap; gap: 14px; font-size: 13px; color: var(--muted); }
.marks .ok { color: var(--accent); }
.goal-row { display: flex; flex-wrap: wrap; gap: 16px; align-items: center; justify-content: space-between; padding: 12px 0; border-top: 1px solid var(--line); }
.goal-row .what { flex: 1 1 260px; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ok-t { color: var(--accent); } .fail-t { color: var(--bad); }
.steppers { display: flex; align-items: center; gap: 18px; }
.stepper { display: flex; flex-direction: column; align-items: center; gap: 4px; font: 11px var(--mono); color: var(--muted); text-transform: uppercase; letter-spacing: .06em; }
.stepper > div { display: flex; align-items: center; gap: 6px; }
.stepper button { width: 36px; height: 36px; border: 1px solid var(--line-2); border-radius: 4px; background: transparent; color: var(--text); cursor: pointer; font-size: 16px; }
.stepper input { width: 52px; height: 36px; text-align: center; font: 18px var(--mono); background: transparent; border: 1px solid transparent; border-radius: 4px; color: var(--text); -moz-appearance: textfield; }
.stepper input::-webkit-inner-spin-button { -webkit-appearance: none; }
.ratio { font: 20px var(--mono); min-width: 56px; text-align: right; color: var(--accent); }
.cue-row { display: flex; flex-direction: column; gap: 8px; padding: 12px 0; border-top: 1px solid var(--line); }
.cue-text { font-size: 15px; color: var(--text); }
.legend { font-size: 13px; color: var(--muted); } .legend b { color: var(--text); font-weight: 600; }
.ifgroups { display: flex; flex-direction: column; }
.ifgroup { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 8px 0; border-top: 1px solid var(--line); }
.ifgroup .t { flex: 0 0 96px; display: flex; flex-direction: column; gap: 1px; }
.ifgroup .t b { font: 11px var(--mono); text-transform: uppercase; letter-spacing: .06em; color: var(--text); font-weight: 400; }
.ifgroup .t span { font-size: 11px; color: var(--muted); }
.chipsel { flex: 1 1 220px; display: flex; flex-wrap: wrap; gap: 6px; }
.chipsel label { position: relative; display: inline-flex; align-items: center; height: 38px; padding: 0 14px; border-radius: 3px; font-size: 14px; font-weight: 600; color: var(--muted); cursor: pointer; border: 1px solid var(--line-2); }
.chipsel input { position: absolute; opacity: 0; pointer-events: none; }
.chipsel label:has(input:checked) { background: var(--accent); border-color: var(--accent); color: var(--bg); }
.builder { display: flex; flex-direction: column; gap: 10px; padding: 14px; background: var(--bg); border: 1px solid var(--line-2); border-radius: 4px; }
.lesson-now { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 14px; background: var(--bg); border: 1px solid var(--accent); border-radius: 4px; }
.was { font-size: 13px; color: var(--muted); text-decoration: line-through; }
.pick { display: flex; flex-direction: column; gap: 6px; }
.pick label { display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border: 1px solid var(--line-2); border-radius: 4px; background: var(--bg); cursor: pointer; font-size: 14px; }
.pick label:has(input:checked) { border-color: var(--accent); }
.pick input { position: absolute; opacity: 0; }
.lesson .when-new, .lesson .when-sharpen { display: none; }
.lesson:has(input[name=lesson_mode][value=new]:checked) .when-new { display: flex; }
.lesson:has(input[name=lesson_mode][value=sharpen]:checked) .when-sharpen { display: flex; }
.finish { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; }

/* tables (history pages) */
table { width: 100%; border-collapse: collapse; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
th { text-align: left; font: 11px var(--mono); letter-spacing: .08em; text-transform: uppercase; color: var(--faint); padding: 10px 12px; border-bottom: 1px solid var(--line); font-weight: 400; }
td { padding: 10px 12px; border-bottom: 1px solid var(--line); vertical-align: top; font-size: 14px; }
tr:last-child td { border-bottom: 0; }
tbody tr:hover { background: var(--mid); }
td a { color: var(--text); text-decoration-color: var(--line-2); text-underline-offset: 3px; }
td a:hover { color: var(--accent); }
/* Whole row opens the game. The date is the real link; /app.js makes
   the rest of the row follow it. (An absolutely positioned ::after over
   the row isn't safe: browsers that ignore position: relative on <tr>
   stretch it over the whole page, so every click opened one game.) */
html.js tr.rowlink { cursor: pointer; }
tr.rowlink a.stretch { text-decoration: none; }
tr.rowlink:hover a.stretch { color: var(--accent); }
.r { text-align: right; } .num { font-family: var(--mono); font-variant-numeric: tabular-nums; }
.meter { height: 3px; background: var(--line); border-radius: 2px; margin-top: 6px; position: relative; min-width: 80px; }
.meter i { position: absolute; inset: 0 auto 0 0; background: var(--accent); border-radius: 2px; }
.meter b { position: absolute; top: -3px; bottom: -3px; width: 2px; background: var(--text); }
.tabs { display: inline-flex; flex-wrap: wrap; background: var(--bg); border: 1px solid var(--line-2); border-radius: 4px; padding: 3px; gap: 2px; }
.tabs a { display: inline-flex; align-items: center; height: 34px; padding: 0 12px; border-radius: 3px; font-size: 13px; font-weight: 600; color: var(--muted); text-decoration: none; }
.tabs a.on { background: var(--accent); color: var(--bg); }
dl.kv { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; margin: 0; font-size: 14px; }
dl.kv dt { font: 11px var(--mono); text-transform: uppercase; letter-spacing: .06em; color: var(--faint); padding-top: 3px; }
dl.kv dd { margin: 0; }
.grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; }
.note { white-space: pre-wrap; color: var(--muted); }
form.stack { display: flex; flex-direction: column; gap: 14px; max-width: 760px; }
.login { max-width: 380px; margin: 12vh auto 0; }
.hint { margin: 0; color: var(--muted); font-size: 13px; }
/* plain forms (goals, cues, check-ins) */
form.stack label:not(.check):not(.lbl) { display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: var(--muted); }
form.stack input:not([type=checkbox]):not([type=radio]):not([type=hidden]), form.stack select, form.stack textarea { width: 100%; height: 44px; padding: 0 12px; border: 1px solid var(--line-2); border-radius: 4px; background: var(--bg); color: var(--text); color-scheme: dark; }
form.stack textarea { height: auto; min-height: 72px; padding: 10px 12px; resize: vertical; }
form.stack .row { align-items: flex-end; }
form.stack .row > * { flex: 1 1 160px; }
button.primary, .btn.primary { display: inline-flex; align-items: center; height: 40px; padding: 0 16px; border: 0; border-radius: 4px; background: var(--accent); color: var(--bg); font-weight: 600; cursor: pointer; text-decoration: none; }
button.danger { height: 40px; padding: 0 14px; border: 1px solid #6a4039; border-radius: 4px; background: transparent; color: var(--bad); cursor: pointer; }
form.stack a.btn:not(.primary) { height: 40px; }
.cue .if, .cue .then { display: inline; }
/* home + methods */
.hero { display: flex; flex-direction: column; gap: 14px; padding: 28px 0 8px; max-width: 820px; }
h1.display { font-size: clamp(40px, 7vw, 68px); line-height: 1; }
.lede { margin: 0; font-size: 17px; line-height: 1.6; color: var(--muted); max-width: 720px; }
.stack-lg { display: flex; flex-direction: column; gap: 14px; }
.goal-demo { font-size: 18px; font-weight: 600; }
.cue-demo { display: flex; gap: 14px; align-items: baseline; font-size: 16px; }
.cue-demo .k { flex: 0 0 44px; font: 12px var(--mono); text-transform: uppercase; letter-spacing: .08em; color: var(--accent); }
.grid3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px; }
/* home: lots of air, one idea per section, few boxes. Amber marks goals and
   actions; the secondary blue marks cues, steps and links into the method. */
.home-hero { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(300px, 1fr); gap: 48px; align-items: center; padding: 56px 0 40px; }
.home-hero .hero { padding: 0; gap: 20px; }
@media (max-width: 900px) { .home-hero { grid-template-columns: 1fr; gap: 32px; padding-top: 40px; } }
.hero-card { display: flex; flex-direction: column; gap: 10px; padding: 20px; border-radius: 10px; background: linear-gradient(160deg, var(--accent-2-soft), rgba(242,165,65,.06) 70%), var(--panel); border: 1px solid var(--line-2); box-shadow: 0 24px 60px rgba(0,0,0,.45); }
.hc-h { display: flex; justify-content: space-between; align-items: baseline; padding-bottom: 6px; }
.hero-card .hc-h .eyebrow { color: var(--accent-2); }
.hc-item { display: flex; flex-direction: column; gap: 6px; padding: 12px 14px; background: var(--bg); border: 1px solid var(--line); border-left: 3px solid var(--accent); border-radius: 6px; }
.hc-item.cue { border-left-color: var(--accent-2); }
.hc-k { font: 11px var(--mono); letter-spacing: .08em; text-transform: uppercase; color: var(--accent); }
.hc-item.cue .hc-k { color: var(--accent-2); }
.hc-t { font-size: 15px; font-weight: 600; line-height: 1.4; }
.hc-t .muted { font-weight: 400; }
.hero-card .meter { margin-top: 2px; }
.dots { display: inline-flex; gap: 4px; }
.dots i { width: 8px; height: 8px; border-radius: 50%; border: 1px solid var(--accent-2-line); }
.dots i.on { background: var(--accent-2); border-color: var(--accent-2); }
.home-hero h1.display { font-family: var(--display); font-weight: 600; text-transform: none; letter-spacing: -.01em; line-height: 1.02; font-size: clamp(44px, 7vw, 76px); }
.home-hero h1 .alt { color: var(--accent-2); }
.home-hero .lede { font-size: 19px; line-height: 1.65; color: #C3C9D1; }
.btn.alt2 { border-color: var(--accent-2-line); color: var(--accent-2); }
.btn.alt2:hover { border-color: var(--accent-2); background: var(--accent-2-soft); color: var(--accent-2); }
.home-sec { display: flex; flex-direction: column; gap: 20px; padding: 48px 0 8px; border-top: 1px solid var(--line); scroll-margin-top: 16px; }
h2.home-h { font-size: 24px; display: flex; align-items: center; gap: 12px; }
h2.home-h::before { content: ""; width: 4px; height: 20px; border-radius: 2px; background: var(--accent-2); }
.home-note { margin: 0; max-width: 680px; font-size: 16px; line-height: 1.7; color: var(--muted); }
.home-note b { color: var(--accent-2); font-weight: 600; }
.steps { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 36px; }
.step { display: flex; flex-direction: column; gap: 8px; }
.step-k { display: flex; align-items: center; gap: 10px; font: 12px var(--mono); letter-spacing: .06em; text-transform: uppercase; color: var(--accent-2); }
.step-k i { font-style: normal; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 50%; background: var(--accent-2-soft); border: 1px solid var(--accent-2-line); color: var(--accent-2); }
.step h3 { margin: 0; font: 600 20px var(--sans); color: var(--text); }
.step p { margin: 0; font-size: 15px; line-height: 1.65; color: var(--muted); }
.pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 20px; }
.pair-card { display: grid; grid-template-rows: subgrid; grid-row: span 3; gap: 12px; align-content: start; padding: 24px; background: var(--panel); border: 1px solid var(--line); border-top: 3px solid var(--accent); border-radius: 8px; }
.pair-card.cue { border-top-color: var(--accent-2); background: linear-gradient(180deg, var(--accent-2-soft), var(--panel) 120px); }
.pair-card h3 { margin: 0; font: 600 22px var(--cond); letter-spacing: .05em; text-transform: uppercase; color: var(--accent); }
.pair-card.cue h3, .pair-card.cue .eyebrow, .pair-card.cue .cue-demo .k { color: var(--accent-2); }
.pair-card .demo { display: flex; flex-direction: column; gap: 10px; padding: 16px; background: var(--bg); border: 1px solid var(--line); border-radius: 6px; }
.pair-card .demo .eyebrow { color: var(--faint); }
.pair-card.goal { background: linear-gradient(180deg, rgba(242,165,65,.08), var(--panel) 120px); }
.pair-card p { margin: 0 0 6px; font-size: 15px; line-height: 1.65; color: var(--muted); }
.topics { display: flex; flex-wrap: wrap; gap: 10px; }
.topics a { padding: 6px 14px; border: 1px solid var(--accent-2-line); background: var(--accent-2-soft); border-radius: 999px; color: var(--accent-2); text-decoration: none; font-size: 14px; }
.topics a:hover { border-color: var(--accent-2); color: var(--text); }
.method { display: flex; flex-wrap: wrap; gap: 40px; align-items: flex-start; }
.toc { flex: 0 1 240px; position: sticky; top: 20px; display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
.toc .eyebrow { margin-bottom: 8px; }
.toc a { display: flex; gap: 10px; align-items: baseline; padding: 6px 0; color: var(--muted); text-decoration: none; border-bottom: 1px solid var(--line); }
.toc a:hover { color: var(--accent); }
.prose { flex: 1 1 560px; min-width: 0; max-width: 760px; display: flex; flex-direction: column; gap: 8px; }
.prose p { margin: 0 0 12px; line-height: 1.7; color: #CBD0D6; }
.prose p.lede { color: var(--muted); }
.prose h3 { margin: 10px 0 6px; font: 12px var(--mono); letter-spacing: .08em; text-transform: uppercase; color: var(--accent); font-weight: 500; }
.prose b { color: var(--text); font-weight: 600; }
.msec { padding: 28px 0 12px; border-top: 1px solid var(--line); scroll-margin-top: 16px; display: flex; flex-direction: column; }
.msec > .panel-h { margin-bottom: 12px; }
.msec h2 { font-size: 22px; }
a.cite { color: var(--text); text-decoration: underline; text-decoration-color: var(--accent); text-underline-offset: 3px; }
a.cite:hover { color: var(--accent); }
.srcs summary { color: var(--faint); padding: 4px 0; letter-spacing: .06em; text-transform: uppercase; }
.srcs summary:hover { color: var(--accent); }
.refs { margin: 8px 0 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; font-size: 13px; line-height: 1.55; color: var(--muted); }
.refs a { font: 12px var(--mono); }
@media (max-width: 860px) { .toc { position: static; flex-basis: 100%; } }
.foot { margin-top: 40px; padding: 16px 0 8px; border-top: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 10px 28px; align-items: center; justify-content: space-between; font: 12px var(--mono); color: var(--muted); }
.foot nav { display: flex; flex-wrap: wrap; gap: 4px 14px; align-items: center; }
.foot a { color: var(--muted); text-decoration: none; }
.foot a:hover { color: var(--accent); }
h2.role { display: inline-flex; gap: 8px; }
h2.role .ri { width: 16px; height: 16px; }
.js .nojs { display: none !important; }
html:not(.js) .jsonly { display: none !important; }
/* Header: Quick log button and the gear menu (settings, log out). The gear
   opens on hover and, for touch and keyboard, on click (details/summary). */
.vh { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.topnav .qlog { height: 32px; padding: 0 12px; font: 600 13px var(--sans); letter-spacing: 0; text-transform: none; color: var(--bg); }
.topnav .qlog:hover { color: var(--bg); filter: brightness(1.08); }
.topnav a.qlog.on { box-shadow: none; }
.gear { position: relative; }
.gear summary { list-style: none; width: 36px; height: 36px; display: grid; place-items: center; border: 1px solid transparent; border-radius: 4px; color: var(--muted); cursor: pointer; }
.gear summary::-webkit-details-marker { display: none; }
.gear summary svg { width: 18px; height: 18px; }
.gear summary:hover, .gear[open] summary, .gear.on summary, .gear summary:focus-visible { color: var(--accent); border-color: var(--line-2); }
.gear .menu { display: none; position: absolute; right: 0; top: 100%; z-index: 5; margin-top: 6px; min-width: 168px; background: var(--raise); border: 1px solid var(--line-2); border-radius: 6px; padding: 6px; flex-direction: column; box-shadow: 0 12px 28px rgba(0,0,0,.45); }
.gear .menu::before { content: ""; position: absolute; left: 0; right: 0; top: -8px; height: 8px; }
.gear[open] .menu { display: flex; }
.gear .menu a, .gear .menu button { display: block; width: 100%; text-align: left; padding: 8px 10px; border-radius: 3px; color: var(--text); font: 600 13px var(--sans); letter-spacing: 0; text-transform: none; box-shadow: none; }
.gear .menu button { color: var(--muted); }
.gear .menu a:hover, .gear .menu button:hover { background: var(--hover); color: var(--text); }
.gear .menu form { display: block; }
.gear .menu hr { border: 0; border-top: 1px solid var(--line); margin: 4px 2px; }
.crumb a { color: inherit; text-decoration: none; } .crumb a:hover { color: var(--text); }

/* Profile banner: namecard behind, player icon, BattleTag, @username,
   ranks by format, banner goal. */
.ident { position: relative; border-radius: 6px; overflow: hidden; border: 1px solid var(--line); background: var(--panel); }
.namecard { height: 132px; position: relative; background: linear-gradient(115deg, #2a1f3d 0%, #1d3350 45%, #1a2a33 100%); }
.namecard img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.namecard::after { content: ""; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(26,32,41,0) 40%, var(--panel)); }
.ident-row { display: flex; flex-wrap: wrap; gap: 12px 20px; align-items: flex-end; justify-content: space-between; padding: 0 20px 18px; margin-top: -44px; position: relative; }
.ident-me { display: flex; gap: 16px; align-items: flex-end; }
.ident-name { display: flex; flex-direction: column; gap: 4px; padding-bottom: 2px; }
.pic { width: 96px; height: 96px; border-radius: 8px; border: 3px solid var(--panel); background: var(--raise); display: grid; place-items: center; flex: none; overflow: hidden; box-shadow: 0 6px 18px rgba(0,0,0,.4); font: 700 40px var(--cond); color: var(--accent); }
.pic img { width: 100%; height: 100%; object-fit: cover; }
.pic.sm { width: 44px; height: 44px; border-width: 1px; border-radius: 4px; box-shadow: none; font-size: 20px; }
.ident h1 { line-height: 1; }
.tagno { font: 500 16px var(--mono); color: var(--faint); letter-spacing: 0; margin-left: 4px; text-transform: none; }
.handle { font: 13px var(--mono); color: var(--muted); }
.handle .tw { color: var(--muted); text-decoration: none; border-bottom: 1px dotted var(--line-2); } .handle .tw:hover { color: var(--accent); }
.aimcol { display: flex; flex-direction: column; gap: 10px; align-items: flex-end; }
.ranks { display: flex; flex-direction: column; gap: 5px; align-items: flex-end; }
.rkrow { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; justify-content: flex-end; }
.rkfmt { font: 11px var(--mono); letter-spacing: .08em; text-transform: uppercase; color: var(--faint); min-width: 90px; text-align: right; }
.rk { font: 12px var(--mono); color: var(--text); padding: 3px 8px; border: 1px solid var(--line-2); border-radius: 3px; background: rgba(18,22,28,.6); }
.aim { display: flex; flex-direction: column; gap: 2px; align-items: flex-end; text-align: right; max-width: 340px; }
.aim-t { font: 600 20px/1.15 var(--cond); letter-spacing: .03em; color: var(--text); overflow-wrap: anywhere; }
@media (max-width: 600px) { .aimcol, .ranks, .aim { align-items: flex-start; text-align: left; } .rkrow { justify-content: flex-start; } .rkfmt { text-align: left; } }

/* Profile tabs. A badge only when the tab needs the player. */
.ptabs { display: flex; gap: 4px; border-bottom: 1px solid var(--line-2); overflow-x: auto; margin-bottom: -10px; }
.ptabs a { position: relative; padding: 14px 18px 12px; font: 600 15px var(--cond); letter-spacing: .06em; text-transform: uppercase; color: var(--muted); text-decoration: none; white-space: nowrap; border-bottom: 2px solid transparent; margin-bottom: -1px; }
.ptabs a:hover { color: var(--text); }
.ptabs a.on { color: var(--accent); border-bottom-color: var(--accent); }
.ptabs .badge { position: absolute; top: 4px; right: -2px; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--accent); color: var(--bg); font: 600 11px/18px var(--mono); letter-spacing: 0; text-align: center; box-shadow: 0 0 0 2px var(--bg); }
.psec { display: flex; flex-direction: column; gap: 14px; }
.statline { font: 12px var(--mono); color: var(--faint); }
.bar { display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; justify-content: space-between; }

/* Settings */
.set { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 24px; align-items: start; }
.set > nav { display: flex; flex-direction: column; gap: 2px; position: sticky; top: 16px; }
.set > nav a { padding: 8px 12px; border-radius: 4px; color: var(--muted); text-decoration: none; font-weight: 600; font-size: 14px; }
.set > nav a:hover { background: var(--raise); color: var(--text); }
.set-main { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.fields { display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: var(--muted); }
.fields .row { gap: 6px; flex-wrap: nowrap; }
.acct { display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; padding: 12px; border: 1px solid var(--line-2); border-radius: 6px; background: var(--bg); }
.acct .grow { display: flex; flex-direction: column; gap: 2px; }
.acct form { display: inline; }
.inp { height: 40px; padding: 0 12px; background: var(--bg); border: 1px solid var(--line-2); border-radius: 4px; color: var(--text); width: 100%; max-width: 320px; }
.inp.mono { font-family: var(--mono); }
.opt { display: flex; gap: 12px; align-items: flex-start; padding: 12px 0; border-top: 1px solid var(--line); cursor: pointer; }
.panel-h + .opt { border-top: 0; }
.opt input { accent-color: var(--accent); width: 18px; height: 18px; margin-top: 3px; flex: none; }
.opt b { display: block; font-weight: 600; }
@media (max-width: 760px) { .set { grid-template-columns: minmax(0, 1fr); } .set > nav { position: static; flex-direction: row; flex-wrap: wrap; } }
/* Games table */
table.games td { padding-top: 12px; padding-bottom: 12px; line-height: 1.35; }
table.games td.when { white-space: nowrap; width: 1%; }
table.games td.when a, table.games td.when > :first-child { font: 500 14px var(--mono); }
table.games td.when span, table.games td.map span { display: block; font: 12px var(--mono); color: var(--faint); margin-top: 2px; }
table.games td.map { white-space: nowrap; }
table.games td.map b { font: 600 15px var(--cond); letter-spacing: .05em; text-transform: uppercase; }
.hero-lines { display: flex; flex-direction: column; gap: 6px; }
.hero-lines > div { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
.hero-lines .num { margin-left: 2px; }
.tag-stack { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
/* Cues table and grade bars: Missed, Late, Applied, Automatic. */
table.cues td.then { color: var(--muted); }
.if-extra { display: block; font-size: 13px; color: var(--faint); margin-top: 2px; }
.picks { margin: 4px 0 12px 44px; display: flex; flex-direction: column; gap: 6px; }
.picks .acct.pick { padding: 6px 10px; border: 1px solid var(--line); border-radius: 6px; }
.if-pick { border: 1px solid var(--line); border-radius: 6px; padding: 10px 14px 14px; margin: 0; display: flex; flex-direction: column; gap: 10px; }
.if-pick legend { font: 12px var(--mono); text-transform: uppercase; letter-spacing: .08em; color: var(--accent); padding: 0 6px; }
.cue-preview { margin: 0; font-size: 15px; }
.cue-preview .eyebrow { margin-right: 8px; }
table.cues td a.stretch { color: var(--text); }
.nowrap { white-space: nowrap; }
.gbar-wrap { display: flex; flex-direction: column; gap: 4px; min-width: 110px; }
.gbar { display: flex; height: 8px; border-radius: 2px; overflow: hidden; background: var(--line); gap: 1px; }
.gbar i { display: block; min-width: 3px; }
.g-missed { background: var(--bad); } .g-late { background: var(--tank); } .g-applied { background: var(--accent); } .g-automatic { background: var(--good); } .g-not_seen { background: var(--line-2); }
.glegend { display: flex; flex-wrap: wrap; gap: 4px 16px; font-size: 13px; color: var(--muted); margin-top: 4px; }
.glegend span { display: inline-flex; align-items: center; gap: 6px; }
.glegend i { width: 10px; height: 10px; border-radius: 2px; display: inline-block; }
.glegend b { color: var(--text); font-weight: 500; }
.gstrip { display: inline-flex; gap: 3px; }
.gstrip i { width: 12px; height: 12px; border-radius: 2px; display: inline-block; }
@media (max-width: 600px) {
  table.cues thead { display: none; }
  table.cues tr { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; padding: 12px; border-bottom: 1px solid var(--line); }
  table.cues tr:last-child { border-bottom: 0; }
  table.cues td { border: 0; padding: 0; }
  table.cues td:nth-child(1), table.cues td:nth-child(2) { grid-column: 1 / -1; }
  table.cues td:nth-child(1)::before { content: "If "; color: var(--faint); }
  table.cues td.then::before { content: "Then "; color: var(--faint); }
  table.cues td:nth-child(3) { margin-top: 6px; }
  table.cues td:nth-child(4) { margin-top: 6px; text-align: right; }
}
`;
