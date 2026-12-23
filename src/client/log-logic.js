// Decisions in the log form (log-form.js) as plain functions, unit tested in
// test/log-logic.test.js.

// The choices a hero row offers for the map picked: a map's sides or
// sub-maps, or Stadium's rounds once a map is picked. Nothing without a map.
export const partsFor = ({ stadium, map, rounds }) => (stadium ? (map ? rounds : []) : map ? map.parts : []);
export const partsKey = (list) => list.map((p) => p.slug).join(",");

// Rows can be removed and re-added in any order; field names are numbered by
// the order the rows show before sending.
export const renumber = (name, i) => name.replace(/^(hero|parts|pv)_\d+$/, `$1_${i}`);

// Stadium is always 5v5 role queue.
export const isFiveVFive = (labelText) => /5v5/i.test(labelText);

// "2026-12-23T14:05" in the given time zone, for the Played field.
export function localInputValue(date, timeZone) {
  const p = {};
  for (const x of new Intl.DateTimeFormat("en-CA", { timeZone: timeZone || undefined, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(date)) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}T${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
}
