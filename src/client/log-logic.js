// Decisions in the log form (log-form.js) as plain functions, unit tested in
// test/log-logic.test.js.

// Rows can be removed and re-added in any order; field names are numbered by
// the order the rows show before sending.
export const renumber = (name, i) => name.replace(/^(hero|parts|pv|pm)_\d+$/, `$1_${i}`);

// Stadium is always 5v5 role queue.
export const isFiveVFive = (labelText) => /5v5/i.test(labelText);

// "2026-12-23T14:05" in the given time zone, for the Played field.
export function localInputValue(date, timeZone) {
  const p = {};
  for (const x of new Intl.DateTimeFormat("en-CA", { timeZone: timeZone || undefined, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(date)) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}T${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
}

// "3 Dec · Thu 21:40" from a datetime-local value (year only when not this year), like the game log.
export function whenText(value) {
  const [d, t] = value.split("T");
  const [y, m, day] = d.split("-").map(Number);
  const at = new Date(y, m - 1, day);
  const mon = at.toLocaleDateString("en-GB", { month: "short" });
  const wk = at.toLocaleDateString("en-GB", { weekday: "short" });
  return `${day} ${mon}${y === new Date().getFullYear() ? "" : ` ${y}`} · ${wk} ${t}`;
}
