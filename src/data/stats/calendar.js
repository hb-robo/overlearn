import { localDay, nowIso } from "../../lib/time.js";
import { filterSql } from "./profile-summary.js";
import { MATCH_FROM } from "../log/match-sql.js";

export const CAL_DAYS = 30; // phones
export const CAL_LONG = 60; // wider screens

// Games logged and games reviewed per local day over the last CAL_LONG days,
// as a Map of "YYYY-MM-DD" -> { n, rev }. Counts only: nothing about the
// games themselves, so it is safe on a profile others can see.
export async function dayCounts(db, userId, gameId, tz, filter = null, now = nowIso()) {
  const w = filter ? filterSql(filter) : { sql: "", args: [] };
  // Two days of slack either side; the local-day filter below does the exact cut.
  const since = new Date(Date.parse(now) - (CAL_LONG + 2) * 86400000).toISOString();
  const { results } = await db
    .prepare(`SELECT m.played_at, m.reviewed_at IS NOT NULL AS rev FROM ${MATCH_FROM} WHERE m.user_id = ? AND m.game_id = ? AND m.played_at > ? AND m.played_at <= ?${w.sql}`)
    .bind(userId, gameId, since, now, ...w.args)
    .all();
  const out = new Map();
  for (const r of results) {
    const day = localDay(r.played_at, tz);
    const c = out.get(day) ?? { n: 0, rev: 0 };
    c.n += 1;
    c.rev += r.rev ? 1 : 0;
    out.set(day, c);
  }
  return out;
}
