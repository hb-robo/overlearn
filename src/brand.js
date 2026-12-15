// The Overlearn mark: an O (for Over) with a tick that breaks out of it at
// the upper right, past the ring: practice past correct. This file is the
// source for the favicon, app icons and link-preview images, which
// scripts/build-brand.mjs renders into public/. Change the mark here, then
// run `npm run brand` and commit what it writes.
//
// Drawn on a 64x64 grid. The ring is the text color, the tick is the amber
// accent; on a tile they sit on --panel.
export const MARK_PATHS = `<path d="M46 20 A20 20 0 1 0 50 34" fill="none" stroke="#E8E6E1" stroke-width="6.5" stroke-linecap="round"/><path d="M21 33 L30 42 L57 12" fill="none" stroke="#F2A541" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>`;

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
  "A practice log for the coaching you already get. Turn notes from a coach, a guide or your own VOD review into goals and cues, and track them game to game until they come without thinking.";

export const OG_IMAGES = {
  home: { path: "/og/home.png", alt: "Overlearn: over·learn, verb. To keep practicing a skill after you can already do it correctly, until it happens without thinking. A goal and an if-then cue, as they appear in the app." },
  methods: { path: "/og/methods.png", alt: "Overlearn methods: process goals, implementation intentions, spaced retrieval, overlearning." },
  reference: { path: "/og/reference.png", alt: "Overlearn reference: heroes, maps, modes and patches." },
};
