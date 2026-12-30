// Served at /app.css. Dark slate with two accents.
// Rules for the whole site (2026-12 sweep):
// - Amber = the primary action and goals. Blue (--accent-2) = cues and links
//   into the method. Grades use their own scale (--bad, --late, --text,
//   --good), the same on every page.
// - Page titles are IBM Plex Sans, sentence case. Section headings are Barlow,
//   sentence case. Uppercase is only for table headers and tiny labels.
// - Mono is for numbers, dates and codes, nothing else.
// - Sections are separated by space and a hairline, not boxed. Boxes are for
//   tables, inputs and the one thing a page is about; never a box in a box.
// - Selected = raised surface plus a 2px amber underline, not a full fill.
// Tokens are CSS variables so custom themes can swap them later.
export const CSS = `
@font-face { font-family: "Barlow"; font-weight: 400; font-style: normal; font-display: swap; src: url("/fonts/barlow-latin-400.woff2") format("woff2"); }
@font-face { font-family: "Barlow"; font-weight: 500; font-style: normal; font-display: swap; src: url("/fonts/barlow-latin-500.woff2") format("woff2"); }
@font-face { font-family: "Barlow"; font-weight: 600; font-style: normal; font-display: swap; src: url("/fonts/barlow-latin-600.woff2") format("woff2"); }
@font-face { font-family: "IBM Plex Sans"; font-weight: 600; font-style: normal; font-display: swap; src: url("/fonts/ibm-plex-sans-latin-600.woff2") format("woff2"); }
@font-face { font-family: "IBM Plex Mono"; font-weight: 400; font-style: normal; font-display: swap; src: url("/fonts/ibm-plex-mono-latin-400.woff2") format("woff2"); }
@font-face { font-family: "IBM Plex Mono"; font-weight: 500; font-style: normal; font-display: swap; src: url("/fonts/ibm-plex-mono-latin-500.woff2") format("woff2"); }
:root {
  --bg: #12161C; --panel: #1A2029; --raise: #232B36; --hover: #2E3847; --mid: #1F2732;
  --line: #252E3A; --line-2: #334052; --text: #E8E6E1; --muted: #9AA3AF; --faint: #8993A2; --off: #4A5361;
  --accent: #F2A541; --accent-soft: rgba(242,165,65,.12); --accent-2: #7FB8E6; --accent-2-soft: rgba(127,184,230,.12); --accent-2-line: #3E5A75; --good: #7CC4A0; --bad: #E59A7E; --late: #C9A58A; --err: #F08A7A; --tank: #7FA7D9;
  --sans: "Barlow", system-ui, sans-serif;
  --display: "IBM Plex Sans", "Barlow", system-ui, sans-serif;
  --mono: "IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace;
}
* { box-sizing: border-box; }
html { background: var(--bg); color: var(--text); font: 15px/1.55 var(--sans); }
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
.brand { display: inline-flex; align-items: baseline; gap: 0; font: 600 18px var(--display); letter-spacing: .01em; text-transform: none; color: var(--text); text-decoration: none; }
.brand .mark { width: .76em; height: .76em; margin-right: .05em; transform: translateY(.04em); overflow: visible; flex: none; }
.brand b { color: var(--accent); font-weight: 600; }
.topnav { display: flex; flex-wrap: wrap; gap: 4px 20px; align-items: center; font: 500 14px var(--sans); }
.topnav a { color: var(--muted); text-decoration: none; padding: 4px 0; }
.topnav a:hover { color: var(--text); }
.topnav a.on { color: var(--text); box-shadow: inset 0 -2px 0 var(--accent); }
.topnav form { display: inline; }
.topnav button { background: none; border: 0; padding: 0; cursor: pointer; color: var(--faint); font: inherit; letter-spacing: inherit; text-transform: inherit; }
.topnav button:hover { color: var(--text); }
.head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 16px; }
.head > div:first-child { display: flex; flex-direction: column; gap: 2px; }
.head:not(:has(h1)) { align-items: center; }
.eyebrow { font: 600 13px var(--sans); color: var(--muted); }
.crumb { font: 500 14px var(--sans); color: var(--muted); }
/* Per-page filters (History): a header strip on the table's own surface, flush with it. */
.filt { display: flex; gap: 18px; align-items: baseline; font: 500 13px var(--sans); margin: 0 0 -24px; padding: 12px 16px; background: var(--panel); border: 1px solid var(--line); border-bottom-color: var(--line-2); border-radius: 8px 8px 0 0; }
.filt a { color: var(--muted); text-decoration: none; }
.filt a:hover { color: var(--text); }
.filt a.on { color: var(--text); box-shadow: inset 0 -1px 0 var(--accent); }
.filt .small { margin-left: auto; }
.filt + table { border-radius: 0 0 8px 8px; }
.filt + .panel { background: var(--panel); border: 1px solid var(--line); border-top: 0; border-radius: 0 0 8px 8px; padding: 14px 16px; }
h1 { margin: 0; font: 600 40px/1.1 var(--display); letter-spacing: -.01em; }
h1.sm { font-size: 32px; }
h2 { margin: 0; font: 600 18px var(--sans); color: var(--text); }
h2 .aside, .aside { font: 400 13px var(--sans); letter-spacing: 0; text-transform: none; color: var(--muted); }
.sub { margin: 0; color: var(--muted); font-size: 14px; }
.cols { display: flex; flex-wrap: wrap; gap: 28px; align-items: flex-start; }
.cols > .main { flex: 999 1 580px; min-width: 0; display: flex; flex-direction: column; gap: 14px; }
.cols > aside { flex: 1 1 300px; min-width: 0; display: flex; flex-direction: column; gap: 12px; }
.narrow { max-width: 860px; display: flex; flex-direction: column; gap: 14px; }

/* panels */
.panel { display: flex; flex-direction: column; gap: 12px; padding: 20px 0 4px; border-top: 1px solid var(--line); }
.panel.box { padding: 20px; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; }
.panel-h { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.num-tag { display: none; }
.card { padding: 14px 0; border-top: 1px solid var(--line); display: flex; flex-direction: column; gap: 8px; }
.card-h { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
.mono { font-family: var(--mono); } .muted { color: var(--muted); } .faint { color: var(--faint); }
.small { font-size: 13px; } .tiny { font-size: 12px; }
.row { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
.grow { flex: 1 1 280px; min-width: 0; position: relative; }
.src-row { display: flex; gap: 12px; align-items: center; padding: 9px 0; border-top: 1px solid var(--line); }
.src-row:first-child { border-top: 0; }
.src-row .grow { min-width: 0; overflow-wrap: anywhere; }
.feed-sources { margin-bottom: 12px; }
.empty { padding: 28px; text-align: center; color: var(--faint); background: var(--panel); border: 1px dashed var(--line-2); border-radius: 6px; }
.nudge { display: flex; gap: 20px; align-items: center; justify-content: space-between; flex-wrap: wrap; background: var(--accent-soft); border: 1px solid var(--accent); border-radius: 8px; padding: 14px 18px; margin-bottom: 16px; }
.nudge b { font-size: 17px; }
.notice { padding: 12px 14px; background: var(--bg); border: 1px solid var(--line-2); border-radius: 4px; font-size: 14px; color: var(--muted); }
.notice.ok { color: var(--good); border-color: #3c5a4c; }
.notice.due { color: var(--late); border-color: #5a4a3c; }
.pnote { display: flex; gap: 12px; justify-content: space-between; align-items: flex-start; margin: 12px 0; }
.pnote form { margin: 0; }
.pnote-x { background: none; border: 0; color: var(--muted); font: 400 22px/1 var(--sans); cursor: pointer; padding: 0 4px; }
.pnote-x:hover { color: var(--text); }
.pbox { margin: 12px 0; } .pbox p { margin: 0 0 10px; }
.notice.older-if { margin-top: 12px; }
.notice.older-if q { color: var(--text); }
.error { padding: 12px 14px; background: var(--bg); border: 1px solid var(--err); border-radius: 4px; color: var(--err); font-size: 14px; }
.error ul { margin: 0; padding-left: 18px; }
.dashed { padding: 12px 14px; background: var(--panel); border-radius: 6px; display: flex; flex-direction: column; gap: 4px; }

/* fields */
.field { width: 100%; height: 44px; padding: 0 12px; border: 1px solid var(--line-2); border-radius: 4px; background: var(--panel); color: var(--text); }
textarea.field { height: auto; min-height: 72px; padding: 10px 12px; resize: vertical; }
select.field { padding-right: 8px; }
.field.sm { height: 36px; font-size: 14px; padding: 0 10px; color-scheme: dark; width: auto; }
label.lbl { display: flex; flex-direction: column; gap: 6px; font-size: 14px; font-weight: 600; color: var(--text); }
label.lbl .count { font: 400 14px var(--mono); color: var(--muted); }
.check { display: flex; align-items: center; gap: 10px; font-size: 14px; color: var(--muted); cursor: pointer; min-height: 44px; }
.check input { width: 18px; height: 18px; accent-color: var(--accent); }
.mode-tag { font: 600 13px var(--sans); color: var(--muted); padding: 6px 10px; background: var(--raise); border-radius: 4px; }

/* segmented toggles: radios styled as the sketch's pressed buttons */
.seg { display: inline-flex; flex-wrap: wrap; align-self: flex-start; background: var(--bg); border: 1px solid var(--line-2); border-radius: 4px; padding: 3px; gap: 2px; }
.seg label { position: relative; display: inline-flex; align-items: center; height: 38px; padding: 0 14px; border-radius: 3px; font-size: 14px; font-weight: 600; color: var(--muted); cursor: pointer; }
.seg input { position: absolute; opacity: 0; pointer-events: none; }
.seg label:has(input:checked) { background: var(--hover); color: var(--text); box-shadow: inset 0 -2px 0 var(--accent); }
.seg label:hover { color: var(--text); }
.seg a { display: inline-flex; align-items: center; height: 38px; padding: 0 18px; border-radius: 3px; font-size: 14px; font-weight: 600; color: var(--muted); text-decoration: none; }
.seg a:hover { color: var(--text); }
.seg a[aria-current] { background: var(--hover); color: var(--text); box-shadow: inset 0 -2px 0 var(--accent); }
/* Grade choices take the grade's color when picked. */
.seg label:has(input[value=missed]:checked) { box-shadow: inset 0 -2px 0 var(--bad); color: var(--bad); }
.seg label:has(input[value=late]:checked) { box-shadow: inset 0 -2px 0 var(--late); color: var(--late); }
.seg label:has(input[value=applied]:checked) { box-shadow: inset 0 -2px 0 var(--text); }
.seg label:has(input[value=automatic]:checked) { box-shadow: inset 0 -2px 0 var(--good); color: var(--good); }
.seg label:has(input[value=not_seen]:checked) { box-shadow: inset 0 -2px 0 var(--faint); color: var(--muted); }
.seg label:has(input:disabled) { color: var(--off); cursor: not-allowed; }
.seg.sub-seg label:has(input:checked) { background: var(--hover); color: var(--text); }
/* Escort and Hybrid: "Full game" or "Some of game" per hero; the chips (1st 2nd 3rd ATT DEF OT) show only for the latter.
   The picker takes its own line under the hero, lined up with its name. */
[data-parts-slot]:has(.parts-pick) { flex: 1 0 100%; padding-left: 44px; margin: -6px 0 10px; }
.parts-pick { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.parts-pick:has(input[value=full]:checked) .parts-chips { display: none; }
.side-choice { align-self: flex-start; align-items: center; }
.side-choice .seg-k { padding: 0 10px 0 6px; color: var(--muted); font-size: 13px; }
.bld textarea { width: 320px; max-width: 100%; }
.places { margin-bottom: 10px; align-self: flex-start; align-items: center; flex-wrap: wrap; gap: 6px 4px; padding: 6px 6px 8px; }
.places .seg-k { padding: 0 10px 0 6px; color: var(--muted); font-size: 13px; }
.places .hint { flex: 1 0 100%; padding: 2px 6px 0; line-height: 1.4; }
@media (max-width: 480px) { [data-parts-slot]:has(.parts-pick) { padding-left: 0; } }

/* buttons */
.btn { display: inline-flex; align-items: center; gap: 8px; height: 40px; padding: 0 14px; border: 1px solid var(--line-2); border-radius: 4px; background: transparent; color: var(--text); cursor: pointer; font-size: 14px; text-decoration: none; }
.btn:hover { border-color: var(--accent); color: var(--text); }
.btn.sm { height: 36px; padding: 0 12px; font-size: 13px; }
.btn.accent { border-color: var(--accent); color: var(--text); font-weight: 600; }
.btn.dashed { border-style: dashed; }
.btn.quiet { border-color: var(--line-2); }
.btn.solid { border: 0; background: var(--accent); color: var(--bg); font-weight: 600; }
.btn.big { justify-content: center; height: 44px; padding: 0 20px; border: 0; background: var(--accent); color: var(--bg); font: 600 15px var(--sans); }
.btn.big:hover, .btn.solid:hover, button.primary:hover, .btn.primary:hover { color: var(--bg); filter: brightness(1.08); }
.btn.big.ghost { border: 1px solid var(--line-2); background: transparent; color: var(--text); font-weight: 500; }
.btn.big.ghost:hover { color: var(--text); border-color: var(--accent); filter: none; }
.btn.big .k { font: 13px var(--mono); text-transform: none; opacity: .75; }
.btn.danger { color: var(--bad); border-color: #6a4039; }
.btn[disabled], .btn.big[disabled] { opacity: .45; cursor: not-allowed; }
.icon-btn { width: 44px; height: 44px; border: 1px solid var(--line-2); border-radius: 4px; background: transparent; color: var(--muted); cursor: pointer; font-size: 18px; }
.inline-form { display: inline; margin: 0; }
.goal-stands { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; margin: 0 0 16px; }
.linkish { background: none; border: 0; padding: 0; color: var(--accent); cursor: pointer; text-decoration: underline; font-size: 13px; }

/* combobox */
.combo-list { position: absolute; top: 48px; left: 0; right: 0; z-index: 10; background: var(--raise); border: 1px solid var(--line-2); border-radius: 4px; box-shadow: 0 12px 32px rgba(0,0,0,.45); padding: 4px; display: flex; flex-direction: column; }
.combo-list button { display: flex; justify-content: space-between; gap: 12px; align-items: center; min-height: 40px; padding: 0 10px; border: 0; border-radius: 3px; text-align: left; cursor: pointer; font-size: 14px; color: var(--text); background: transparent; }
.combo-list button[aria-selected=true] { background: var(--hover); box-shadow: inset 2px 0 0 var(--accent); }
.combo-list .tag { font: 12px var(--mono); color: var(--muted); }
.role { display: inline-flex; align-items: center; gap: 6px; }
.ri { display: inline-block; width: 14px; height: 14px; flex: none; background-color: currentColor; -webkit-mask: var(--ri) center / contain no-repeat; mask: var(--ri) center / contain no-repeat; }
.ri-tank { --ri: url(/media/roles/tank); }
.ri-damage { --ri: url(/media/roles/damage); }
.ri-support { --ri: url(/media/roles/support); }
.ri-open { color: var(--muted); }
.role .ri { width: 14px; height: 14px; flex: none; }
.role.tank .ri, .ri-tank { color: var(--tank); }
.role.damage .ri, .ri-damage { color: var(--bad); }
.role.support .ri, .ri-support { color: var(--good); }

/* chips */
.chips { display: flex; flex-wrap: wrap; gap: 6px; min-height: 32px; }
.chip { height: 32px; padding: 0 8px; border: 1px solid var(--line-2); border-radius: 4px; background: var(--raise); color: var(--text); cursor: pointer; display: inline-flex; align-items: center; gap: 6px; font-size: 14px; }
.chip .x { color: var(--muted); }
.ptag { font: 10px/1 var(--mono); padding: 3px 5px; border: 1px solid var(--line-2); border-radius: 2px; background: var(--bg); color: var(--muted); letter-spacing: .04em; }
.why { font: 600 12px/1.6 var(--sans); padding: 0 8px; border-radius: 3px; background: var(--accent-2-soft); color: var(--accent-2); }
.tag { display: inline-block; font: 600 12px/1.6 var(--sans); padding: 0 8px; border-radius: 3px; background: var(--raise); color: var(--muted); white-space: nowrap; }
.tag.accent { color: var(--accent); background: var(--accent-soft); }
.tag.good { color: var(--good); background: rgba(124,196,160,.12); }
.tag.bad { color: var(--bad); background: rgba(229,154,126,.12); }
.tag.late { color: var(--late); background: rgba(201,165,138,.12); }
.tag.info { color: var(--accent-2); background: var(--accent-2-soft); }
.tag.origin { max-width: 100%; white-space: normal; overflow-wrap: anywhere; }
.tag.origin a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
.tag.st { display: inline-flex; align-items: center; gap: 5px; }
.tag.st .gi { width: 13px; height: 13px; }
.tag.st .st-s { display: none; }

/* mood grid */
.mood { display: grid; grid-template-columns: auto auto; column-gap: 8px; row-gap: 6px; align-items: center; }
.mood .yax { display: flex; flex-direction: column; justify-content: space-between; height: 192px; font: 12px var(--sans); color: var(--muted); text-align: right; }
.mood .xax { display: flex; justify-content: space-between; width: 192px; font: 12px var(--sans); color: var(--muted); }
.mood .cells { display: grid; grid-template-columns: repeat(5, 36px); grid-template-rows: repeat(5, 36px); gap: 3px; }
.mood.lg .yax { height: 232px; } .mood.lg .xax { width: 232px; }
.mood.lg .cells { grid-template-columns: repeat(5, 44px); grid-template-rows: repeat(5, 44px); }
.mood .cells label { position: relative; border: 1px solid var(--line-2); border-radius: 3px; background: var(--raise); cursor: pointer; }
.mood .cells label.mid { background: var(--mid); }
.mood .cells label.was { border: 2px solid var(--accent); }
.mood .cells input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
.mood .cells label:has(input:checked) { background: var(--accent); border-color: var(--accent); }
details > summary { list-style: none; cursor: pointer; }
details > summary::-webkit-details-marker { display: none; }

/* review */
.marks { display: flex; flex-wrap: wrap; gap: 14px; font-size: 13px; color: var(--muted); }
.marks .ok { color: var(--accent); }
.goal-row { display: flex; flex-wrap: wrap; gap: 16px; align-items: center; justify-content: space-between; padding: 12px 0; border-top: 1px solid var(--line); }
.goal-row .what { flex: 1 1 260px; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ok-t { color: var(--accent); } .fail-t { color: var(--bad); }
.ratio { font: 20px var(--mono); min-width: 56px; text-align: right; color: var(--accent); }
.cue-row { display: flex; flex-direction: column; gap: 8px; padding: 12px 0; border-top: 1px solid var(--line); }
.cue-text { font-size: 15px; color: var(--text); }
.legend { font-size: 13px; color: var(--muted); } .legend b { color: var(--text); font-weight: 600; }
.ifgroups { display: flex; flex-direction: column; }
.ifgroup { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 8px 0; border-top: 1px solid var(--line); }
.ifgroup .t { flex: 0 0 96px; display: flex; flex-direction: column; gap: 1px; }
.ifgroup .t b { font: 600 13px var(--sans); color: var(--text); }
.ifgroup .t span { font-size: 11px; color: var(--muted); }
.chipsel { flex: 1 1 220px; display: flex; flex-wrap: wrap; gap: 6px; }
.chipsel label { position: relative; display: inline-flex; align-items: center; gap: 6px; height: 38px; padding: 0 14px; border-radius: 3px; font-size: 14px; font-weight: 600; color: var(--muted); cursor: pointer; border: 1px solid var(--line-2); }
.chipsel input { position: absolute; opacity: 0; pointer-events: none; }
.chipsel label:has(input:checked) { background: var(--accent-2-soft); border-color: var(--accent-2); color: var(--text); }
.builder { display: flex; flex-direction: column; gap: 10px; padding: 16px; background: var(--panel); border-radius: 6px; }
/* Game page cue list: one line per cue, the grade mark in a fixed
   column on the left. Lessons share the list, marked in cue blue. */
.cue-list { list-style: none; margin: 0; padding: 0; }
.cl-body > :first-child { margin-top: 6px; } .cl-body img { max-width: 100%; height: auto; } .cl-body pre, .cl-body code { font-family: var(--mono, monospace); } .cl-body pre { overflow-x: auto; }
.cl-row { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: 12px; align-items: baseline; padding: 7px 0; border-top: 1px solid var(--line); }
.panel-h + .cue-list > .cl-row:first-child { border-top: 0; }
.cl-mark { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; font-weight: 600; color: var(--muted); white-space: nowrap; }
.cl-mark .gi { width: 14px; height: 14px; position: relative; top: 2px; }
.cl-main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.cl-text { font-size: 15px; color: var(--text); text-decoration: none; }
.cl-text:hover { text-decoration: underline; }
.cl-row.gr-missed .cl-mark { color: var(--bad); } .cl-row.gr-late .cl-mark { color: var(--late); } .cl-row.gr-automatic .cl-mark { color: var(--good); }
.cl-row.gr-not_seen .cl-mark, .cl-row.gr-not_seen .cl-text { color: var(--faint); }
.cl-row.cl-new .cl-mark { color: var(--accent-2); }
.cl-row.cl-owed .cl-mark { color: var(--bad); }
.cl-main .lesson-note { display: inline-flex; align-items: center; gap: 4px; }
.cl-main .lesson-note .gi { width: 12px; height: 12px; color: inherit; }
@media (max-width: 640px) { .cl-row { grid-template-columns: 22px minmax(0, 1fr); gap: 8px; } .cl-mark { font-size: 0; gap: 0; } .cl-mark .gi { width: 16px; height: 16px; } .cl-row.cl-owed .cl-mark { font-size: 11px; } }
.row > span > .stack { vertical-align: bottom; }
/* Game page: the map name and mode on the banner art, bottom left, over
   a shade so they read on any map. */
.map-banner { position: relative; }
.map-banner .mb-title { position: absolute; inset: auto 0 0 0; display: flex; align-items: baseline; gap: 12px; padding: 40px 18px 12px; background: linear-gradient(to top, rgba(10, 13, 18, 0.85), rgba(10, 13, 18, 0)); }
.map-banner h1 { margin: 0; color: #fff; text-shadow: 0 1px 3px rgba(0, 0, 0, 0.5); }
.mb-mode { font: 500 15px var(--sans); color: rgba(255, 255, 255, 0.82); white-space: nowrap; }
@media (max-width: 640px) { .map-banner h1 { font-size: 30px; } .map-banner .mb-title { padding: 28px 14px 10px; } }
/* Replay row on the game page: the code, then a short icon warning. */
.rp-dd { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; }
.rp-warn { display: inline-flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 600; }
.rp-warn .gi { width: 14px; height: 14px; }
.rp-warn.late { color: var(--late); } .rp-warn.bad { color: var(--bad); } .rp-warn.muted { color: var(--muted); font-weight: 400; }
/* With / Against on the game page: portraits only. */
.facelist { display: flex; flex-wrap: wrap; gap: 6px; }
.facelist .face { display: inline-flex; }
.lessons { display: flex; flex-direction: column; background: var(--panel); border-radius: 8px; }
.lessons > .lesson-now { background: none; border-radius: 0; }
.lessons > .lesson-now + .lesson-now { border-top: 1px solid var(--line); }
.lesson-now { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 14px 16px; background: var(--panel); border-radius: 6px; }
.was { font-size: 13px; color: var(--muted); text-decoration: line-through; }
.pick { display: flex; flex-direction: column; gap: 6px; }
.pick label { display: flex; flex-direction: column; gap: 2px; padding: 10px 12px; border: 1px solid var(--line-2); border-radius: 4px; background: var(--bg); cursor: pointer; font-size: 14px; }
.pick label:has(input:checked) { border-color: var(--accent-2); background: var(--accent-2-soft); }
.pick input { position: absolute; opacity: 0; }
.lesson .when-new, .lesson .when-sharpen { display: none; }
.lesson:has(input[name=lesson_mode][value=new]:checked) .when-new { display: flex; }
.lesson:has(input[name=lesson_mode][value=sharpen]:checked) .when-sharpen { display: flex; }
.finish { position: sticky; bottom: 0; z-index: 5; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 12px 0; background: var(--bg); border-top: 1px solid var(--line); }
html:has(.finish) { scroll-padding-bottom: 110px; }
.if-d { flex: 1; min-width: 0; }
.if-d > summary { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-height: 40px; cursor: pointer; list-style: none; font-weight: 600; font-size: 14px; }
.if-d > summary::-webkit-details-marker { display: none; }
.if-d[open] > summary .btn { display: none; }
.if-d[open] > summary { min-height: 0; margin-bottom: 8px; color: var(--muted); }

/* tables (history pages) */
table { width: 100%; border-collapse: collapse; background: var(--panel); border-radius: 8px; overflow: hidden; }
th { text-align: left; font: 600 11px var(--sans); letter-spacing: .06em; text-transform: uppercase; color: var(--faint); padding: 10px 12px; border-bottom: 1px solid var(--line); font-weight: 400; }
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
.tabs { align-self: flex-start; display: inline-flex; flex-wrap: wrap; background: var(--bg); border: 1px solid var(--line-2); border-radius: 4px; padding: 3px; gap: 2px; }
.tabs a { display: inline-flex; align-items: center; height: 34px; padding: 0 12px; border-radius: 3px; font-size: 13px; font-weight: 600; color: var(--muted); text-decoration: none; }
.tabs a.on { background: var(--hover); color: var(--text); box-shadow: inset 0 -2px 0 var(--accent); }
.ref-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px 16px; flex-wrap: wrap; }
.ref-bar .sub { flex: 1 1 360px; max-width: 70ch; }
.ref-acts { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-left: auto; }
.tscroll { overflow-x: auto; }
.bld-form .panel { overflow-x: auto; }
table.idx { table-layout: fixed; }
table.idx th:nth-child(n+2), table.idx td:nth-child(n+2) { width: 130px; }
table.idx th:nth-child(4), table.idx td:nth-child(4) { width: 90px; }
table.idx tr.grp th { padding-top: 18px; font-size: 14px; letter-spacing: 0; text-transform: none; color: var(--text); font-weight: 600; text-align: left; }
.ref-acts form { display: contents; }
.tabs a:hover { color: var(--text); }
/* Cue filters: a quiet "Filters" line until opened. */
.cfilter { margin: 10px 0 4px; }
.cf-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.cf-btn { display: inline-flex; align-items: center; gap: 8px; height: 34px; padding: 0 12px; border: 1px solid var(--line-2); border-radius: 4px; font-size: 13px; font-weight: 600; color: var(--muted); cursor: pointer; }
.cf-btn::after { content: "▾"; font-size: 11px; }
#cf-toggle:checked ~ .cf-row .cf-btn::after { content: "▴"; }
#cf-toggle:focus-visible ~ .cf-row .cf-btn { outline: 2px solid var(--accent); outline-offset: 2px; }
.cf-panel { display: none; }
#cf-toggle:checked ~ .cf-panel { display: block; }
.cfilter .cf-n { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px; background: var(--accent); color: var(--bg); font-size: 11px; line-height: 18px; text-align: center; }
.cfilter .cf-panel { margin-top: 10px; padding: 12px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); }
.cf-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px 14px; align-items: end; }
.cf-grid label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--muted); }
.cf-grid label.check { flex-direction: row; align-items: center; gap: 8px; font-size: 14px; height: 38px; }
.cf-grid select, .cf-grid input[type=search] { height: 38px; padding: 0 10px; border: 1px solid var(--line-2); border-radius: 4px; background: var(--bg); color: var(--text); color-scheme: dark; font: 600 13px var(--sans); }
.cf-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; margin-top: 12px; }
@media (max-width: 600px) { .tabs.fit { flex-wrap: nowrap; max-width: 100%; overflow-x: auto; white-space: nowrap; scrollbar-width: none; } .tabs.fit a { padding: 0 8px; font-size: 12.5px; } }
dl.kv { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; margin: 0; font-size: 14px; }
dl.kv dt { font: 600 13px var(--sans); color: var(--faint); }
dl.kv dd { margin: 0; }
.grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; }
.note { white-space: pre-wrap; color: var(--muted); }
form.stack { display: flex; flex-direction: column; gap: 14px; max-width: 760px; }
.login { max-width: 380px; margin: 12vh auto 0; }
.signin { display: flex; flex-wrap: wrap; gap: 32px 72px; align-items: flex-start; padding-top: 32px; }
.signin-text { flex: 1 1 360px; display: flex; flex-direction: column; gap: 16px; }
.signin-text h1 { font-size: 44px; }
.sub.lg { font-size: 17px; max-width: 520px; }
.signin-aside { font-size: 14px; color: var(--muted); }
.signin-aside p { margin: 0; }
.signin-form { flex: 0 1 420px; }
.signin-fields { display: flex; flex-direction: column; gap: 16px; }
.signin-fields .row { flex-wrap: nowrap; gap: 6px; }
.signin.auth { flex-direction: column; flex-wrap: nowrap; align-items: stretch; gap: 16px; max-width: 420px; margin: 0 auto; padding-top: 16px; }
.auth .signin-text { flex: none; gap: 12px; }
.auth .signin-text h1 { font-size: 32px; }
.auth .signin-form { flex: none; }
.auth .signin-fields { gap: 12px; }
.auth .signin-form .small { margin: 0; }
.signin-fields .small { margin: 0; font-weight: 400; }
.ask-results { display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
.js .ask-results .if-tracked { display: none; }
.js .ask-results:has(input[name=track_results][value="1"]:checked) .if-tracked { display: block; }
.first-notes { display: flex; flex-direction: column; gap: 10px; padding-bottom: 16px; margin-bottom: 16px; border-bottom: 1px solid var(--line); font-size: 14px; color: var(--muted); }
.first-notes h2 { font-size: 15px; }
.first-notes p { margin: 0; }
.first-notes b { color: var(--text); font-weight: 600; }
.first-run { display: flex; flex-wrap: wrap; gap: 32px 56px; align-items: flex-start; padding: 24px 0 40px; }
.fr-main { flex: 1 1 520px; min-width: 0; display: flex; flex-direction: column; gap: 14px; }
.first-run .hero-card { flex: 0 1 400px; }
.fr-steps { list-style: none; margin: 0 0 12px; padding: 0; border-top: 1px solid var(--line); }
.fr-step { display: flex; gap: 16px; align-items: flex-start; padding: 16px 0; border-bottom: 1px solid var(--line); }
.fr-mark { width: 22px; height: 22px; flex: none; box-sizing: border-box; border: 2px solid var(--line-2); border-radius: 50%; display: grid; place-items: center; color: var(--good); }
.fr-step.now .fr-mark { border-color: var(--accent); }
.fr-step.done .fr-mark { border: 0; }
.fr-mark .gi { width: 20px; height: 20px; }
.fr-body { display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
.fr-body b { font: 600 16px var(--sans); }
.fr-step.done b, .fr-step:not(.now):not(.done) b { color: var(--muted); }
.fr-body .small { color: var(--muted); }
.fr-step.done .small, .fr-step:not(.now):not(.done) .small { color: var(--faint); }
.fr-counts { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 24px; }
.fr-counts a { display: flex; flex-direction: column; gap: 4px; text-decoration: none; color: var(--text); }
.fr-counts .num { font: 500 24px var(--mono); }
.fr-counts .num.goal { color: var(--accent); } .fr-counts .num.cue { color: var(--accent-2); }
.start { display: flex; flex-direction: column; gap: 20px; }
.start-cols { display: flex; flex-wrap: wrap; gap: 32px 48px; align-items: flex-start; }
.start-form { flex: 1 1 480px; min-width: 0; display: flex; flex-direction: column; gap: 14px; }
.start-form label { display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: var(--muted); }
.start-form .grow { flex: 1; min-width: 0; }
.start-form .btn.big { align-self: flex-start; }
.start-form textarea { min-height: 64px; }
.start-examples { flex: 0 1 380px; display: flex; flex-direction: column; gap: 10px; }
.start-ex { display: flex; flex-direction: column; gap: 4px; padding: 14px 16px; border-radius: 6px; background: var(--panel); color: var(--text); text-decoration: none; }
.start-ex:hover { background: var(--raise); }
.start-ex.on { background: var(--raise); box-shadow: inset 0 -2px 0 var(--accent); }
.start-ex .small:first-child { display: inline-flex; align-items: center; gap: 6px; }
.loop { flex: 1 1 520px; min-width: 0; display: flex; flex-direction: column; gap: 20px; }
.loop-rows { border-top: 1px solid var(--line); }
.loop-row { display: grid; grid-template-columns: 100px minmax(0, 1fr); gap: 16px; padding: 16px 0; border-bottom: 1px solid var(--line); }
.loop-k { font: 600 14px var(--sans); } .loop-k.goal { color: var(--accent); } .loop-k.cue { color: var(--accent-2); }
.loop-v { display: flex; flex-direction: column; gap: 6px; }
.loop-v b { font: 600 16px var(--sans); }
.loop + .first-notes { flex: 0 1 340px; border-bottom: 0; }
.code-input { font: 500 26px var(--mono); letter-spacing: .3em; height: 56px; }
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
.cue-demo { display: flex; gap: 14px; align-items: baseline; font-size: 16px; }
.cue-demo .k { flex: 0 0 44px; font: 600 13px var(--sans); color: var(--accent-2); }
.grid3 { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 14px; }
/* home: lots of air, one idea per section, few boxes. Amber marks goals and
   actions; the secondary blue marks cues, steps and links into the method. */
.home-hero { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(300px, 1fr); gap: 48px; align-items: center; padding: 56px 0 40px; }
.home-hero .hero { padding: 0; gap: 20px; }
@media (max-width: 900px) { .home-hero { grid-template-columns: 1fr; gap: 32px; padding-top: 40px; } }
.home-hero h1.display { font-family: var(--display); font-weight: 600; text-transform: none; letter-spacing: -.01em; line-height: 1.02; font-size: clamp(44px, 7vw, 76px); }
.home-hero h1 .alt { color: var(--accent-2); }
.home-hero h1.dict { font-size: clamp(40px, 6vw, 64px); }
.home-hero h1 .pron { font: 400 clamp(16px, 2vw, 20px) var(--sans); color: var(--muted); letter-spacing: 0; margin-left: 10px; }
.dict-def { margin: 0; font-size: 22px; line-height: 1.5; color: var(--text); max-width: 560px; }
.dict-def i { color: var(--muted); margin-right: 6px; }
.home-hero .lede { font-size: 19px; line-height: 1.65; color: #C3C9D1; }
.home-sec { display: flex; flex-direction: column; gap: 20px; padding: 48px 0 8px; border-top: 1px solid var(--line); scroll-margin-top: 16px; }
h2.home-h { font-size: 24px; }
.home-note { margin: 0; max-width: 680px; font-size: 16px; line-height: 1.7; color: var(--muted); }
.home-note b { color: var(--accent-2); font-weight: 600; }
.steps { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 36px; }
.step { display: flex; flex-direction: column; gap: 8px; }
.step-k { font: 600 14px var(--sans); color: var(--accent-2); }
.step-k i { font: 600 28px/1 var(--display); font-style: normal; color: var(--faint); display: block; margin-bottom: 10px; }
.step h3 { margin: 0; font: 600 20px var(--sans); color: var(--text); }
.step p { margin: 0; font-size: 15px; line-height: 1.65; color: var(--muted); }
.pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 20px; }
.pair-card { display: grid; grid-template-rows: subgrid; grid-row: span 3; gap: 12px; align-content: start; }
.pair-card h3 { margin: 0; font: 600 22px var(--display); color: var(--accent); }
.pair-card.cue h3 { color: var(--accent-2); }
.pair-card .demo { display: flex; flex-direction: column; gap: 10px; padding: 16px 20px; background: var(--panel); border-radius: 8px; }
.pair-card p { margin: 0 0 6px; font-size: 15px; line-height: 1.65; color: var(--muted); }
/* goals: one look everywhere (src/pages/goal-bits.js), the home page
   example's design. The panel is the card; .hero-card only places it. */
.goal-panel { display: flex; flex-direction: column; gap: 12px; padding: 8px 20px 4px; border-radius: 8px; background: var(--panel); }
.gp-h { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding-top: 12px; }
.gp-h h2 { margin: 0; }
.gp-empty { margin: 0 0 12px; }
.gp-goals { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(300px, 100%), 1fr)); column-gap: 32px; }
.goal-item { display: flex; gap: 14px; align-items: flex-start; padding: 14px 0; border-top: 1px solid var(--line); min-width: 0; }
.goal-item[hidden] { display: none; }
.goal-item > div { display: flex; flex-direction: column; gap: 6px; flex: 1; min-width: 0; }
.goal-item > .portrait { width: 40px; height: 40px; border-radius: 5px; margin-top: 2px; }
.gi-k { font: 600 13px var(--sans); color: var(--accent); }
.gi-t { font-size: 15px; font-weight: 600; line-height: 1.4; color: var(--text); text-decoration: none; }
a.gi-t:hover { color: var(--accent); }
.goal-item .meter { max-width: 260px; }
.six-goal { padding-bottom: 4px; }
.six-mo form { display: none; }
.six-mo .pa-top { grid-template-columns: minmax(0, 1fr); }
.six-mo .pa-body { grid-template-columns: minmax(0, 1fr); }
.six-mo .pa-focus .pace-chart { max-width: 100%; }
.six-sec { display: flex; flex-direction: column; gap: 8px; padding: 12px 0 14px; border-top: 1px solid var(--line); }
.six-cues { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.six-cues li { display: flex; justify-content: space-between; align-items: center; gap: 12px; font-size: 14px; line-height: 1.5; }
.six-g { display: flex; align-items: center; gap: 8px; flex: none; }
.gp-foot { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 8px 20px; padding: 12px 0; border-top: 1px solid var(--line); }
.gp-foot p { margin: 0; }
.hd .goal-item { padding: 0; border: 0; }
.rg-demo .rg-body { grid-template-columns: minmax(0, 1fr); }
.rg-demo .rg-score { flex-direction: row; flex-wrap: wrap; align-items: center; min-width: 0; gap: 8px 12px; }
.rg-demo .cue-row { padding: 0; border: 0; }
.rg-demo .grades-seg { pointer-events: none; flex-wrap: wrap; }
/* home: the small example under each step */
.steps { align-items: stretch; }
.step .hd { margin-top: auto; }
.hd { display: flex; flex-direction: column; gap: 8px; padding: 14px 16px; background: var(--panel); border-radius: 8px; font-size: 14px; }
.portrait.any-sq::before { content: none; }
.portrait.any-sq { display: inline-grid; grid-template-columns: 1fr 1fr; place-items: center; padding: 5px; gap: 1px; }
.portrait.any-sq.sm { padding: 2px; gap: 0; }
.portrait.any-sq.sm .ri { width: 8px; height: 8px; }
.portrait.any-sq .ri { width: 12px; height: 12px; }
.portrait.any-sq .ri:last-child { grid-column: 1 / -1; }
.cue-ex { font-size: 15px; line-height: 1.6; }
.pair-card .demo .goal-item { padding: 0; border: 0; }
.pair.social { align-items: start; }
.pair.social .pair-card { display: flex; flex-direction: column; grid-row: auto; }
.pair-card .demo .tag.origin { align-self: flex-start; }
/* home: the deliberate-to-automatic ladder, marked by the grade icons */
.ladder { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 28px; max-width: 920px; }
.ladder li { display: flex; flex-direction: column; gap: 8px; }
.ladder h3 { margin: 0; font: 600 18px var(--sans); color: var(--text); }
.ladder p { margin: 0; font-size: 15px; line-height: 1.65; color: var(--muted); }
.topics { display: flex; flex-wrap: wrap; gap: 10px; }
.topics { gap: 8px 24px; }
.topics a { color: var(--accent-2); font-weight: 600; font-size: 15px; text-decoration: underline; text-decoration-color: var(--accent-2-line); text-underline-offset: 4px; }
.topics a:hover { color: var(--text); text-decoration-color: var(--text); }
.method { display: flex; flex-wrap: wrap; gap: 40px; align-items: flex-start; }
.toc { flex: 0 1 240px; position: sticky; top: 20px; display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
.toc .eyebrow { margin-bottom: 8px; }
.toc a { display: flex; gap: 10px; align-items: baseline; padding: 6px 0; color: var(--muted); text-decoration: none; border-bottom: 1px solid var(--line); }
.toc a:hover { color: var(--accent); }
.prose { flex: 1 1 560px; min-width: 0; max-width: 760px; display: flex; flex-direction: column; gap: 8px; }
.prose p { margin: 0 0 12px; line-height: 1.7; color: #CBD0D6; }
.prose p.lede { color: var(--muted); }
.prose h3 { margin: 10px 0 6px; font: 600 15px var(--sans); color: var(--text); }
.prose b { color: var(--text); font-weight: 600; }
.msec { padding: 28px 0 12px; border-top: 1px solid var(--line); scroll-margin-top: 16px; display: flex; flex-direction: column; }
.msec > .panel-h { margin-bottom: 12px; }
.msec h2 { font-size: 22px; }
a.cite { color: var(--text); text-decoration: underline; text-decoration-color: var(--accent); text-underline-offset: 3px; }
a.cite:hover { color: var(--accent); }
.srcs summary { color: var(--faint); padding: 4px 0; }
.srcs summary:hover { color: var(--accent); }
.refs { margin: 8px 0 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; font-size: 13px; line-height: 1.55; color: var(--muted); }
.refs a { font: 12px var(--mono); }
@media (max-width: 860px) { .toc { position: static; flex-basis: 100%; } }
.foot { margin-top: 40px; padding: 16px 0 8px; border-top: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 10px 28px; align-items: center; justify-content: space-between; font: 13px var(--sans); color: var(--muted); }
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
/* Account chip (signed in): icon + name link to the profile, caret opens the
   gear menu. Underlined like a nav tab while on the profile pages. */
.me-pic { width: 26px; height: 26px; border-radius: 4px; background: var(--raise); border: 1px solid var(--line-2); display: grid; place-items: center; overflow: hidden; flex: none; font: 600 13px var(--display); color: var(--accent); }
.me-pic img { width: 100%; height: 100%; object-fit: cover; }
.topnav a.notif-link { position: relative; display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; }
.topnav a.notif-link svg { width: 18px; height: 18px; }
.topnav a.notif-link b { position: absolute; top: 0; right: -2px; min-width: 15px; padding: 0 4px; border-radius: 8px; background: var(--accent); color: var(--bg); font: 600 10px/15px var(--sans); text-align: center; }
.notes { display: flex; flex-direction: column; border-top: 1px solid var(--line); }
.note-row { text-decoration: none; display: flex; justify-content: space-between; gap: 16px; padding: 14px 0 14px 12px; border-bottom: 1px solid var(--line); color: var(--text); border-left: 2px solid transparent; }
.note-row.new { border-left-color: var(--accent); }
.note-row:hover { background: var(--panel); }
.note-row > span:last-child { white-space: nowrap; }
.me-chip { display: flex; align-items: center; height: 36px; border: 1px solid transparent; border-radius: 4px; }
.me-chip:hover, .me-chip:has(details[open]) { border-color: var(--line-2); }
.topnav .me-chip .me-link { display: flex; align-items: center; gap: 8px; height: 100%; padding: 0 4px 0 5px; color: var(--text); font: 600 14px var(--sans); }
.me-chip.on .me-link { box-shadow: inset 0 -2px 0 var(--accent); }
.me-name { max-width: 14ch; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.me-chip .gear summary { width: 24px; height: 34px; border: 0; }
.me-chip .gear summary svg { width: 12px; height: 12px; }
.me-chip.set .gear summary { color: var(--accent); }
.gear .menu .me-who { display: flex; flex-direction: column; gap: 2px; padding: 6px 10px 8px; margin-bottom: 4px; border-bottom: 1px solid var(--line); font: 13px var(--sans); }
.gear .menu .me-who b { font-weight: 600; color: var(--text); }
.gear .menu .me-who span { color: var(--faint); font-size: 12px; }
@media (max-width: 560px) { .me-name { display: none; } }
/* Phone header, signed in: one row. Mark only, "+" for Quick log, no name beside the chip. */
@media (max-width: 560px) {
  .topbar:has(.me-chip) { flex-wrap: nowrap; gap: 10px; }
  .topbar:has(.me-chip) .brand span[aria-hidden] { display: none; }
  .topbar:has(.me-chip) .brand .mark { width: 22px; height: 22px; margin: 0; transform: none; }
  .topbar:has(.me-chip) .topnav { flex-wrap: nowrap; gap: 0 12px; flex: 1; justify-content: flex-end; min-width: 0; }
  .topnav .qlog .q-l { display: none; }
  .topnav .qlog { width: 32px; padding: 0; justify-content: center; font-size: 18px; }
}
.crumb a { color: inherit; text-decoration: none; } .crumb a:hover { color: var(--text); }

/* Profile banner: namecard behind, player icon, BattleTag, @username,
   ranks by format, banner goal. */
.ident { position: relative; border-radius: 8px; overflow: hidden; background: var(--panel); }
.namecard { height: 132px; position: relative; background: var(--mid); }
.namecard img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.namecard::after { content: ""; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(26,32,41,0) 40%, var(--panel)); }
.ident-row { display: flex; flex-wrap: wrap; gap: 12px 20px; align-items: flex-end; justify-content: space-between; padding: 0 20px 18px; margin-top: -44px; position: relative; }
.ident-me { display: flex; gap: 16px; align-items: flex-end; }
.ident-name { display: flex; flex-direction: column; gap: 4px; padding-bottom: 2px; }
.pic { width: 96px; height: 96px; border-radius: 8px; border: 3px solid var(--panel); background: var(--raise); display: grid; place-items: center; flex: none; overflow: hidden; box-shadow: 0 6px 18px rgba(0,0,0,.4); font: 600 40px var(--display); color: var(--accent); }
.pic img { width: 100%; height: 100%; object-fit: cover; }
.pic.sm { width: 44px; height: 44px; border-width: 1px; border-radius: 4px; box-shadow: none; font-size: 20px; }
.ident h1 { line-height: 1; }
.tagno { font: 500 16px var(--mono); color: var(--faint); letter-spacing: 0; margin-left: 4px; text-transform: none; }
.handle { font: 13px var(--mono); color: var(--muted); }
.handle .tw { color: var(--muted); text-decoration: none; border-bottom: 1px dotted var(--line-2); } .handle .tw:hover { color: var(--accent); }
.badges { list-style: none; margin: 2px 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
.bdg { display: inline-flex; align-items: center; gap: 5px; height: 22px; padding: 0 8px 0 6px; border-radius: 4px; background: var(--raise); font: 600 12px var(--sans); color: var(--text); cursor: default; }
.bdg .bi { width: 14px; height: 14px; flex: none; }
.bdg-admin .bi { color: var(--accent); } .bdg-pilot .bi { color: var(--good); } .bdg-supporter .bi { color: var(--bad); }
.aim-note { margin: 0; max-width: 300px; font-size: 12px; color: var(--faint); text-align: right; }
.aimcol { display: flex; flex-direction: column; gap: 10px; align-items: flex-end; }
.ranks { display: flex; flex-direction: column; gap: 5px; align-items: flex-end; }
.rkrow { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; justify-content: flex-end; }
.rkfmt { font: 600 12px var(--sans); color: var(--faint); min-width: 90px; text-align: right; }
/* Rank chip: role icon, emblem and text share one 16px line box. */
.rk { font: 600 13px/1 var(--sans); color: var(--text); height: 26px; padding: 0 9px; gap: 6px; border-radius: 3px; background: rgba(18,22,28,.7); white-space: nowrap; }
.rk .ri { width: 14px; height: 14px; }
.rk-emblem { width: 18px; height: 18px; object-fit: contain; flex: none; }
.rk-text { display: inline-flex; align-items: center; gap: 4px; }
.rk-badge { height: 20px; width: auto; flex: none; }
.aim { display: flex; flex-direction: column; gap: 2px; align-items: flex-end; text-align: right; max-width: 340px; }
.aim-t { font: 600 20px/1.2 var(--display); color: var(--text); overflow-wrap: anywhere; }
@media (max-width: 600px) { .aimcol, .ranks, .aim { align-items: flex-start; text-align: left; } .aim-note { text-align: left; } .rkrow { justify-content: flex-start; flex-wrap: nowrap; } .rkfmt { text-align: left; min-width: 0; } .rk-div { display: none; } }

/* Profile tabs. A badge only when the tab needs the player. */
.psec { display: flex; flex-direction: column; gap: 14px; }
.pn-row { display: flex; gap: 16px; align-items: stretch; }
.pn-goal { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 16px; }
.namecard.none { height: 64px; }
.ident .own-links { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; justify-content: space-between; margin: 0; padding: 10px 20px; border-top: 1px solid var(--line); font-size: 13px; }
.own-links .ol-btns { display: flex; flex-wrap: wrap; gap: 8px; }
.cal { flex: none; width: 292px; box-sizing: border-box; padding: 16px 18px; background: var(--panel); border-radius: 8px; }
.cal h3 { margin: 0; font-size: 14px; font-weight: 600; }
.cal-sub { margin: 2px 0 10px; font-size: 12px; color: var(--faint); }
.cal-g { display: grid; grid-template-columns: repeat(7, 1fr); gap: 3px; }
.cal-h { font-size: 10px; color: var(--faint); text-align: center; }
.cal-c { position: relative; aspect-ratio: 1; padding: 3px 4px; box-sizing: border-box; border-radius: 4px; background: var(--raise); font-size: 10px; color: var(--faint); }
.cal-c.off { background: none; }
.cal-c.today { outline: 1.5px solid var(--text); outline-offset: -1.5px; }
.cal-c.l1 { background: #5a4220; color: #e6d3b5; }
.cal-c.l2 { background: #935f1f; color: #e6d3b5; }
.cal-c.l3 { background: #d58a2c; color: #2a1c08; }
.cal-c.l4 { background: #f5a640; color: #2a1c08; }
.cal-bar { position: absolute; left: 3px; right: 3px; bottom: 3px; height: 3px; border-radius: 2px; background: rgba(15, 20, 28, 0.4); }
.cal-bar b { display: block; height: 100%; border-radius: 2px; background: #e6e9ee; }
.cal-c.l3 .cal-bar b, .cal-c.l4 .cal-bar b { background: #1a1206; }
.cal-short { display: none; }
@media (max-width: 760px) { .cal-long { display: none; } .cal-short { display: block; } }
.cal-key { margin: 8px 0 0; font-size: 11px; color: var(--faint); }
@media (max-width: 760px) { .pn-row { flex-direction: column; } .cal { width: 100%; } }
.statline { font: 13px var(--sans); color: var(--faint); }
/* Profile summary: filter, range/breakdown tables, last 10 games. */
/* Profile filter bar and mode colouring (Hayden, 2026-12-14): the same hues as the game tables. */
.panel-h .pf-bar { margin-left: auto; gap: 6px 10px; }
.panel-h .pf-bar .pf-t { display: none; }
.js .pf-bar .btn { display: none; } /* selects apply on change (data-autosubmit); the button is the no-JS fallback */
@media (max-width: 760px) { .panel-h .pf-bar { margin-left: 0; width: 100%; } }
.pf-bar { display: flex; gap: 8px 14px; align-items: center; flex-wrap: wrap; margin: 0; font-size: 13px; color: var(--muted); }
.pf-bar .pf-t { font-weight: 600; color: var(--text); }
.pf-bar select { height: 30px; padding: 0 8px; background: var(--bg); border: 1px solid var(--line-2); border-radius: 4px; color: var(--text); font: 13px var(--sans); }
.strip-h { margin: 0 0 8px; font-size: 14px; font-weight: 600; }
.m-comp { --mc: #F0766B; } .m-qp { --mc: #5FB4F0; } .m-stadium { --mc: #B48CF0; }
.m-comp .st b, .m-qp .st b, .m-stadium .st b { color: var(--mc); }
.cal-comp .cal-c.l1 { background: #5c2a26; color: #f3d2ce; } .cal-comp .cal-c.l2 { background: #9b3f38; color: #f3d2ce; } .cal-comp .cal-c.l3 { background: #E5554B; color: #2a0f0d; } .cal-comp .cal-c.l4 { background: #F68B82; color: #2a0f0d; }
.cal-qp .cal-c.l1 { background: #24465e; color: #d2e6f5; } .cal-qp .cal-c.l2 { background: #34779f; color: #d2e6f5; } .cal-qp .cal-c.l3 { background: #4DA6E8; color: #0b1c29; } .cal-qp .cal-c.l4 { background: #8BCBF7; color: #0b1c29; }
.cal-stadium .cal-c.l1 { background: #3f3260; color: #e4d8f8; } .cal-stadium .cal-c.l2 { background: #6a53a3; color: #e4d8f8; } .cal-stadium .cal-c.l3 { background: #A07CE8; color: #1a1030; } .cal-stadium .cal-c.l4 { background: #C8AEF7; color: #1a1030; }
.sum-strip { display: flex; flex-direction: column; gap: 10px; flex: 1; }
.st-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
.st { background: var(--raise); border-radius: 6px; padding: 8px 12px; display: flex; flex-direction: column; }
.st b { font: 600 22px/1.1 var(--sans); font-variant-numeric: tabular-nums; }
.st span { font-size: 11px; color: var(--faint); margin-top: 2px; }
.mixsec { display: flex; flex-wrap: wrap; gap: 10px 0; }
.mixc { display: flex; flex-direction: column; gap: 5px; padding: 0 14px; border-left: 1px solid var(--line-2); flex: 1 1 auto; min-width: 0; }
.mixc:first-child { padding-left: 0; border-left: 0; flex-basis: 100%; }
.mixc:nth-child(2) { padding-left: 0; border-left: 0; }
.mixc:last-child { padding-right: 0; }
.mixc .st-k { width: auto; }
.mixgrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(136px, 1fr)); gap: 6px; }
.mixc:not(.heroes) .mixgrid { grid-template-columns: 1fr; }
.mg { display: flex; align-items: center; gap: 6px; background: var(--raise); border-radius: 4px; padding: 3px 8px 3px 4px; font-size: 13px; min-width: 0; }
.mg.alt { padding-left: 8px; }
.mg em { font-style: normal; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mg b { font-weight: 600; font-variant-numeric: tabular-nums; }
.mg .ri { width: 13px; height: 13px; }
.st-k { width: 52px; font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: var(--faint); }
.pl { display: inline-flex; align-items: center; gap: 5px; background: var(--raise); border-radius: 4px; padding: 3px 8px; }
.pl b { font-weight: 600; font-variant-numeric: tabular-nums; }
.pl .ri { width: 13px; height: 13px; }
.sep { width: 1px; height: 16px; background: var(--line-2); margin: 0 4px; }
.sum-strip .card-sub { margin: 0; }
.card { box-sizing: border-box; padding: 14px 16px; background: var(--panel); border-radius: 8px; min-width: 0; }
.card h3 { margin: 0; font-size: 14px; font-weight: 600; }
.card-sub { margin: 2px 0 8px; font-size: 12px; color: var(--faint); }
.mix { display: flex; flex-direction: column; gap: 3px; font-size: 13px; }
.mix hr { border: 0; border-top: 1px solid var(--line); margin: 4px 0; width: 100%; }
.mix .role .ri { width: 13px; height: 13px; }
.hero-mark { display: inline-flex; align-items: center; gap: 6px; }
table.l10 td { padding: 5px 10px; vertical-align: middle; line-height: 1.3; font-size: 13px; }
table.l10 .banner { width: 168px; height: 44px; }
table.l10 .banner > div { padding: 0 10px; }
table.l10 .banner b { font-size: 13px; }
table.l10 .banner span { font-size: 11px; }
table.l10 tbody { border-top: 1px solid var(--line); }
table.l10 td.when, table.l10 td.map, table.l10 td.lp { vertical-align: top; }
table.l10 td.map { width: 1%; white-space: nowrap; }
table.l10 td.lh { width: 1%; white-space: nowrap; }
table.l10 .gt { color: var(--accent); font-weight: 500; }
table.l10 td.ln, table.l10 td.lp { width: 27%; }
table.l10 td.lg { min-width: 220px; }
table.l10 td.ln { color: var(--muted); }
table.l10 .pd + .pd { margin-top: 6px; }
/* Hover marks the whole game: every hero row plus the spanning Map and Play differently cells (a tr:hover only paints its own row). */
table.l10 tbody tr:hover { background: none; }
table.l10 tbody:hover td:not(.when) { background: var(--mid); }
table.l10 .pd a { color: var(--text); text-decoration: none; }
@media (max-width: 760px) { table.l10 { display: block; overflow-x: auto; } }
.bar { display: flex; flex-wrap: wrap; gap: 10px 16px; align-items: center; justify-content: space-between; }

/* Coaching: invite links, the consent page, coach rows in Settings. */
.inv-link { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.inv-link .inp { flex: 0 1 520px; min-width: 0; }
.coach-card { display: flex; gap: 14px; align-items: center; }
.coach-card .who { display: flex; flex-direction: column; gap: 3px; }
.coach-card b { font: 600 20px var(--display); }
.sees { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.sees li { display: flex; gap: 10px; padding: 9px 0; border-top: 1px solid var(--line); font-size: 14px; }
.sees li:first-child { border-top: 0; }
.sees .k { width: 18px; flex: none; color: var(--good); font-weight: 600; }
.lbl-h { font: 600 13px var(--sans); color: var(--muted); margin: 6px 0 0; }
.coach-row { display: flex; gap: 14px; align-items: flex-start; padding: 14px 0; border-top: 1px solid var(--line); flex-wrap: wrap; }
.panel-h + .coach-row { border-top: 0; }
.coach-row .grow { display: flex; flex-direction: column; gap: 4px; }
.np-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.np-card { display: flex; gap: 12px; align-items: center; padding: 8px 0; border-top: 1px solid var(--line); color: inherit; text-decoration: none; }
.np-list li:first-child .np-card { border-top: 0; }
.np-card:hover b { color: var(--accent); }
.np-who { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.follow-bar { display: flex; gap: 10px; align-items: center; margin: 0; flex-wrap: wrap; }
.follow-bar form { display: contents; }
.follow-bar .small { margin-left: 4px; }
/* Under the banner the page's 24px gap stacks up: the hint, the follow line and the tabs sit close instead. */
.ident + p.small, .ident ~ .follow-bar, p.small + .follow-bar { margin: -14px 0 0; }
.follow-bar + .notice { margin-top: -6px; }
.following table.games { margin-top: 4px; }
table.games td.player { width: 1%; white-space: nowrap; }
.who { display: flex; align-items: center; gap: 10px; color: inherit; text-decoration: none; }
.who > span { display: flex; flex-direction: column; min-width: 0; }
.who:hover b { color: var(--accent); }
.next-up .gp-foot { justify-content: flex-start; }
.sess-h { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }
.sess-h h2 { margin: 0; }
.sess-h .btn { margin-left: auto; }
.next-up .gp-goals .goal-item + .goal-item { border-top: 0; }
.gp-who { display: flex; align-items: center; gap: 10px; margin: 0; }
.gp-who .sp { min-width: 180px; }
.gi-chart { display: flex; flex-wrap: nowrap; align-items: center; gap: 8px 18px; margin-top: 6px; }
.gi-chart .pace-chart { flex: 0 1 200px; width: 200px; min-width: 110px; height: auto; }
.gi-chart .pgn { flex: 1 1 0; min-width: 0; }
@media (max-width: 640px) { .gp-h { flex-wrap: wrap; } .gp-who { width: 100%; } .gp-who .sp { flex: 1; min-width: 0; } .gi-chart { gap: 8px 10px; } .gi-chart .pace-chart { flex: 0 1 42%; width: 42%; min-width: 0; } .gi-chart .pgn { font-size: 13px; overflow-wrap: break-word; } }
.gp-plan { margin: 0; padding: 8px 0 12px; }
.following + .new-players { margin-top: 16px; }
.new-players > .small { display: inline-block; margin-top: 8px; }
.opt.inset { padding: 8px 0; border-top: 0; }
.join-form { display: flex; flex-direction: column; gap: 10px; }
.join-form .row { margin-top: 8px; }
/* The coach profile (src/pages/coach-bits.js): banner line, Coaching tab,
   invite page, and its Settings form. */
.coachline { display: flex; flex-wrap: wrap; gap: 6px 20px; align-items: center; justify-content: space-between; padding: 10px 20px; border-radius: 0 0 8px 8px; background: var(--good); color: var(--bg); font-size: 13px; position: relative; }
.coachline b { font-weight: 700; }
.coachline .off { opacity: .75; }
.coachline .cl-l, .coachline .cl-r { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; }
.coachline .sep { width: 1px; height: 14px; background: currentColor; opacity: .35; }
.coachline .cl-ranks { display: inline-flex; align-items: center; gap: 6px; }
.coachline .tier { display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 50%; background: var(--bg); }
.coachline .tier img { width: 20px; height: 20px; object-fit: contain; }
.coachline .tier.real { background: transparent; width: 24px; height: 24px; }
.coachline .tier svg { width: 14px; height: 14px; }
.coachline .cl-roles { display: inline-flex; gap: 6px; }
.coachline .role .ri { width: 15px; height: 15px; color: inherit; }
.ch-cols { display: flex; flex-wrap: wrap; gap: 28px 40px; align-items: flex-start; }
.ch-main { flex: 999 1 520px; min-width: 0; display: flex; flex-direction: column; gap: 22px; }
.ch-side { flex: 1 1 260px; display: flex; flex-direction: column; gap: 10px; }
.bio { font-size: 16px; line-height: 1.6; margin: 0; max-width: 640px; white-space: pre-line; }
.bio.sm { font-size: 15px; color: var(--muted); }
.facts { display: grid; grid-template-columns: 120px minmax(0, 1fr); gap: 12px 16px; margin: 0; font-size: 14px; }
.facts dt { color: var(--muted); font-weight: 600; font-size: 13px; padding-top: 2px; }
.facts dd { margin: 0; display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; }
.coach-about { display: flex; flex-direction: column; gap: 14px; margin: 18px 0; }
.how { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.how li { padding: 10px 0; border-top: 1px solid var(--line); font-size: 14px; display: flex; flex-direction: column; gap: 2px; }
.how li:first-child { border-top: 0; }
.how b { font-weight: 600; }
.how span { color: var(--muted); }
.side-box { background: var(--panel); border-radius: 8px; padding: 16px; display: flex; flex-direction: column; gap: 8px; }
.side-box .big { font: 600 28px var(--display); }
fieldset.fields { border: 0; padding: 0; margin: 0; min-width: 0; }
fieldset.fields legend { padding: 0; margin-bottom: 8px; }
.hero-pick { gap: 10px; }
.hp-role { display: flex; flex-direction: column; gap: 6px; }
.hp:has(.portrait) { padding-left: 4px; }
.hp-list { display: flex; flex-wrap: wrap; gap: 6px; }
.hp-heroes { display: flex; flex-direction: column; gap: 10px; }
.hp-heroes summary { cursor: pointer; width: max-content; }
.hp-heroes[open] summary { margin-bottom: 10px; }
.hp { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; min-height: 30px; border: 1px solid var(--line-2); border-radius: 6px; font-size: 13px; cursor: pointer; }
.hp input { position: absolute; opacity: 0; pointer-events: none; }
.hp:has(input:checked) { background: var(--raise); color: var(--text); box-shadow: inset 0 -2px var(--accent); }
.hp:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 1px; }
.how-row { width: 100%; max-width: 760px; flex-wrap: nowrap; }
.how-row .inp:first-child { flex: 0 0 200px; min-width: 0; }
.how-row .inp:last-child { flex: 1 1 auto; min-width: 0; max-width: none; }
.coach-form textarea { width: 100%; max-width: 640px; }

/* Settings */
.set { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 24px; align-items: start; }
.set > nav { display: flex; flex-direction: column; gap: 2px; position: sticky; top: 16px; }
.set > nav a { padding: 8px 12px; border-radius: 4px; color: var(--muted); text-decoration: none; font-weight: 600; font-size: 14px; }
.set > nav a span { display: block; font-weight: 400; font-size: 12px; color: var(--faint); margin-top: 1px; }
.set > nav a.on { background: var(--raise); color: var(--text); box-shadow: inset 2px 0 0 var(--accent); }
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
.lib-row { display: flex; gap: 12px; align-items: center; padding: 12px 0; border-top: 1px solid var(--line); }
.panel-h + .lib-row { border-top: 0; }
.lib-t { flex: 1; min-width: 0; }
.lib-t b { display: block; font-weight: 600; }
.lib-row .btn, .lib-row .tag { flex: none; }
.lib-row:target { background: var(--raise); }
@media (max-width: 760px) { .set { grid-template-columns: minmax(0, 1fr); } .set > nav { position: static; flex-direction: row; flex-wrap: wrap; } .set > nav a span { display: none; } }
/* Games table */
table.games td { padding-top: 12px; padding-bottom: 12px; line-height: 1.35; }
/* goal page: games at or above the target read green, with a check */
table.goal-games tr.met .num { color: var(--good); }
table.goal-games tr.met .meter i { background: var(--good); }
table.goal-games td.gcount { white-space: nowrap; min-width: 150px; }
.met-k { color: var(--good); margin-right: 6px; vertical-align: -2px; }
.met-k .gi { width: 14px; height: 14px; }
/* dates in every table: day over weekday + time (whenCell, gamesTable) */
td.when { white-space: nowrap; width: 1%; }
td.when a, td.when > :first-child { font: 500 14px var(--mono); }
td.when span { display: block; font: 12px var(--mono); color: var(--faint); margin-top: 2px; }
/* Map banner: the map's art behind its name, like the in-game match
   history. The dark scrim on the left is for legibility, not decoration. */
table.games:not(.feed) td.heroes { width: 1%; white-space: nowrap; padding-right: 32px; }
table.games td.map { white-space: nowrap; width: 1%; padding-top: 8px; padding-bottom: 8px; }
.banner { position: relative; width: 208px; height: 60px; border-radius: 4px; overflow: hidden; background: var(--raise); display: flex; align-items: center; }
.banner img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.banner > div { position: relative; padding: 0 12px; width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: center; background: linear-gradient(90deg, rgba(18,22,28,.88) 0%, rgba(18,22,28,.6) 55%, rgba(18,22,28,.1) 100%); }
.banner b { font-weight: 600; color: #fff; overflow: hidden; text-overflow: ellipsis; text-shadow: 0 1px 2px rgba(0,0,0,.6); }
.banner span { font-size: 12px; color: #C9CED6; margin-top: 1px; }
.map-banner { height: 132px; border-radius: 6px; overflow: hidden; background: var(--raise); }
.map-banner img { width: 100%; height: 100%; object-fit: cover; object-position: center 40%; display: block; }
.map-face { display: inline-flex; align-items: center; gap: 10px; }
.map-face .thumb { width: 72px; height: 28px; border-radius: 3px; overflow: hidden; background: var(--raise); flex: none; }
.map-face .thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
@media (max-width: 480px) { .map-face { gap: 8px; } .map-face .thumb { width: 56px; } table.refmaps th, table.refmaps td { padding-inline: 8px; } }
/* Queue colour on the Played cell and the format/group badge on the map banner
   (profile last-10 and the Games table). */
table.l10 td.when.q-comp, table.games td.when.q-comp { background: rgba(229,85,75,.14); --qc: #F0766B; }
table.l10 td.when.q-qp, table.games td.when.q-qp { background: rgba(95,180,240,.14); --qc: #5FB4F0; }
table.l10 td.when.q-stadium, table.games td.when.q-stadium { background: rgba(180,140,240,.16); --qc: #B48CF0; }
table.games td.when.q-study { background: rgba(150,160,175,.12); --qc: #9AA3B2; }
table.games tr.study td { padding-top: 6px; padding-bottom: 6px; }
table.games tr.study td.map { padding-top: 5px; padding-bottom: 5px; }
tr.study .banner { height: 42px; width: 190px; }
tr.study .banner > div b { font-size: 13px; }
tr.study .banner > div span { font-size: 11px; margin-top: 0; }
table.games tr.study .hero-lines.src-counts { gap: 0; font-size: 13px; line-height: 1.35; }
table.games tr.study .hero-lines.src-counts > div { min-height: 0; }
.link-banner > div { min-width: 0; }
.link-banner b, .link-banner span { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.src-line { display: flex; gap: 12px; align-items: center; }
.src-line .grow { min-width: 0; overflow-wrap: anywhere; }
.filt-sep { align-self: stretch; width: 1px; background: var(--line-2); }
.src-counts > div { display: flex; flex-wrap: nowrap; gap: 6px; align-items: baseline; min-width: 0; }
.src-counts .sign { font: 600 13px var(--mono); width: 10px; }
.src-counts .sign.add { color: var(--good, #6FCF97); }
.src-counts .sign.rm { color: var(--bad, #E59A7E); }
.src-counts .ct { color: var(--muted); white-space: nowrap; }
.src-counts .lab { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 30ch; }
.src-t { font-weight: 600; }
td.when .qn { display: block; font-style: normal; font-size: 11px; font-weight: 600; color: var(--qc); margin-top: 2px; }
.banner .fmt { position: absolute; bottom: 3px; right: 3px; z-index: 1; display: inline-flex; align-items: center; gap: 6px; font-style: normal; font-size: 10px; font-weight: 600; line-height: 1; padding: 2px 4px; border-radius: 3px; background: rgba(10,13,18,.8); color: #E8E6E1; }
.banner .fmt-n { display: inline-flex; align-items: center; gap: 2px; margin: 0; font-size: 10px; color: inherit; }
.banner .fmt-n .si { width: 10px; height: 10px; }
/* Queue column: mode icon in the banner, queue over format and group. */
.mi { display: inline-block; width: 13px; height: 13px; margin-right: 5px; vertical-align: -2px; background-color: currentColor; -webkit-mask: var(--mi) center / contain no-repeat; mask: var(--mi) center / contain no-repeat; }
/* Queue colors, after the in-game match history labels. */
.q-competitive { color: #F0883E; }
.q-quickplay { color: #5FB4F0; }
.q-stadium { color: #B48CF0; }
span.stack { display: inline-flex; align-items: center; gap: 4px; }
.si { width: 14px; height: 14px; flex: none; color: var(--muted); }
/* Hero portrait: the image sits over the hero's initial. */
.portrait { position: relative; width: 32px; height: 32px; flex: none; border-radius: 4px; overflow: hidden; background: var(--raise); display: inline-grid; place-items: center; font: 600 14px var(--sans); color: var(--faint); }
.portrait img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.portrait::before { content: attr(data-i); }
.portrait.sm { width: 24px; height: 24px; border-radius: 3px; font-size: 11px; }
.portrait.xs { width: 20px; height: 20px; border-radius: 3px; font-size: 10px; }
.portrait.xxs { width: 18px; height: 18px; border-radius: 3px; font-size: 10px; }
/* Hero group icon: the roles its full members cover; hover or focus lists the members. */
.portrait.grp-sq::before { content: none; }
.portrait.grp-sq { display: inline-flex; align-items: center; justify-content: center; gap: .1em; font-size: 18px; }
.portrait.grp-sq.sm { font-size: 13px; } .portrait.grp-sq.xs { font-size: 11px; } .portrait.grp-sq.xxs { font-size: 10px; }
.goal-item > .portrait.grp-sq { font-size: 22px; } .pp-tabs .portrait.grp-sq { font-size: 15px; }
.grp-sq .ri { width: .8em; height: .8em; }
.grp-sq.n1 .ri { width: 1em; height: 1em; }
.grp-sq.n3 { display: inline-grid; grid-template-columns: auto auto; place-content: center; gap: .1em; }
.grp-sq.n3 .ri { width: .7em; height: .7em; }
.grp-sq.n3 .ri:nth-child(3) { grid-column: 1 / -1; justify-self: center; }
.portrait.has-tip { overflow: visible; cursor: help; }
.has-tip:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.grp-tip { display: none; position: absolute; z-index: 20; left: 0; top: 100%; margin-top: 6px; width: 340px; max-width: calc(100vw - 32px); padding: 12px 14px; background: var(--panel); border: 1px solid var(--line-2); border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,.4); font: 400 13px/1.3 var(--sans); color: var(--text); text-align: left; cursor: default; white-space: normal; }
.has-tip:hover > .grp-tip, .has-tip:focus > .grp-tip, .has-tip:focus-within > .grp-tip { display: block; }
.grp-tip > b { display: block; margin-bottom: 4px; font: 600 14px var(--display); }
.gt-l { display: block; margin: 8px 0 6px; font: 600 11px var(--sans); letter-spacing: .04em; text-transform: uppercase; color: var(--faint); }
.gt-l i { text-transform: none; letter-spacing: 0; font-weight: 400; }
.gt-g { display: flex; flex-wrap: wrap; gap: 6px; }
.gt-m { display: flex; flex-direction: column; align-items: center; width: 64px; gap: 2px; text-align: center; font-size: 11px; line-height: 1.15; color: var(--muted); }
.gt-m .portrait { width: 36px; height: 36px; }
.gt-m.partial .portrait { opacity: .6; }
.gt-m small { color: var(--faint); font-size: 10px; }
.portrait.mode-sq::before { content: none; }
.portrait.mode-sq .mi { width: 70%; height: 70%; margin: 0; color: var(--muted); }
/* Map tile: the map's art cropped to a small strip. */
.mapthumb { position: relative; width: 40px; height: 22px; flex: none; border-radius: 3px; overflow: hidden; background: var(--raise); display: inline-block; }
.mapthumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 40%; }
.mapthumb.lg { width: 64px; height: 36px; border-radius: 4px; }
.mapthumb.xs { width: 30px; height: 18px; }
.pic-slot { display: contents; }
.rv-map { display: flex; align-items: center; gap: 12px; }
.portrait.empty::before { content: none; }
.portrait.empty { background: var(--panel); border: 1px dashed var(--line-2); }
.mapthumb.empty { background: var(--panel); border: 1px dashed var(--line-2); }
.portrait.empty, .mapthumb.empty { padding: 0; border-radius: 4px; }
/* Picture then name inside a sentence or cell, kept together. */
.tok { white-space: nowrap; }
.tok > .portrait, .tok > .mapthumb { margin-right: 5px; vertical-align: middle; position: relative; top: -2px; }
.faces { display: inline-flex; flex-wrap: wrap; gap: 3px; vertical-align: middle; }
.hero-face { display: inline-flex; align-items: center; gap: 8px; }
.hero-line { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
table.bld td { padding: 4px 10px; } table.bld label.hero-face { display: inline-flex; flex-direction: row; align-items: center; gap: 8px; font-size: 14px; color: var(--text); cursor: pointer; } table.bld input[type=checkbox] { width: 16px; height: 16px; flex: none; margin: 0; padding: 0; } .bld-start { display: flex; gap: 14px; justify-content: flex-start; align-items: center; } form.bld-form { display: flex; flex-direction: column; gap: 14px; } .bld-form .btn { height: 40px; } .inp.sm { height: 28px; width: 130px; font-size: 13px; }
/* Reference: curated hero groups, a name column and wrapped members. */
table.groups th[scope=row] { width: 1%; white-space: nowrap; text-align: left; vertical-align: top; padding-top: 12px; font-weight: 600; }
.group-members { display: flex; flex-wrap: wrap; gap: 6px 16px; }
.group-members .hero-face { gap: 6px; white-space: nowrap; }
.group-members .hero-face.partial .portrait { opacity: .6; }
@media (max-width: 600px) {
  table.groups tr { display: block; padding: 10px 12px; }
  table.groups th[scope=row], table.groups td { display: block; width: auto; border: 0; padding: 0 0 6px; }
}
/* Phones: rows of information. The banner keeps its desktop width with
   the Played cell (tinted by queue) sits left of the map banner, then
   heroes and the review result each get a full-width row. */
@media (max-width: 600px) {
  table.games thead { display: none; }
  table.games tr { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 8px 12px; padding: 12px; border-bottom: 1px solid var(--line); }
  table.games tr:last-child { border-bottom: 0; }
  table.games td { border: 0; padding: 0; }
  
  table.games td.map { grid-column: 2; grid-row: 1; width: auto; padding: 0; }
  table.games .banner { width: 100%; height: 52px; }
  table.games tr td.result { grid-column: 1 / -1; grid-row: 5; }
  table.games td.result .hero-lines.goals, table.games td.result .vsep { display: none; }
  table.games .hero-lines > div { flex-wrap: nowrap; }
  table.games .goal-inline { display: block; margin-left: auto; }
  table.games .rv-desk { display: none; }
  table.games td.result.solo { display: none; }
  table.games .pending { min-height: 0; }
  table.games.feed td.player { grid-column: 1 / -1; grid-row: 1; width: auto; }
  table.games.feed td.map { grid-row: 2; grid-column: 2; }
  table.games.feed td.when { grid-row: 2; }
  table.games.feed td.heroes { grid-row: 3; }
  table.games td.when { grid-column: 1; grid-row: 1; width: auto; height: 52px; padding: 0 10px; border-radius: 6px; display: flex; flex-direction: column; justify-content: center; line-height: 1.15; }
  table.games td.when a, table.games td.when > :first-child { font-size: 13px; }
  table.games td.when span, table.games td.when .qn { font-size: 11px; margin-top: 1px; }
  table.games:not(.feed) td.heroes { width: auto; padding-right: 0; }
  table.games td.heroes { grid-column: 1 / -1; grid-row: 4; }
}
/* The home page's step 2 example: the Games table's Played, Map and Heroes columns only. */
.hd-card table.games { width: 100%; }
.hd-card table.games th.result, .hd-card table.games td.result { display: none; }
.hd-card table.games thead { display: none; }
.hd-card table.games td { padding: 0; border: 0; }
.hd.hd-card { padding: 0; overflow: hidden; }
.hd-card table.games tr { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0; align-items: center; padding: 0; border: 0; }
.hd-card table.games td.when { grid-column: 1; grid-row: 1; align-self: stretch; width: auto; padding: 0 10px; display: flex; flex-direction: column; justify-content: center; border-radius: 0; }
.hd-card table.games td.map { grid-column: 2; grid-row: 1; width: auto; min-width: 0; padding: 10px 12px 0; }
.hd-card table.games td.heroes { grid-column: 1 / -1; grid-row: 2; padding: 10px 12px; }
.hd-card table.games .banner { width: 100%; }
.hero-lines { display: flex; flex-direction: column; gap: 6px; }
.hero-lines > div { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
.hero-lines .hero-face { margin-right: 2px; }
.hero-lines .num { margin-left: 2px; }
.goal-inline { display: none; }
/* Games table, right of the heroes: goal counts lined up with the hero
   lines, a divider, then one line per cue the review graded. */
table.games td.result { width: auto; vertical-align: middle; padding-right: 16px; }
.result-in { display: flex; align-items: flex-start; gap: 28px; }
.result-in .vsep { align-self: stretch; width: 1px; background: var(--line); }
.cue-lines { display: flex; flex-direction: column; justify-content: center; align-self: center; gap: 6px; font-size: 13px; min-width: 0; padding: 6px 0; }
table.games td.result, .result-in { min-width: 0; }
.cue-lines .cq { display: flex; align-items: center; gap: 8px; white-space: nowrap; min-width: 0; }
.cue-lines .cq .gi { width: 14px; height: 14px; flex: none; }
.cue-lines .cq-t { overflow: hidden; text-overflow: ellipsis; max-width: 460px; min-width: 0; flex: 0 1 auto; }
.cue-lines:has(details[open]) .cq-t { white-space: normal; max-width: none; overflow: visible; }
.cue-lines .cq-if { color: var(--muted); }
.cue-lines .tag { align-self: flex-start; }
.cue-lines .if-icons { display: inline-flex; vertical-align: middle; }
.cue-lines .more { display: contents; }
.cue-lines .more summary { cursor: pointer; color: var(--accent-2); list-style: none; order: 99; width: fit-content; }
.cue-lines .more summary::-webkit-details-marker { display: none; }
.cue-lines .more:not([open]) .mo-o, .cue-lines .more[open] .mo-c { display: none; }
.cue-lines .more[open] { display: contents; }
.cue-lines .more[open] summary { order: 99; }
.pending { display: flex; align-items: center; justify-content: flex-end; gap: 10px; min-height: 40px; }
.pending .rv-desk { order: 2; }
.hero-lines.goals > div { justify-content: flex-end; }
/* One hero: the heroes and the review result centre against the banner. */
table.games tr.one td.heroes { vertical-align: middle; }
table.games tr.one .result-in { align-items: center; }
table.games .hero-lines > div { min-height: 32px; }
table.games .hero-lines.goals .gcount { margin-left: 0; }
.gcount { display: inline-flex; flex-direction: column; align-items: flex-end; gap: 3px; margin-left: 4px; font-size: 13px; color: var(--muted); }
.gcount .num { display: inline-flex; align-items: center; gap: 3px; }
.gcount.hit { color: var(--good); }
.gcount .gi { width: 12px; height: 12px; }
.gmeter { position: relative; display: block; width: 44px; height: 3px; background: var(--line); border-radius: 2px; }
.gmeter i { position: absolute; left: 0; top: 0; bottom: 0; background: var(--muted); border-radius: 2px; }
.gcount.hit .gmeter i { background: var(--good); }
.gmeter b { position: absolute; top: -2px; width: 1px; height: 7px; background: var(--text); }
.cg-missed { color: var(--bad); } .cg-late { color: var(--late); } .cg-applied { color: var(--muted); } .cg-automatic { color: var(--good); }
.lesson-note { font-size: 12px; color: var(--accent-2); white-space: nowrap; }
/* Cues table and grade bars: Missed, Late, Applied, Automatic. */
table.cues td.then { color: var(--muted); }
/* Cue table If: pictures joined by small connector words. */
.if-icons { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
.if-pic { display: inline-flex; }
.if-w { font-size: 13px; color: var(--faint); }
.if-icons .tok > .portrait { top: 0; }
.if-extra { display: block; font-size: 13px; color: var(--faint); margin-top: 2px; }
.picks { margin: 4px 0 12px 44px; display: flex; flex-direction: column; gap: 6px; }
.picks .acct.pick { padding: 6px 10px; border: 1px solid var(--line); border-radius: 6px; }
table.cues td a.stretch { color: var(--text); }
.nowrap { white-space: nowrap; }
.gbar-wrap { display: flex; flex-direction: column; gap: 4px; min-width: 110px; }
.gbar { display: flex; height: 8px; border-radius: 2px; overflow: hidden; background: var(--line); gap: 1px; }
.gbar i { display: block; min-width: 3px; }
.gbar.ic { height: 20px; gap: 2px; }
.gbar.ic i { display: flex; align-items: center; justify-content: center; color: var(--bg); }
.gbar.ic .gi { width: 14px; height: 14px; }
.g-missed { background: var(--bad); } .g-late { background: var(--late); } .g-applied { background: var(--muted); } .g-automatic { background: var(--good); } .g-not_seen { background: var(--line-2); }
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
  table.cues td:nth-child(3) { grid-column: 1; grid-row: 4; }
  table.cues td:nth-child(6) { grid-column: 2; grid-row: 4; text-align: right; }
  table.cues td:nth-child(6):not(:empty)::after { content: " seen"; }
  table.cues td:nth-child(5) { grid-column: 1; grid-row: 3; margin-top: 6px; }
  table.cues td:nth-child(4) { grid-column: 2; grid-row: 3; margin-top: 6px; text-align: right; }
}
/* Check-ins tab: one row per game, coming in beside after the game. */
.ck-list { display: flex; flex-direction: column; background: var(--panel); border-radius: 8px; }
.ck-row { display: grid; grid-template-columns: minmax(150px, 1.1fr) minmax(0, 1.4fr) minmax(0, 1.4fr); gap: 8px 16px; align-items: center; padding: 12px 16px; border-top: 1px solid var(--line); }
.ck-row:first-child { border-top: 0; }
.ck-game { display: flex; flex-direction: column; gap: 4px; }
.ck-row.tilt { background: rgba(242,165,65,.10); box-shadow: inset 0 0 0 1px rgba(242,165,65,.35); }
.ck-tilt { align-self: flex-start; color: var(--accent); font-size: 12px; font-weight: 600; }
.ck-when { display: flex; gap: 8px; font: 500 13px var(--mono); }
.ck-when span { color: var(--muted); }
.ck-cell { display: flex; flex-direction: column; gap: 6px; padding: 8px 10px; border-radius: 6px; color: var(--text); text-decoration: none; }
a.ck-cell:hover { background: var(--hover); }
.ck-cell.none { opacity: .6; }
.ck-ph { font-size: 12px; color: var(--muted); }
.ck-body { display: flex; align-items: center; gap: 12px; }
.ck-txt { display: flex; flex-direction: column; gap: 1px; font-size: 13px; }
.ck-txt .faint { font-size: 12px; }
.mini { display: grid; grid-template-columns: repeat(5, 8px); grid-template-rows: repeat(5, 8px); gap: 2px; flex: none; }
.mini i { background: var(--raise); border-radius: 1px; }
.mini i.on { background: var(--accent); }
@media (max-width: 640px) { .ck-row { grid-template-columns: 1fr 1fr; align-items: start; } .ck-body { flex-direction: column; align-items: flex-start; gap: 8px; } .ck-game { grid-column: 1 / -1; flex-direction: row; align-items: center; justify-content: space-between; flex-wrap: wrap; } .ck-tilt { flex: 0 0 100%; } }
/* quick log as one panel (mockup A) */
/* pre-queue panel on /log: goals only, never cues (see pages/prequeue.js) */
.pq-gapline { margin: 0; }
.pq-wait { display: flex; flex-direction: column; gap: 6px; padding-top: 4px; }
.pq-wait ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.pq-wait li { display: grid; grid-template-columns: minmax(140px, 200px) minmax(0, 1fr); align-items: center; gap: 12px; padding: 6px 0; font-size: 14px; color: var(--muted); }
.pq-wt { color: var(--text); }
a.pq-wt { text-decoration: none; }
a.pq-wt:hover { color: var(--accent); text-decoration: underline; }
@media (max-width: 640px) { .pq-wait li { grid-template-columns: 1fr; gap: 4px; } }
.pq-body { display: flex; flex-direction: column; gap: 10px; }
@media (max-width: 720px) { .goal-panel { padding: 4px 14px; } }
.lp { background: var(--panel); border-radius: 8px; }
.lp-row { display: grid; grid-template-columns: 130px minmax(0, 1fr); gap: 4px 16px; padding: 12px 16px; align-items: start; }
.lp-row + .lp-row { border-top: 1px solid var(--line); }
.lp-k { display: flex; flex-direction: column; gap: 0; padding-top: 8px; }
.lp-k h2 { font: 600 14px var(--sans); color: var(--muted); }
.lp-k .aside { font-size: 12px; color: var(--faint); }
.lp-v { min-width: 0; display: flex; flex-direction: column; gap: 8px; }
.lp-v .side .hint { font-size: 12px; }
.lp .field { height: 40px; background: var(--bg); }
@media (max-width: 640px) { .lp-row { grid-template-columns: minmax(0, 1fr); } .lp-k { padding-top: 0; } }
/* goal and cue forms: the /log panel, pickers with their picture beside */
.form-page { display: flex; flex-direction: column; gap: 16px; max-width: 880px; }
.lp-k h2.cue-k { color: var(--accent-2); }
.lp-k h2 label { cursor: pointer; }
.lp select.field, .lp .check input { color-scheme: dark; }
.lp textarea.field { height: auto; min-height: 76px; padding: 10px 12px; resize: vertical; line-height: 1.45; }
.lp .field:disabled { opacity: .5; cursor: not-allowed; }
.fpick { display: flex; flex-direction: column; gap: 6px; min-width: 0; flex: 1 1 220px; }
.fpick-k { font-size: 13px; color: var(--muted); }
/* Searchable picker (form-bits.js scopePicker / mapPicker; client.js
   setupPickers): the select stays for no-JS, a button + search box replace it. */
.sp { position: relative; display: inline-block; min-width: 0; max-width: 100%; }
.sp.on { display: block; }
.fpick .sp, .pickf .sp, .fields .sp { width: 100%; }
.sp-btn { display: flex; align-items: center; gap: 10px; width: 100%; min-width: 180px; text-align: left; cursor: pointer; font: inherit; color: var(--text); background: var(--panel); border: 1px solid var(--line-2); border-radius: 4px; padding: 0 10px; height: 44px; }
.sp-btn.field { height: 44px; }
.pickf .sp-btn { height: 36px; font-size: 14px; padding: 0 8px; min-width: 150px; }
.sp-btn .sp-n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sp-car { margin-left: auto; color: var(--faint); font-size: 12px; }
.sp[data-multi] .sp-btn { height: auto; min-height: 44px; flex-wrap: wrap; row-gap: 4px; padding-top: 4px; padding-bottom: 4px; }
.sp-chip { display: inline-flex; align-items: center; gap: 6px; padding: 2px 8px 2px 2px; border: 1px solid var(--line-2); border-radius: 6px; background: var(--raise); }
.sp-chip .portrait { width: 26px; height: 26px; }
.sp-chip .mapthumb { width: 40px; height: 22px; }
.sp-btn:focus-visible, .sp-q:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.sp-pop { position: absolute; z-index: 30; top: calc(100% + 4px); left: 0; width: max(100%, 300px); max-width: 92vw; padding: 8px; background: var(--panel); border: 1px solid var(--line-2); border-radius: 8px; box-shadow: 0 10px 28px rgba(0, 0, 0, .45); }
.sp-pop[hidden], .sp-list [hidden] { display: none; }
.sp-q { width: 100%; height: 36px; margin-bottom: 6px; padding: 0 10px; border: 1px solid var(--line-2); border-radius: 4px; background: var(--bg); color: var(--text); font: inherit; font-size: 14px; }
.sp-list { max-height: 320px; overflow-y: auto; overscroll-behavior: contain; }
.sp-h { padding: 8px 6px 3px; font-size: 12px; color: var(--faint); }
.sp-o { display: flex; align-items: center; gap: 10px; padding: 4px 6px; border-radius: 5px; cursor: pointer; }
.sp-o small { margin-left: auto; color: var(--faint); font-size: 12px; text-transform: capitalize; }
.sp-o.act, .sp-o:hover { background: var(--raise); }
.sp-o[aria-selected="true"] .sp-n { font-weight: 600; }
.sp-o .portrait { width: 28px; height: 28px; }
.sp-o .mapthumb { width: 44px; height: 24px; }
.bg-build { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; }
.bg-build .inp { width: auto; max-width: 100%; }
.bg-build .sp { width: 260px; }
.bg-w { color: var(--text); font-size: 16px; }
.pickf { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--muted); }

.if-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px 16px; }
.if-map { display: contents; }
.if-map > * { order: 1; }
.if-map > .fpick:first-child { grid-column: span 2; }
.pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px 20px; }
.pct-in { display: inline-flex; align-items: center; gap: 8px; color: var(--muted); }
.pct-in .field { width: 96px; }
.cue-reads { margin: 0; line-height: 1.7; font-size: 14px; color: var(--text); }
@media (max-width: 760px) { .if-grid { grid-template-columns: minmax(0, 1fr); } .if-map > .fpick:first-child { grid-column: auto; } }
.q-list { display: flex; flex-direction: column; }
.q-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 2px 12px; padding: 10px 0; border-top: 1px solid var(--line); color: var(--text); text-decoration: none; }
.q-row:hover .q-go { color: var(--accent); }
.q-top { display: flex; justify-content: space-between; gap: 10px; align-items: baseline; }
.q-sub { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 10px; font-size: 13px; grid-column: 1; }
.q-go { grid-column: 2; grid-row: 1 / span 2; align-self: center; font-size: 13px; font-weight: 600; color: var(--muted); }
.q-state { font-size: 12px; color: var(--faint); }
.q-state.started { color: var(--accent); }
.rq { display: flex; flex-direction: column; gap: 12px; }
/* Log: the queue carried from the last game folds to one line. */
.q-d > summary { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; min-height: 40px; cursor: pointer; list-style: none; }
.q-d > summary::-webkit-details-marker { display: none; }
.q-d[open] > summary .btn { display: none; }
.q-d[open] > summary { min-height: 0; margin-bottom: 8px; color: var(--muted); font-size: 13px; }
.ci-note { font-size: 12px; color: var(--faint); }
.ci-grids { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 20px 24px; padding: 8px 0 10px; }
/* Coming in and Now sit side by side on desktop, so their grids run a little smaller than the standalone check-in. */
.ci-grids .mood .yax { height: 162px; }
.ci-grids .mood .xax { width: 162px; }
.ci-grids .mood .cells { grid-template-columns: repeat(5, 30px); grid-template-rows: repeat(5, 30px); }
@media (max-width: 640px) {
  .ci-grids .mood .yax { height: 212px; }
  .ci-grids .mood .xax { width: 212px; }
  .ci-grids .mood .cells { grid-template-columns: repeat(5, 40px); grid-template-rows: repeat(5, 40px); }
  /* One column on a phone: center each grid with its title and readout. */
  .ci-grids .ci-col { align-items: center; text-align: center; }
}
.ci-col { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; min-width: 0; }
.ci-h { font: 600 14px var(--sans); }
.ci-v { font-weight: 600; }
/* Quick log popup on Next up: the log form in a dialog, so the page (and the reminder timer) stays put. */
.log-dlg { width: min(760px, calc(100vw - 16px)); max-height: calc(100vh - 24px); padding: 18px 22px 22px; border: 1px solid var(--line-2); border-radius: 12px; background: var(--panel); color: var(--text); }
/* Log form: optional detail folds under one row; Save stays in reach. */
.rv-lobby { grid-column: 1 / -1; }
.rv-facts .rv-lobby input { width: 100%; height: auto; }
.rv-lobby > summary { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; cursor: pointer; list-style: none; }
.rv-lobby > summary::-webkit-details-marker { display: none; }
.rv-lobby[open] > summary { margin-bottom: 10px; }
.lobby-box { display: flex; flex-direction: column; gap: 16px; padding: 16px 20px; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; }
.lobby-cols { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 24px; }
.lobby-cols .side { display: flex; flex-direction: column; gap: 6px; }
.lobby-cols .side .lbl { font-weight: 600; }
.lobby-cols .side .grow { flex: 0 0 auto; }
.lobby-box .hint { font-size: 12px; }
.lobby-box > p { margin: 0; }
.rv-lobby .chips:empty { display: none; }
@media (max-width: 640px) { .lobby-cols { grid-template-columns: minmax(0, 1fr); } .lobby-box { padding: 14px; } }
.lp-more { border-top: 1px solid var(--line); }
.lp-more > summary { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; padding: 14px 16px; cursor: pointer; list-style: none; font: 14px var(--sans); }
.lp-more > summary::-webkit-details-marker { display: none; }
.lp-more > summary::before { content: ""; width: 7px; height: 7px; border: solid var(--muted); border-width: 0 2px 2px 0; transform: rotate(-45deg); align-self: center; transition: transform .12s; }
.lp-more[open] > summary::before { transform: rotate(45deg); }
.lp-more > summary b { font-weight: 600; color: var(--text); }
.lp-more > summary:hover b { color: var(--accent); }
/* Queue selectors: each fills the row in equal cells. Slide a finger across to pick; nothing scrolls. */
.queue-segs { display: flex; flex-direction: column; gap: 8px; width: 100%; min-width: 0; }
.queue-segs .seg { display: flex; flex-wrap: nowrap; align-self: stretch; width: 100%; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
.queue-segs .seg label { flex: 1 1 0; min-width: 0; justify-content: center; height: 44px; padding: 0 4px; white-space: nowrap; }
.queue-segs .n-s { display: none; }
@media (max-width: 560px) { .queue-segs .n-s { display: inline; } .queue-segs .n-l { display: none; } }
/* Time: Just now / Earlier, quick picks, exact time. */
.time-row, .time-earlier { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; }
.time-earlier { align-self: stretch; }
.time-earlier[hidden], .time-earlier [hidden] { display: none; }
.seg-ago { display: flex; flex-wrap: nowrap; align-self: stretch; }
.seg-ago button { flex: 1 1 0; min-width: 0; padding: 0 6px; white-space: nowrap; }
.seg button { display: inline-flex; align-items: center; justify-content: center; height: 38px; padding: 0 14px; border: 0; border-radius: 3px; background: none; font: 600 14px var(--sans); color: var(--muted); cursor: pointer; }
.seg button:hover { color: var(--text); }
.seg button[aria-pressed=true] { background: var(--hover); color: var(--text); box-shadow: inset 0 -2px 0 var(--accent); }
.seg button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.lp-more-hint { flex-basis: 100%; padding-left: 17px; font-size: 12.5px; }
.lp-more[open] .lp-more-hint { display: none; }
.lp-more[open] > summary { border-bottom: 1px solid var(--line); }
html:has(.savebar) { scroll-padding-bottom: 88px; }
.savebar { position: sticky; bottom: 0; z-index: 5; margin-top: 12px; padding: 12px 0; background: var(--bg); border-top: 1px solid var(--line); }
.log-dlg .savebar { background: var(--panel); }
@media (max-width: 560px) { .savebar { flex-wrap: nowrap; gap: 8px; } .savebar .btn { flex: 1 1 0; min-width: 0; padding-inline: 8px; font-size: 14px; } }
@media (prefers-reduced-motion: reduce) { .lp-more > summary::before { transition: none; } }
.log-dlg::backdrop { background: rgba(5, 8, 13, .72); }
.log-dlg .ld-h { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.log-dlg .ld-h h2 { margin: 0; font: 600 20px var(--display); }
.log-dlg [name=next] { display: none; }
.ld-note { margin: 0; }
/* Practice reminder row inside Before you queue */
.rb { display: flex; flex-direction: column; gap: 12px; padding: 16px; border: 1px solid var(--line); border-radius: 8px; }
.rb .card-h { margin: 0; }
.rb-fold { display: flex; flex-direction: column; gap: 12px; }
.rb-fold > summary { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; cursor: pointer; list-style: none; }
.rb-fold > summary::-webkit-details-marker { display: none; }
.rb-fold > summary h2 { margin: 0; font-size: 18px; }
.rb-goal { font-weight: 600; color: var(--text); }
.rb-goal[hidden] { display: none; }
@media (min-width: 641px) { .rb-fold > summary { cursor: default; pointer-events: none; } .rb-fold > summary .muted { display: none; } }
@media (max-width: 640px) { .rb:has(.rb-fold:not([open])) { padding: 12px 16px; } .rb-fold > summary::after { content: ""; margin-left: auto; width: 7px; height: 7px; border: solid var(--muted); border-width: 0 2px 2px 0; transform: rotate(45deg); align-self: center; } .rb-fold[open] > summary::after { transform: rotate(-135deg); } }
.rb p { margin: 0; }
.rb-clock { display: flex; align-items: center; gap: 14px; }
.rb-clock[hidden] { display: none; }
.rb-clock > div { display: flex; flex-direction: column; }
.rb-clock b { font-size: 24px; font-weight: 600; }
.rb-face { fill: var(--raise); stroke: var(--line-2); stroke-width: 1; }
.rb-wedge { fill: none; stroke: var(--accent); stroke-width: 16; stroke-dasharray: 50.27 50.27; transition: stroke-dasharray .2s linear; }
@media (prefers-reduced-motion: reduce) { .rb-wedge { transition: none; } }
.rb-ctl { display: flex; flex-direction: column; gap: 10px; }
.rb-ctl label { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.rb-ctl select { background: var(--raise); border: 1px solid var(--line-2); border-radius: 6px; padding: 7px 10px; }
.rb-ctl input[type=range] { width: 130px; accent-color: var(--accent); }
.rb-go { display: flex; flex-direction: column; align-items: stretch; gap: 8px; text-align: center; }
.rb-test { background: none; border: 0; padding: 0; color: var(--accent); text-decoration: underline; cursor: pointer; }
.rb-test:hover { color: var(--text); }
/* Next up home */
/* review as rows (mockup C) */
form.review { display: flex; flex-direction: column; gap: 18px; }
/* Review header facts: one label column, values on a line each. */
.rv-facts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px 24px; align-items: start; font-size: 14px; }
.rv-played { grid-column: span 1; }
.rv-replay { grid-column: span 2; }
.rv-k { display: block; margin-bottom: 4px; font: 600 13px var(--sans); color: var(--faint); }
.rv-facts .rv-line { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; min-height: 36px; }
.rv-played .rv-line { flex-direction: column; align-items: flex-start; gap: 0; justify-content: center; }
.rv-facts input { width: 130px; height: 36px; }
@media (max-width: 640px) { .rv-facts { grid-template-columns: 1fr 1fr; } .rv-played, .rv-replay { grid-column: 1 / -1; } }
.rv-due { color: var(--late); }
.rv-cols { display: flex; flex-wrap: wrap; gap: 32px; align-items: flex-start; }
.rv-main { flex: 999 1 640px; min-width: 0; display: flex; flex-direction: column; gap: 22px; }
.rv-side { flex: 1 1 240px; display: flex; flex-direction: column; gap: 10px; position: sticky; top: 16px; }
.rv-side .marks { flex-direction: column; gap: 4px; }
.rv-sec { display: flex; flex-direction: column; gap: 8px; }
.rv-h { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 12px; }
.rv-note { margin: 0 0 10px; max-width: 640px; }
/* Review goal card: who + goal picker, then the title and its two criteria
   (each beside its +1 button), the count against the target on the right. */
.rg { display: flex; flex-direction: column; gap: 10px; padding: 14px 16px; }
.rg-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; }
.rg-who { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; }
.rg-who .muted { font-size: 13px; }
.rg-change { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
.rg-change select { max-width: min(340px, 100%); }
.rg-body { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px 24px; align-items: start; }
.rg-what { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.rg .gr-title { font-weight: 600; font-size: 16px; }
.rg-crit { display: flex; align-items: flex-start; gap: 10px; font-size: 14px; color: var(--muted); }
.rg-crit > span { padding-top: 7px; line-height: 1.4; }
.rg-crit .tally { flex: none; width: 58px; justify-content: center; }
.rg-crit .ok-t { color: var(--good); font-weight: 600; } .rg-crit .fail-t { color: var(--bad); font-weight: 600; }
.rg-score { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; min-width: 132px; }
.rg-pct { font: 15px var(--mono); color: var(--text); }
.rg-pct .rg-tgt { margin-left: 6px; font: 13px var(--sans); color: var(--faint); }
.rg-pct.hit [data-ratio] { color: var(--good); }
.gmeter.rg-meter { width: 120px; }
.rg-pct.hit + .rg-meter i { background: var(--good); }
.rg-note { display: flex; flex-direction: column; gap: 4px; }
.rg-note-k { font: 600 13px var(--sans); color: var(--muted); }
.rg-note textarea { min-height: 56px; resize: vertical; font: 14px/1.4 var(--sans); }
.rg.off .rg-score, .rg.off .tally { opacity: .35; pointer-events: none; }
.rv-rows { background: var(--panel); border-radius: 8px; }
.rv-rows > * + * { border-top: 1px solid var(--line); }
.rv-rows .goal-row { display: grid; grid-template-columns: 120px minmax(0, 1fr) auto 56px; gap: 6px 14px; align-items: center; padding: 10px 14px; border-top: 0; }
.rv-rows > .goal-row + .goal-row { border-top: 1px solid var(--line); }
.goal-row .gr-hero { font-size: 14px; }
.goal-row .gr-title { font-weight: 600; }
.goal-row .gr-note, .goal-row .split { grid-column: 1 / -1; }
.goal-row .gr-note[open] summary { margin-bottom: 6px; }
.counts { display: flex; align-items: center; gap: 6px; }
.tally { display: inline-flex; align-items: center; gap: 4px; height: 34px; padding: 0 10px; background: var(--raise); border: 1px solid var(--line-2); border-radius: 4px; font: 600 14px var(--sans); cursor: pointer; }
.tally:hover { background: var(--hover); }
.tally .gi { width: 14px; height: 14px; }
.tally.hit { color: var(--good); } .tally.miss { color: var(--bad); }
.counts .tally + .tally { margin-right: 6px; }
.tally-undo { font-size: 13px; margin-left: 4px; color: var(--muted); }
.counts input { width: 48px; height: 34px; text-align: center; font: 15px var(--mono); background: var(--bg); border: 1px solid var(--line-2); border-radius: 4px; color: var(--text); -moz-appearance: textfield; }
.counts input::-webkit-inner-spin-button { -webkit-appearance: none; }
.rv-rows .ratio { font-size: 15px; min-width: 0; }
.rv-rows .cue-row { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px 16px; align-items: center; padding: 10px 14px; border-top: 0; }
.rv-rows > .cue-row + .cue-row { border-top: 1px solid var(--line); }
.cue-row .cr-main { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.cue-row [data-narrow] { grid-column: 1 / -1; }
.grades-seg label { width: 40px; height: 34px; padding: 0; justify-content: center; }
.gi { width: 16px; height: 16px; flex: none; }
.glegend-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; font-size: 13px; color: var(--muted); }
.glegend-list li { display: flex; gap: 8px; align-items: flex-start; }
.glegend-list li .gi { margin-top: 2px; }
.glegend-list b { color: var(--text); font-weight: 600; }
.gr-missed .gi { color: var(--bad); } .gr-late .gi { color: var(--late); } .gr-applied .gi { color: var(--text); } .gr-automatic .gi { color: var(--good); } .gr-not_seen .gi { color: var(--faint); }
.grades-seg label .gi { color: var(--muted); }
.grades-seg label:hover .gi { color: var(--text); }
.grades-seg label.gr-missed:has(input:checked) .gi { color: var(--bad); }
.grades-seg label.gr-late:has(input:checked) .gi { color: var(--late); }
.grades-seg label.gr-applied:has(input:checked) .gi { color: var(--text); }
.grades-seg label.gr-automatic:has(input:checked) .gi { color: var(--good); }
.grades-seg label.gr-not_seen:has(input:checked) .gi { color: var(--muted); }
.if-row { display: flex; gap: 10px; align-items: flex-start; }
.if-row > .cue-k, .if-row > label.cue-k { flex: 0 0 40px; font-weight: 600; font-size: 14px; padding-top: 8px; }
.if-row .field { flex: 1; }
.ifgroups.chipsel { flex: 1; display: flex; flex-direction: row; flex-wrap: wrap; gap: 6px; align-items: center; }
.ifgroups .ifgroup { display: contents; }
.ifgroups .ifgroup + .ifgroup::before { content: ""; width: 1px; height: 22px; background: var(--line-2); margin: 0 4px; }
.ifgroups label { height: 34px; padding: 0 12px; }
/* The "other hero or group" select sits with the quick picks, dashed
   until it holds a pick, then marked like a picked chip. */
.ifgroups select.more { height: 34px; max-width: 150px; padding: 0 8px; border: 1px dashed var(--line-2); border-radius: 3px; background: var(--bg); color: var(--muted); font: 600 13px var(--sans); cursor: pointer; }
.ifgroups select.more:has(option:checked:not([value=""])) { border-style: solid; border-color: var(--accent-2); background: var(--accent-2-soft); color: var(--text); }
.ifgroups select.more option, .ifgroups select.more optgroup { color: var(--text); background: var(--panel); }
@media (max-width: 640px) { .rg-body { grid-template-columns: minmax(0, 1fr); } .rg-score { flex-direction: row; flex-wrap: wrap; align-items: center; min-width: 0; gap: 8px 12px; } .rg-change { align-items: stretch; width: 100%; min-width: 0; } .rg-change summary { align-self: flex-start; } .rg-change select { width: 100%; max-width: 100%; min-width: 0; } .rv-rows .goal-row { grid-template-columns: minmax(0, 1fr) auto; } .rv-rows .goal-row .what { grid-column: 1 / -1; } }
.lesson > details > summary.btn { align-self: flex-start; }
/* The first row under a section heading doesn't need its own rule. */
.panel-h + .goal-row, .panel-h + .cue-row, .panel-h + .opt, .panel-h + .card { border-top: 0; }
/* Color roles shared by the app and the home previews: the If/Then keys
   and cue sentences are blue, goal titles are plain text with an amber meter. */
.cue-k, dl.kv.cue dt { color: var(--accent-2); }
.streak { display: inline-flex; align-items: center; gap: 4px; vertical-align: middle; margin-right: 8px; }
.streak i { width: 8px; height: 8px; border-radius: 50%; border: 1px solid var(--accent-2-line); }
.streak i.on { background: var(--accent-2); border-color: var(--accent-2); }
/* Progress tab: sections split by space and a hairline; stats as plain
   numbers, charts as thin marks on the page surface (no boxes). */
.pgroup { display: flex; flex-direction: column; gap: 12px; padding-top: 18px; border-top: 1px solid var(--line); }
figure.mix { margin: 0; display: flex; flex-direction: column; gap: 6px; }
figure.mix svg { width: 100%; max-width: 760px; height: auto; display: block; }
svg rect:hover, svg circle:hover { opacity: .8; }
.mix details summary { cursor: pointer; color: var(--muted); }
table.flags td:first-child .tag { margin-right: 8px; }
table.flags td:nth-child(2) { max-width: 420px; }
ol.slip { list-style: none; margin: 0; padding: 0; }
ol.slip li { display: grid; grid-template-columns: minmax(0, 1fr) 64px 40px; grid-template-areas: "who bar p" "n n n"; gap: 2px 10px; align-items: center; padding: 8px 0; border-top: 1px solid var(--line); }
ol.slip li:first-child { border-top: 0; }
table.sitting { max-width: 760px; } table.sitting tr.faint td { color: var(--faint); }

/* Practice plan (/plan): goal lines, live cues, backlog. */
.pp { display: flex; flex-direction: column; gap: 32px; }
.pp-sec { display: flex; flex-direction: column; gap: 10px; }
.pp-sec h2 .count { font: 500 14px var(--mono); color: var(--faint); margin-left: 6px; }
.pp-sec .lead { margin: 0; font-size: 14px; color: var(--muted); max-width: 62ch; }
.pp-sub { font: 600 12px var(--sans); letter-spacing: .04em; text-transform: uppercase; color: var(--faint); margin: 10px 0 0; display: flex; gap: 10px; align-items: baseline; }
.pp-sub span { text-transform: none; letter-spacing: 0; font-weight: 400; font-size: 13px; }
.pp-note { font-size: 14px; background: var(--panel); border-radius: 6px; padding: 10px 14px; }
.pp-top { display: flex; flex-direction: column; gap: 14px; margin-bottom: 8px; }
.pp-pick { display: flex; gap: 10px; align-items: end; flex-wrap: wrap; }
.pp-pick label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--muted); }
.pp-pick select { min-width: 240px; }
.pp-tabs { display: flex; gap: 8px; flex-wrap: wrap; }
.pp-tabs a { display: inline-flex; align-items: center; gap: 8px; height: 40px; padding: 0 14px 0 6px; border: 1px solid var(--line-2); border-radius: 4px; color: var(--muted); font-size: 14px; font-weight: 600; text-decoration: none; }
.pp-tabs a.on { background: var(--hover); color: var(--text); box-shadow: inset 0 -2px 0 var(--accent); }
.pp-tabs .portrait { width: 28px; height: 28px; }
.pp-tabs a.pp-all { padding-left: 14px; }
.pp-tabs .pt-s { display: none; }
@media (max-width: 560px) {
  .pp-tabs { gap: 6px; }
  .pp-tabs a { height: 38px; padding: 0 5px; gap: 6px; }
  .pp-tabs .pt-n { display: none; }
  .pp-tabs .pt-l { display: none; }
  .pp-tabs .pt-s { display: inline; }
  .pp-tabs a.pp-all { padding: 0 10px; }
}
.pp-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
.pp-head h2 { margin: 0; }
.pp-acts { display: flex; gap: 8px; }
.pp-lens { align-self: flex-start; } .pp-lens .faint { margin-left: 4px; }
.pg { display: grid; grid-template-columns: 150px minmax(0, 1fr) auto; gap: 6px 14px; align-items: center; padding: 12px 0; border-top: 1px solid var(--line); }
.pg.pa { grid-template-columns: 150px minmax(0, 1fr) 210px 230px 190px auto; }
.pa-list { display: flex; flex-direction: column; }
.goal-panel .pa-focus { padding: 12px 0; margin: 0; background: none; border-radius: 0; }
.pa-focus { min-width: 0; display: flex; flex-direction: column; gap: 10px; padding: 22px 24px; margin: 4px 0 8px; background: var(--panel); border-radius: 8px; }
.pa-via { grid-column: 1 / -1; display: flex; flex-wrap: nowrap; align-items: center; gap: 6px; }
.pa-arrow { width: 24px; text-align: center; color: var(--faint); font-size: 16px; line-height: 1; }
.pa-faces { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.pa-hero { display: inline-flex; }
.pa-top { display: grid; grid-template-columns: 150px minmax(0, 1fr) auto; gap: 8px 16px; align-items: start; }
.pa-focus .ti > a { font: 600 22px/1.25 var(--display); color: var(--text); text-decoration: none; }
.pa-focus .ti > a:hover { text-decoration: underline; }
.pg-none { margin: 0; grid-column: 1 / -1; }
.pg.pa .pg-none { grid-column: 3 / 6; }
.pa-body { display: grid; grid-template-columns: 260px minmax(0, 1fr) 230px; gap: 10px 28px; align-items: start; }
.pa-focus .pace-chart { width: 100%; max-width: 440px; height: auto; }
.pa-focus .pgm .num { font-size: 15px; }
.pa-focus .pgn { font-size: 15px; }
.pg.pq { grid-template-columns: 150px minmax(0, 1fr) 190px 200px auto; }
.pg.pq .pace-chart { width: 200px; height: auto; }
.pg .sc { display: flex; flex-direction: column; gap: 4px; align-items: flex-start; font-size: 13px; color: var(--muted); }
.pg .ti > a { font-weight: 600; color: var(--text); text-decoration: none; }
.pg .ti > a:hover { text-decoration: underline; }
.pg .meta { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-top: 3px; }
.pgn { display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
.pg .rt { display: flex; gap: 8px; align-items: center; justify-content: flex-end; }
.pg .rt form { margin: 0; }
.mv { display: inline-flex; flex-direction: column; gap: 2px; }
.mvb { width: 30px; height: 19px; padding: 0; border: 1px solid var(--line-2); border-radius: 3px; background: transparent; color: var(--muted); font-size: 9px; cursor: pointer; }
.mvb:disabled { opacity: .3; cursor: default; }
.mvb:hover:not(:disabled) { border-color: var(--accent); color: var(--text); }
.pp-cue { display: grid; grid-template-columns: 112px minmax(0, 1fr) auto; gap: 12px; align-items: baseline; padding: 8px 0; border-top: 1px solid var(--line); }
.pp-cue .a { font-size: 13px; color: var(--muted); }
.pp-cue .tx { font-size: 15px; }
.pp-cue.sg { grid-template-columns: 64px minmax(0, 1fr) auto; align-items: start; }
.pp-cue.sg .sg-from, .pp-cue.sg .sg-note { display: block; margin-top: 2px; }
.pp-cue.sg .sg-note { font-style: italic; }
.pp-cue.sg .act { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; justify-content: flex-end; }
.pp-cue.sg .act form { display: contents; }
.give-find .sp { flex: 1 1 320px; max-width: 520px; }
.give-or { margin: 0 0 4px; }
.pp-cue .tx a { color: var(--text); text-decoration: none; }
.pp-cue .tx a:hover { text-decoration: underline; }
.pp-cue .act { display: flex; gap: 12px; font-size: 13px; }
.pp-cue .act form { margin: 0; }
.pager { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding-top: 10px; border-top: 1px solid var(--line); }
.pager .pgr { display: inline-flex; gap: 8px; }
.pager .off { opacity: .4; }
@media (max-width: 1180px) { .pa-body { grid-template-columns: 260px minmax(0, 1fr); } .pa-body .pgn { grid-column: 1 / -1; } .pg.pq { grid-template-columns: 150px minmax(0, 1fr) 190px auto; } .pg.pq .pgc { display: none; } .pg.pa { grid-template-columns: 150px minmax(0, 1fr) 210px auto; } .pg.pa .pgc { grid-column: 2; } .pg.pa .pgn { grid-column: 3; } }
@media (max-width: 640px) {
  .pg, .pg.pa, .pg.pq, .pa-top, .pa-body { grid-template-columns: minmax(0, 1fr); }
  .pa-focus { padding: 16px; }
  .pg.pq .pgc { display: block; }
  .pg.pa .pgc, .pg.pa .pgn { grid-column: auto; }
  .pg .rt { justify-content: flex-start; }
  .pp-cue, .pp-cue.sg { grid-template-columns: 1fr; gap: 6px; }
  .pp-cue.sg .act { justify-content: flex-start; }
}
.pace-chart { width: 220px; height: 56px; display: block; }
.pc-target { stroke: var(--text); stroke-width: 1; opacity: .5; }
.pc-dot { fill: var(--off); }
.pc-line { fill: none; stroke: var(--accent); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.pbar { white-space: nowrap; }
.pbar + .pbar { margin-top: 10px; }
.pbar .pb-l { display: inline-block; width: 58px; font-size: 12px; color: var(--muted); }
.pace-n { display: flex; flex-direction: column; gap: 2px; }
.pace-k { font-weight: 600; color: var(--muted); display: inline-flex; align-items: center; gap: 6px; }
.pace-k.on { color: var(--accent); } .pace-k.done { color: var(--good); }
.pace-k .gi { width: 15px; height: 15px; }
@media (max-width: 640px) { .overview thead, .overview th:nth-child(4), .overview td:nth-child(4) { display: none; }
  .overview, .overview tbody { display: block; }
  .overview tr { display: grid; grid-template-columns: 1fr; gap: 6px; padding: 14px 12px; border-top: 1px solid var(--line); }
  .overview tr:first-child { border-top: 0; }
  .overview td { display: block; padding: 0; border: 0; }
  .overview td:nth-child(5) .pace-n { flex-direction: row; flex-wrap: wrap; gap: 2px 10px; } .pace-table:not(.overview) th:nth-child(2), .pace-table:not(.overview) td:nth-child(2), .pace-table:not(.overview) th:nth-child(4), .pace-table:not(.overview) td:nth-child(4) { display: none; }
  table.flags thead { display: none; }
  table.flags, table.flags tbody { display: block; }
  table.flags tr { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px 12px; padding: 10px 12px; border-top: 1px solid var(--line); }
  table.flags tr:first-child { border-top: 0; }
  table.flags td { padding: 0; border: 0; max-width: none; }
  table.flags td:nth-child(2) { grid-column: 1 / -1; grid-row: 2; }
  table.sitting th:nth-child(2), table.sitting td:nth-child(2) { display: none; } }

/* Skip link: first tab stop, visible only when focused. */
.skip { position: absolute; left: 8px; top: -48px; z-index: 50; padding: 10px 14px; background: var(--accent); color: var(--bg); font-weight: 600; border-radius: 4px; text-decoration: none; }
.skip:focus { top: 8px; }
main { display: flex; flex-direction: column; gap: 24px; min-width: 0; }
main:focus { outline: none; }
.error:focus { outline: 2px solid var(--err); outline-offset: 2px; }
/* Touch screens: 16px fields stop iOS zooming in on focus; plan buttons get a real tap target. */
@media (pointer: coarse) {
  input:not([type=checkbox]):not([type=radio]):not([type=hidden]), select, textarea { font-size: 16px; }
  .mvb { width: 40px; height: 32px; font-size: 11px; }
  .mv { gap: 4px; }
  button.linkish { min-height: 36px; padding: 6px 4px; }
}
/* Utility classes for what used to be inline style attributes. !important keeps the
   old behavior: an inline style beat every rule, so these must too. */
.u-accent-b { font-weight:600 !important; color:var(--accent) !important; }}
.u-actions { margin-top:28px !important; display:flex !important; gap:14px !important; align-items:center !important; flex-wrap:wrap !important; }}
.u-c-accent { color:var(--accent) !important; }}
.u-c-text { color:var(--text) !important; }}
.u-col10 { display:flex !important; flex-direction:column !important; gap:10px !important; }}
.u-col10-mb12 { flex-direction:column !important; gap:10px !important; margin-bottom:12px !important; }}
.u-col12 { display:flex !important; flex-direction:column !important; gap:12px !important; }}
.u-col2 { display:flex !important; flex-direction:column !important; gap:2px !important; min-width:0 !important; }}
.u-col8 { display:flex !important; flex-direction:column !important; gap:8px !important; }}
.u-cue-key { color:var(--accent-2) !important; font-weight:600 !important; }}
.u-end-nowrap { align-items:flex-end !important; flex-wrap:nowrap !important; }}
.u-fb220 { flex-basis:220px !important; }}
.u-flex-none { flex:none !important; }}
.u-fw4 { font-weight:400 !important; }}
.u-gap-10-20 { gap:10px 20px !important; }}
.u-gap10 { gap:10px !important; }}
.u-gap10-wrap { gap:10px !important; flex-wrap:wrap !important; }}
.u-gap14 { gap:14px !important; }}
.u-gap16 { gap:16px !important; }}
.u-gap16-end { gap:16px !important; align-items:flex-end !important; }}
.u-gap4 { gap:4px !important; }}
.u-gap4-mb4 { gap:4px !important; margin-bottom:4px !important; }}
.u-gap6 { gap:6px !important; }}
.u-gap6-end-nowrap { gap:6px !important; justify-content:flex-end !important; flex-wrap:nowrap !important; }}
.u-gap6-mb4 { gap:6px !important; margin-bottom:4px !important; }}
.u-gap8 { gap:8px !important; }}
.u-gap8-mt10 { gap:8px !important; margin-top:10px !important; }}
.u-gap8-my12 { gap:8px !important; margin:12px 0 !important; }}
.u-grid-240 { display:grid !important; grid-template-columns:repeat(auto-fit,minmax(240px,1fr)) !important; gap:20px !important; }}
.u-inline { display:inline !important; }}
.u-jc-end { justify-content:flex-end !important; }}
.u-jc-start { justify-content:flex-start !important; }}
.u-lead { font-size:16px !important; font-weight:600 !important; color:var(--text) !important; }}
.u-list-indent { margin:10px 0 0 !important; padding-left:18px !important; }}
.u-m0 { margin:0 !important; }}
.u-mb12 { margin-bottom:12px !important; }}
.u-minw140 { min-width:140px !important; }}
.u-mt12 { margin-top:12px !important; }}
.u-mt4 { margin-top:4px !important; }}
.u-mt6 { margin-top:6px !important; }}
.u-mt8 { margin:8px 0 0 !important; }}
.u-mw100 { max-width:100px !important; }}
.u-mw240 { max-width:240px !important; }}
.u-mw320 { max-width:320px !important; }}
.u-mw420 { max-width:420px !important; }}
.u-mw480 { max-width:480px !important; }}
.u-mw640 { max-width:640px !important; }}
.u-my4 { margin:4px 0 !important; }}
.u-nowrap { white-space:nowrap !important; }}
.u-rule-top { padding-top:12px !important; border-top:1px solid var(--line) !important; }}
.u-scroll-x { overflow-x:auto !important; }}
.u-self-start { align-self:flex-start !important; }}
.u-upper { text-transform:uppercase !important; }}
.u-w110 { width:110px !important; }}
.u-w130 { width:130px !important; }}
.u-w150 { width:150px !important; }}
.u-w170 { width:170px !important; }}
.u-w190 { width:190px !important; }}
.u-w200 { width:200px !important; }}
.u-w220 { width:220px !important; }}
.u-w230 { width:230px !important; }}
.u-wrap { flex-wrap:wrap !important; }}
`;