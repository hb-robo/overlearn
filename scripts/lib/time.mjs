// Time-zone helpers with no dependencies: Intl knows every IANA zone.

// "2026-11-20T18:04:00Z": the data plan stores UTC as ISO 8601 without millis.
export const isoUtc = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

// The calendar date (YYYY-MM-DD) of an instant in a time zone.
export const localDate = (ms, tz) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(ms));

// How far the zone's wall clock is ahead of UTC at an instant, in ms.
function offsetMs(ms, tz) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]),
  );
  const wall = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return wall - Math.floor(ms / 1000) * 1000;
}

// The UTC instant of a wall-clock time (date + hour) in a zone. Checked twice
// so a date on which the clocks change still lands on the right hour.
export function zonedToUtc(date, hour, tz) {
  const [y, m, d] = date.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d, hour);
  const first = wall - offsetMs(wall, tz);
  return wall - offsetMs(first, tz);
}
