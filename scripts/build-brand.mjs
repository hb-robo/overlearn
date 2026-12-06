// Renders the favicon, app icons and link-preview images from src/brand.js
// into public/ (served by Workers Static Assets), and writes
// src/brand-version.js so page tags point at fresh URLs.
//
//   npm run brand
//
// Needs Playwright with Chromium (npx playwright install chromium). Fonts
// come from Google Fonts through curl, which also works behind proxies
// that block the browser.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { MARK_PATHS, OG_IMAGES, tileSvg } from "../src/brand.js";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = new URL("../public/", import.meta.url);
const file = (p) => new URL(p, out);
mkdirSync(file("og/"), { recursive: true });

const FONTS = "https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600&family=IBM+Plex+Sans:wght@600&family=IBM+Plex+Mono:wght@500&family=Barlow+Semi+Condensed:wght@600&display=block";
const curl = (url) => execFileSync("curl", ["-sfL", "-A", "Mozilla/5.0 (X11; Linux x86_64) Chrome/124", url], { maxBuffer: 1 << 26 });

const C = { bg: "#12161C", panel: "#1A2029", line: "#252E3A", text: "#E8E6E1", soft: "#C3C9D1", muted: "#9AA3AF", faint: "#6B7685", amber: "#F2A541", blue: "#7FB8E6" };

