// The decisions inside the search-and-pick boxes, as plain functions so they
// can be unit tested (test/pick-logic.test.js). combo.js does the DOM work.
import { matchNames } from "../lib/match.js";

// Suggestions for what's typed. Typing a name in full closes the list.
export function suggest(text, list) {
  const items = matchNames(text, list);
  return items.length === 1 && items[0].name === text ? [] : items;
}

// Arrow keys wrap around the suggestion list.
export const step = (hi, n, dir) => (hi + dir + n) % n;

// "Wuyang, Orisa" -> ["Wuyang", "Orisa"].
export const splitNames = (value) => value.split(",").map((s) => s.trim()).filter(Boolean);

// Adding a chip never doubles one up or adds an empty one.
export const addName = (names, name) => (name && !names.includes(name) ? [...names, name] : names);

// What a half-typed chip becomes when the form is sent: its best match, else
// the text as typed. Enter on a half-typed chip takes the match only.
export function finishTyped(text, list, { keepUnmatched }) {
  const t = text.trim();
  if (!t) return null;
  const best = matchNames(text, list)[0];
  return best ? best.name : keepUnmatched ? t : null;
}
