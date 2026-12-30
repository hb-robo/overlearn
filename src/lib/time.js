// Times are stored as UTC ISO text; forms and pages use the user's zone.

// A gap between games or check-ins longer than this starts a new sitting.
export const SESSION_GAP_MIN = 90;

// SQL for "now" in the same ISO shape nowIso() writes.
export const NOW_SQL = "strftime('%Y-%m-%dT%H:%M:%SZ', 'now')";
export const nowIso = (ms = Date.now()) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

function parts(ms, tz) {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return p;
}

// Offset of tz from UTC at instant ms, in ms.
function offset(ms, tz) {
  const p = parts(ms, tz);
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

// UTC ISO -> "YYYY-MM-DDTHH:MM" wall time in tz (the datetime-local format).
export function toLocalInput(iso, tz) {
  if (!iso) return "";
  const p = parts(Date.parse(iso), tz);
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

// "YYYY-MM-DDTHH:MM" wall time in tz -> UTC ISO. Guess with the offset at the
// naive instant, then correct once, which settles across DST changes.
export function fromLocalInput(local, tz) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local || "");
  if (!m) return null;
  const naive = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let ms = naive - offset(naive, tz);
  ms = naive - offset(ms, tz);
  return nowIso(ms);
}

// One date format for the whole site (Hayden, 2026-12-06), the game log's:
// the day "3 Dec" (with the year only when it isn't this year's) and the
// time "Thu 21:40", 24-hour, in the player's zone. Tables show the two as
// stacked lines (whenCell in pages/layout.js); running text joins them
// with " · ". Don't format dates any other way.
export function fmtPlayed(iso, tz, nowMs = Date.now()) {
  if (!iso) return { day: "", time: "" };
  return { day: fmtDate(iso, tz, nowMs), time: new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso)) };
}

// "3 Dec · Thu 21:40".
export function fmtDateTime(iso, tz, nowMs = Date.now()) {
  if (!iso) return "";
  const { day, time } = fmtPlayed(iso, tz, nowMs);
  return `${day} · ${time}`;
}

// "3 Dec", or "3 Dec 2025" outside this year.
export function fmtDate(iso, tz, nowMs = Date.now()) {
  if (!iso) return "";
  const d = new Date(iso);
  const year = (x) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric" }).format(x);
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "short", ...(year(d) !== year(new Date(nowMs)) ? { year: "numeric" } : {}) }).format(d);
}

// "YYYY-MM-DD" of an instant in the player's zone: for counting separate
// play days, never for display.
export function localDay(iso, tz) {
  const p = parts(Date.parse(iso), tz);
  return `${p.year}-${p.month}-${p.day}`;
}

// Hour of the day (0-23) of an instant in the player's zone: for bucketing
// by time of day, never for display.
export function localHour(iso, tz) {
  return Number(parts(Date.parse(iso), tz).hour) % 24;
}

// ISO time after which an earlier read counts as stale: the latest checkpoint
// (days after the patch) that has passed. Null when no patch is known or the
// first checkpoint is still ahead.
export function staleBefore(patchMs, nowMs, checkpointDays) {
  if (patchMs == null) return null;
  const passed = checkpointDays.map((d) => patchMs + d * 86400_000).filter((t) => t <= nowMs);
  return passed.length ? new Date(Math.max(...passed)).toISOString() : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * Turns a written date's parts into YYYY-MM-DD: "2026", "February", "9" ->
 * "2026-02-09". Reads the month by its first 3 letters. Null if there is no such date.
 * @param {string} year
 * @param {string} monthName
 * @param {string} day
 * @returns {string | null}
 */
export function toIsoDate(year, monthName, day) {
  const month = MONTHS.indexOf(monthName.toLowerCase().slice(0, 3));
  if (month < 0) return null;
  // An impossible date like February 31 rolls over into the next month.
  const date = new Date(Date.UTC(Number(year), month, Number(day)));
  if (date.getUTCMonth() !== month) return null;
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}
