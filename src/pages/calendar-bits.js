// The profile's 30-day calendar (Hayden, 2026-12-10): amber fill = games
// logged that day, a bar along the bottom = share of them reviewed. Counts
// only. Pages render it from here; they don't build their own.
import { html, raw } from "../lib/html.js";
import { localDay } from "../lib/time.js";
import { CAL_DAYS } from "../data/calendar.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const level = (n) => (n < 1 ? 0 : n < 2 ? 1 : n < 3 ? 2 : n < 5 ? 3 : 4);

// Calendar days (UTC-noon dates, so DST can't shift them) of the window
// ending on today in the player's zone.
function windowDays(tz, nowMs) {
  const [y, m, d] = localDay(new Date(nowMs).toISOString(), tz).split("-").map(Number);
  const end = Date.UTC(y, m - 1, d, 12);
  return Array.from({ length: CAL_DAYS }, (_, i) => new Date(end - (CAL_DAYS - 1 - i) * 86400000));
}

export function calendarHeatmap(counts, { tz = "UTC", nowMs = Date.now() } = {}) {
  const days = windowDays(tz, nowMs);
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
  return html`<div class="cal" role="group" aria-label="Last ${CAL_DAYS} days">
  <h3>Last ${CAL_DAYS} days</h3>
  <p class="cal-sub">${logged} logged · ${reviewed} reviewed</p>
  <div class="cal-g">${[..."MTWTFSS"].map((d) => html`<div class="cal-h">${d}</div>`)}${cells}</div>
  <p class="cal-key">Fill = logged · bar = share reviewed</p>
</div>`;
}
