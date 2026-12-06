// Times are stored as UTC ISO text; forms and pages use the user's zone.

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

// "Thu 3 Dec, 21:40" in tz.
export function fmtDateTime(iso, tz) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
}

// Two short lines for tables: "3 Dec" (with the year when it isn't this
// year's) and "Thu 21:40".
export function fmtPlayed(iso, tz, nowMs = Date.now()) {
  if (!iso) return { day: "", time: "" };
  const d = new Date(iso);
  const year = (x) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric" }).format(x);
  const day = new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "short", ...(year(d) !== year(new Date(nowMs)) ? { year: "numeric" } : {}) }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return { day, time };
}

export function fmtDate(iso, tz) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}
