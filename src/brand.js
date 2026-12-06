// The Overlearn mark: an O with a bar over it (Ō, "over"). This file is the
// source for the favicon, app icons and link-preview images, which
// scripts/build-brand.mjs renders into public/. Change the mark here, then
// run `npm run brand` and commit what it writes.
//
// Drawn on a 64x64 grid. The O is the text color, the bar is the amber
// accent; on a tile they sit on --panel.
export const MARK_PATHS = `<rect x="13" y="7" width="38" height="7" rx="3.5" fill="#F2A541"/><rect x="15.5" y="21.5" width="33" height="35" rx="13" fill="none" stroke="#E8E6E1" stroke-width="7.5"/>`;

// Bare mark, for the top bar (sits on the page background).
export const MARK_SVG = `<svg class="mark" viewBox="0 0 64 64" aria-hidden="true">${MARK_PATHS}</svg>`;

// Mark on a rounded tile: favicon.svg and the in-image logo.
export const tileSvg = ({ r = 14, bg = "#1A2029" } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${r}" fill="${bg}"/>${MARK_PATHS}</svg>`;

// Link previews. Every page gets Open Graph and Twitter tags (layout.js);
// these are the defaults and the per-section images. An image path is
// relative to the site origin; the URL gets ?v= so a re-render busts the
// caches that Discord, Slack and X keep per URL.
export const SITE_DESCRIPTION =
  "Get better at a competitive game one habit at a time. Take one goal into each match, check it in the replay, and keep each lesson as an if-then cue until it comes without thinking.";

export const OG_IMAGES = {
  home: { path: "/og/home.png", alt: "Overlearn: Practice past correct. A goal and an if-then cue, as they appear in the app." },
  methods: { path: "/og/methods.png", alt: "Overlearn methods: process goals, implementation intentions, spaced retrieval, overlearning." },
  reference: { path: "/og/reference.png", alt: "Overlearn reference: heroes, maps, modes and patches." },
};
