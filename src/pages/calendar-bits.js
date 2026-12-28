// The profile's 30-day calendar (Hayden, 2026-12-10): amber fill = games
// logged that day, a bar along the bottom = share of them reviewed. Counts
// only. Pages render it from here; they don't build their own.
import { html, raw } from "../lib/html.js";
import { localDay } from "../lib/time.js";
import { CAL_DAYS, CAL_LONG } from "../data/stats/calendar.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const level = (n) => (n < 1 ? 0 : n < 2 ? 1 : n < 3 ? 2 : n < 5 ? 3 : 4);

// Calendar days (UTC-noon dates, so DST can't shift them) of the window
// ending on today in the player's zone.
function windowDays(tz, nowMs, n = CAL_DAYS) {
  const [y, m, d] = localDay(new Date(nowMs).toISOString(), tz).split("-").map(Number);
  const end = Date.UTC(y, m - 1, d, 12);
  return Array.from({ length: n }, (_, i) => new Date(end - (n - 1 - i) * 86400000));
}

// One calendar block over the last n days. Wider screens show the longer
// one, phones the 30-day one (CSS .cal-long / .cal-short).
export function calendarBlock(counts, { tz = "UTC", nowMs = Date.now(), n = CAL_DAYS, cls = "", mode = null } = {}) {
  const days = windowDays(tz, nowMs, n);
  const iso = (d) => d.toISOString().slice(0, 10);
  const today = iso(days[days.length - 1]);
  let logged = 0;
  let reviewed = 0;
  const lead = (days[0].getUTCDay() + 6) % 7; // Monday first
  const cells = [...Array(lead).fill(raw('<div class="cal-c off"></div>'))];
  for (const d of days) {
    const c = counts.get(iso(d)) ?? { n: 0, rev: 0 };
    logged += c.n;
    reviewed += c.rev;
    const label = d.getUTCDate() === 1 ? `${MONTHS[d.getUTCMonth()]} 1` : d.getUTCDate();
    const tip = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}: ${c.n ? `${c.n} ${c.n === 1 ? "game" : "games"} · ${c.rev} reviewed` : "no games"}`;
    cells.push(html`<div class="cal-c l${level(c.n)}${iso(d) === today ? " today" : ""}" title="${tip}"><span>${label}</span>${c.n ? html`<i class="cal-bar"><b style="width:${Math.round((100 * c.rev) / c.n)}%"></b></i>` : ""}</div>`);
  }
  return html`<div class="cal ${cls}${mode ? ` cal-${mode}` : ""}" role="group" aria-label="Last ${n} days">
  <h3>Last ${n} days</h3>
  <p class="cal-sub">${logged} logged · ${reviewed} reviewed</p>
  <div class="cal-g">${[..."MTWTFSS"].map((d) => html`<div class="cal-h">${d}</div>`)}${cells}</div>
  <p class="cal-key">Fill = logged · bar = share reviewed</p>
</div>`;
}

export const calendarHeatmap = (counts, opts = {}) => html`${calendarBlock(counts, { ...opts, n: CAL_LONG, cls: "cal-long" })}${calendarBlock(counts, { ...opts, n: CAL_DAYS, cls: "cal-short" })}`;