// ---- icons ----
const ICONS = [
  // [file, size, svg]. The apple-touch icon is full-bleed: iOS rounds it.
  ["icon-512.png", 512, tileSvg({ r: 0 })],
  ["icon-192.png", 192, tileSvg({ r: 0 })],
  ["apple-touch-icon.png", 180, tileSvg({ r: 0 })],
  // Maskable: Android crops to its own shape, keeping the middle 80%.
  ["icon-maskable-512.png", 512, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${C.panel}"/><g transform="translate(9.6 9.6) scale(.7)">${MARK_PATHS}</g></svg>`],
  ["favicon-32.png", 32, tileSvg()],
  ["favicon-16.png", 16, tileSvg({ r: 3 })],
];

// ---- link previews (1200x630) ----
const css = `${curl(FONTS)}
* { box-sizing: border-box; margin: 0; }
body { width: 1200px; height: 630px; background: ${C.bg}; color: ${C.text}; font: 400 24px/1.4 Barlow, sans-serif; padding: 64px 72px; display: flex; flex-direction: column; overflow: hidden; }
.top { display: flex; align-items: center; gap: 16px; }
.top svg { width: 52px; height: 52px; }
.word { font: 600 26px "Barlow Semi Condensed"; letter-spacing: .14em; text-transform: uppercase; }
.word b { color: ${C.amber}; font-weight: 600; }
.top .where { margin-left: auto; color: ${C.faint}; font: 500 22px Barlow; }
h1 { font: 600 92px/1.02 "IBM Plex Sans"; letter-spacing: -.015em; margin-top: 56px; }
h1.sm { font-size: 72px; }
h1 .alt { color: ${C.blue}; }
.lede { margin-top: 22px; color: ${C.soft}; font-size: 28px; max-width: 980px; }
.foot { margin-top: auto; display: flex; gap: 56px; padding-top: 28px; border-top: 2px solid ${C.line}; }
.foot > div { flex: 1; display: flex; flex-direction: column; gap: 8px; }
.k { font: 600 20px Barlow; color: ${C.amber}; }
.cue .k { color: ${C.blue}; }
.t { font: 600 30px/1.25 Barlow; }
.meter { height: 5px; background: ${C.line}; border-radius: 3px; position: relative; margin-top: 8px; }
.meter i { position: absolute; inset: 0 auto 0 0; width: 70%; background: ${C.amber}; border-radius: 3px; }
.meter b { position: absolute; top: -5px; bottom: -5px; left: 80%; width: 3px; background: ${C.text}; }
.ifthen { display: grid; grid-template-columns: 60px 1fr; gap: 4px 12px; font: 500 28px/1.3 Barlow; }
.ifthen span:nth-child(odd) { color: ${C.blue}; font: 600 22px/1.6 Barlow; }
.topics { margin-top: auto; display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 18px 40px; padding-top: 28px; border-top: 2px solid ${C.line}; font: 600 28px Barlow; color: ${C.blue}; }
.alias { margin-top: auto; display: flex; gap: 48px; padding-top: 28px; border-top: 2px solid ${C.line}; font: 500 28px Barlow; }
.alias span { color: ${C.faint}; }
.alias code { font: 500 26px "IBM Plex Mono", monospace; color: ${C.amber}; margin-right: 12px; }
`;
const top = (where = "") => `<div class="top"><svg viewBox="0 0 64 64">${MARK_PATHS}</svg><span class="word">Over<b>learn</b></span>${where && `<span class="where">${where}</span>`}</div>`;

const OG = {
  home: `${top()}
<h1>Practice past <span class="alt">correct.</span></h1>
<p class="lede">One habit at a time: a goal for every match, checked in the replay, and lessons kept until they come without thinking.</p>
<div class="foot">
  <div><span class="k">Goal on any hero</span><span class="t">Get to cover before every reload</span><div class="meter"><i></i><b></b></div></div>
  <div class="cue"><span class="k">Cue</span><div class="ifthen"><span>If</span><span>As Ana, with Genji</span><span>Then</span><span>save Nano for his Dragonblade</span></div></div>
</div>`,
  methods: `${top("Methods")}
<h1 class="sm">The research behind each part</h1>
<p class="lede">What the studies on skill learning show, where they apply to a competitive game, and what they don't show.</p>
<div class="topics"><span>Process goals</span><span>If-then plans</span><span>Overlearning</span><span>Spaced review</span><span>Structured review</span><span>Mood check-ins</span></div>`,
  reference: `${top("Reference")}
<h1 class="sm">Heroes, maps, modes and patches</h1>
<p class="lede">The names the quick log and cues match against, with the shorthand each one accepts and the patches that wiped replay codes.</p>
<div class="alias"><div><code>rein</code><span>Reinhardt</span></div><div><code>hog</code><span>Roadhog</span></div><div><code>sig</code><span>Sigma</span></div><div><code>ram</code><span>Ramattra</span></div></div>`,
};

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
const hashes = {};
const save = (name, buf) => { writeFileSync(file(name), buf); hashes[name] = createHash("sha256").update(buf).digest("hex").slice(0, 10); };

for (const [name, size, svg] of ICONS) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>*{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  save(name, await page.screenshot({ omitBackground: true }));
}
for (const [key, body] of Object.entries(OG)) {
  await page.setViewportSize({ width: 1200, height: 630 });
  await page.setContent(`<!doctype html><style>${css}</style><body>${body}</body>`);
  await page.evaluate(() => document.fonts.ready);
  save(OG_IMAGES[key].path.slice(1), await page.screenshot());
}
await browser.close();

// favicon.ico: an ICO directory holding the 16 and 32 PNGs as they are.
const pngs = [16, 32].map((s) => [s, readFileSync(file(`favicon-${s}.png`))]);
const head = Buffer.alloc(6 + 16 * pngs.length);
head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
let at = head.length;
pngs.forEach(([s, png], i) => {
  const o = 6 + 16 * i;
  head[o] = s; head[o + 1] = s; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(png.length, o + 8); head.writeUInt32LE(at, o + 12);
  at += png.length;
});
save("favicon.ico", Buffer.concat([head, ...pngs.map(([, p]) => p)]));
save("favicon.svg", Buffer.from(tileSvg() + "\n"));

writeFileSync(new URL("../src/brand-version.js", import.meta.url),
  `// Written by scripts/build-brand.mjs: a short content hash per file in public/.\nexport const BRAND_V = ${JSON.stringify(hashes, null, 2)};\n`);
console.log(Object.keys(hashes).join("\n"));
