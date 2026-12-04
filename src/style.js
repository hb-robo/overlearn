// Served at /app.css. Game-analytics look: dark slate, one amber accent,
// mono numerals. Colors come from the game log sketch; tokens are CSS
// variables so custom themes can swap them later.
export const CSS = `
:root {
  --bg: #12161C; --panel: #1A2029; --panel-2: #1F2732; --line: #252E3A; --line-2: #334052;
  --text: #E8E6E1; --muted: #9AA3AF; --faint: #6B7685;
  --accent: #F2A541; --good: #7CC4A0; --bad: #E58A7B; --info: #7FA7D9;
  --sans: "Barlow", "Segoe UI", system-ui, sans-serif;
  --cond: "Barlow Semi Condensed", "Barlow", "Arial Narrow", system-ui, sans-serif;
  --mono: "IBM Plex Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
}
* { box-sizing: border-box; }
html { background: var(--bg); color: var(--text); font: 15px/1.45 var(--sans); }
body { margin: 0; }
a { color: var(--text); text-decoration-color: var(--line-2); text-underline-offset: 3px; }
a:hover { color: var(--accent); text-decoration-color: var(--accent); }
header.top { display: flex; align-items: center; gap: 24px; padding: 10px 24px; border-bottom: 1px solid var(--line); background: var(--panel); }
.brand { font: 600 18px var(--cond); letter-spacing: .04em; text-transform: uppercase; text-decoration: none; }
.brand b { color: var(--accent); font-weight: 600; }
nav.main { display: flex; gap: 4px; flex: 1; }
nav.main a { padding: 6px 10px; border-radius: 4px; text-decoration: none; color: var(--muted); font: 500 14px var(--cond); letter-spacing: .06em; text-transform: uppercase; }
nav.main a.on, nav.main a:hover { color: var(--text); background: var(--panel-2); }
nav.main a.on { box-shadow: inset 0 -2px 0 var(--accent); }
.who { color: var(--faint); font-size: 13px; display: flex; gap: 10px; align-items: center; }
main { max-width: 1080px; margin: 0 auto; padding: 24px; }
h1 { font: 600 24px var(--cond); letter-spacing: .02em; margin: 0 0 4px; }
h2 { font: 600 14px var(--cond); letter-spacing: .1em; text-transform: uppercase; color: var(--muted); margin: 28px 0 8px; }
.sub { color: var(--muted); margin: 0 0 16px; }
.bar { display: flex; gap: 12px; align-items: center; justify-content: space-between; flex-wrap: wrap; margin-bottom: 16px; }
.tabs { display: flex; gap: 2px; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: 2px; }
.tabs a { padding: 4px 10px; border-radius: 4px; text-decoration: none; color: var(--muted); font-size: 13px; }
.tabs a.on { background: var(--panel-2); color: var(--text); }
table { width: 100%; border-collapse: collapse; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
th { text-align: left; font: 500 12px var(--cond); letter-spacing: .1em; text-transform: uppercase; color: var(--faint); padding: 8px 12px; border-bottom: 1px solid var(--line); }
td { padding: 8px 12px; border-bottom: 1px solid var(--line); vertical-align: top; }
tr:last-child td { border-bottom: 0; }
tbody tr:hover { background: var(--panel-2); }
.num { font-family: var(--mono); font-variant-numeric: tabular-nums; }
.r { text-align: right; }
.muted { color: var(--muted); } .faint { color: var(--faint); }
.tag { display: inline-block; font: 500 11px var(--mono); padding: 1px 6px; border-radius: 3px; border: 1px solid var(--line-2); color: var(--muted); white-space: nowrap; }
.tag.accent { color: var(--accent); border-color: var(--accent); }
.tag.good { color: var(--good); border-color: #3c5a4c; }
.tag.bad { color: var(--bad); border-color: #6a4039; }
.tag.info { color: var(--info); border-color: #3d5068; }
.hero { white-space: nowrap; }
.hero + .hero::before { content: " · "; color: var(--faint); }
.card { background: var(--panel); border: 1px solid var(--line); border-radius: 6px; padding: 16px; }
.grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 16px; }
dl.kv { display: grid; grid-template-columns: max-content 1fr; gap: 6px 16px; margin: 0; }
dl.kv dt { color: var(--faint); font-size: 13px; } dl.kv dd { margin: 0; }
.cue .if { color: var(--muted); } .cue .if::before { content: "IF "; color: var(--faint); font: 500 11px var(--mono); }
.cue .then::before { content: "THEN "; color: var(--accent); font: 500 11px var(--mono); }
.pct { font-family: var(--mono); }
.meter { height: 4px; background: var(--line); border-radius: 2px; margin-top: 4px; position: relative; min-width: 80px; }
.meter i { position: absolute; inset: 0 auto 0 0; background: var(--accent); border-radius: 2px; }
.meter b { position: absolute; top: -3px; bottom: -3px; width: 2px; background: var(--text); }
.note { white-space: pre-wrap; color: var(--muted); }
form.edit { display: grid; gap: 14px; max-width: 760px; }
label { display: grid; gap: 4px; font-size: 13px; color: var(--muted); }
.row { display: flex; gap: 12px; flex-wrap: wrap; } .row > * { flex: 1; min-width: 140px; }
input, select, textarea, button { font: inherit; color: var(--text); }
input, select, textarea { background: var(--bg); border: 1px solid var(--line-2); border-radius: 4px; padding: 7px 9px; width: 100%; }
input[type=checkbox], input[type=radio] { width: auto; accent-color: var(--accent); }
input:focus, select:focus, textarea:focus { outline: 2px solid var(--accent); outline-offset: -1px; border-color: transparent; }
textarea { min-height: 64px; resize: vertical; }
.check { display: flex; gap: 8px; align-items: center; color: var(--text); font-size: 14px; }
button, .btn { display: inline-block; background: var(--panel-2); border: 1px solid var(--line-2); border-radius: 4px; padding: 7px 14px; cursor: pointer; text-decoration: none; font-size: 14px; }
button.primary, .btn.primary { background: var(--accent); border-color: var(--accent); color: #12161C; font-weight: 600; }
button.danger { color: var(--bad); border-color: #6a4039; background: transparent; }
button.link { background: none; border: 0; padding: 0; color: var(--faint); text-decoration: underline; font-size: 13px; }
fieldset { border: 1px solid var(--line); border-radius: 6px; padding: 12px 14px; display: grid; gap: 10px; }
legend { padding: 0 6px; font: 500 12px var(--cond); letter-spacing: .1em; text-transform: uppercase; color: var(--faint); }
.heroes-edit .row { align-items: end; }
.error { border: 1px solid var(--bad); color: var(--bad); background: #2a1d1d; border-radius: 6px; padding: 10px 14px; }
.notice { border: 1px solid var(--line-2); color: var(--muted); border-radius: 6px; padding: 10px 14px; }
.affect { display: grid; grid-template-columns: auto repeat(5, 36px); gap: 4px; align-items: center; justify-content: start; font-size: 12px; color: var(--faint); }
.affect label { display: block; width: 36px; height: 36px; border: 1px solid var(--line-2); border-radius: 4px; position: relative; cursor: pointer; }
.affect input { position: absolute; opacity: 0; inset: 0; margin: 0; cursor: pointer; }
.affect label:has(input:checked) { background: var(--accent); border-color: var(--accent); }
.affect .ax { text-align: right; padding-right: 6px; }
.more { margin-top: 12px; }
.actions { display: flex; gap: 8px; }
.login { max-width: 360px; margin: 10vh auto; }
.empty { padding: 32px; text-align: center; color: var(--faint); }
`;
