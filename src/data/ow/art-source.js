// Where Overwatch's images come from: OverFast, which serves Blizzard's own
// art (see ref-media.js, which passes them through at /media/...). OverFast
// keys match our slugs except where a row sets art_key (editable on the
// reference edit pages). Separate from the game's data: it is config for one
// art source, and a game with another source gets another file like it.
export const OVERFAST_BASE = "https://overfast-api.tekrop.fr";

export const OW_ART = {
  heroIndex: `${OVERFAST_BASE}/heroes`,
  roleIndex: `${OVERFAST_BASE}/roles`,
  map: (key) => `${OVERFAST_BASE}/static/maps/${key}.jpg`,
  // Stadium has no icon there.
  mode: (key) => (key === "stadium" ? null : `${OVERFAST_BASE}/static/gamemodes/${key}-icon.svg`),
};
