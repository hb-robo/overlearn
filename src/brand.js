// The Overlearn mark is the "O" in the wordmark: a heavy ring (cap height,
// stroke weight of the Plex Sans 600 stems) cut by a slanted slot, with an
// amber check passing through it. The slot edges run parallel to the check's
// long stem and the ends are flat, like a font terminal. Practice past
// correct. This file is the source for the header, favicon, app icons and
// link-preview images; scripts/build-brand.mjs renders the last three into
// public/. Change the mark here, then run `npm run brand` and commit what
// it writes.
//
// Drawn on a 64x64 grid (content spans about 1..64). The ring is the text
// color, the check is the amber accent.
export const MARK_PATHS = `<defs><mask id="ob" maskUnits="userSpaceOnUse" x="-20" y="-20" width="104" height="104"><rect x="-20" y="-20" width="104" height="104" fill="#fff"/><path d="M31 41 L66 -1" stroke="#000" stroke-width="22" fill="none"/></mask></defs><circle cx="32" cy="32" r="26" fill="none" stroke="#E8E6E1" stroke-width="10" mask="url(#ob)"/><path d="M19 29 L31 41 L60 6" fill="none" stroke="#F2A541" stroke-width="10" stroke-linejoin="miter"/>`;

// The O in the top bar wordmark, sized to the text by .brand .mark (style.js).
export const MARK_SVG = `<svg class="mark" viewBox="0 0 64 64" aria-hidden="true">${MARK_PATHS}</svg>`;

// Mark on a rounded tile: favicon.svg and the in-image logo.
export const tileSvg = ({ r = 14, bg = "#1A2029" } = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="${r}" fill="${bg}"/><g transform="translate(9.2 9.2) scale(.72)">${MARK_PATHS}</g></svg>`;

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
