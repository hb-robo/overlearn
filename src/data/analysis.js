// Analysis: under which conditions a player's cues and goals tend to go
// well, per role. Same ground rules as Progress (process only, no
// win/loss, no mood; every number shows its games and hides under
// MIN_GAMES). Conditions are facts about the game, not judgments:
// how deep into a sitting, time of day, mode, solo or stacked.
import { SESSION_GAP_MIN, MIN_GAMES } from "./progress.js";
import { localHour } from "../lib/time.js";

export { MIN_GAMES };

const SEEN = ["missed", "late", "applied", "automatic"];

export const CONDITIONS = [
  {
    key: "sitting",
    label: "Game of the sitting",
    note: `Games within ${SESSION_GAP_MIN} min of the one before are one sitting.`,
    buckets: [["1", "1st"], ["2", "2nd"], ["3", "3rd or later"]],
  },
  {
    key: "time",
    label: "Time of day",
    note: "Your local time when the game was played.",
    buckets: [["morning", "Morning (5-12)"], ["afternoon", "Afternoon (12-17)"], ["evening", "Evening (17-22)"], ["night", "Late (22-5)"]],
  },
  { key: "mode", label: "Mode", note: "", buckets: [["comp", "Competitive"], ["qp", "Quick Play"]] },
  { key: "group", label: "Group", note: "", buckets: [["solo", "Solo"], ["stack", "Stacked"]] },
];

// Which bucket of each condition a game falls in. place: 1-based game of
// the sitting.
export function conditionsOf(m, place, tz) {
  const h = localHour(m.played_at, tz);
  return {
    sitting: String(Math.min(place, 3)),
    time: h >= 5 && h < 12 ? "morning" : h < 17 && h >= 12 ? "afternoon" : h >= 17 && h < 22 ? "evening" : "night",
    mode: m.competitive === 1 ? "comp" : m.competitive === 0 ? "qp" : null,
    group: m.stack_size > 1 ? "stack" : "solo",
  };
}

// Game of the sitting for every game, from all games (not just one role's).
export function sittingPlaces(matches) {
  const sorted = [...matches].sort((a, b) => (a.played_at < b.played_at ? -1 : 1));
  const place = new Map();
  let n = 0;
  let prev = null;
  for (const m of sorted) {
    const t = Date.parse(m.played_at);
    n = prev != null && t - prev <= SESSION_GAP_MIN * 60000 ? n + 1 : 1;
    prev = t;
    place.set(m.id, n);
  }
  return place;
}

// Roles that appear in the player's games, most played first.
export function rolesPlayed(heroesOf, roleOf) {
  const n = new Map();
  for (const hs of heroesOf.values()) for (const r of new Set(hs.map((h) => roleOf.get(h)).filter(Boolean))) n.set(r, (n.get(r) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1]).map(([r]) => r);
}

// For one role: per condition and bucket, the games, the cue grade mix
// (good = Applied or Automatic) and goal counts at target.
//   data: loadProgress rows; roleOf: hero id -> role name.
// A game counts for a role when the player played one of its heroes; its
// cue grades belong to every role in the game, goal counts to the role of
// the hero they were counted on.
export function conditionsForRole(data, roleOf, role, tz) {
  const place = sittingPlaces(data.matches);
  const heroesOf = new Map();
  for (const h of data.heroes) {
    if (!heroesOf.has(h.match_id)) heroesOf.set(h.match_id, []);
    heroesOf.get(h.match_id).push(h.hero_id);
  }
  const inRole = data.matches.filter((m) => (heroesOf.get(m.id) ?? []).some((h) => roleOf.get(h) === role));
  const ids = new Set(inRole.map((m) => m.id));
  const bucketOf = new Map(inRole.map((m) => [m.id, conditionsOf(m, place.get(m.id), tz)]));
  const target = new Map(data.goals.map((g) => [g.id, g.target_pct]));
  const out = CONDITIONS.map((c) => ({
    ...c,
    rows: c.buckets.map(([key, label]) => ({ key, label, games: 0, missed: 0, late: 0, applied: 0, automatic: 0, goalGames: 0, atTarget: 0 })),
  }));
  const row = (ci, mid) => {
    const b = bucketOf.get(mid)?.[out[ci].key];
    return out[ci].rows.find((r) => r.key === b);
  };
  out.forEach((_, ci) => {
    for (const m of inRole) row(ci, m.id) && (row(ci, m.id).games += 1);
    for (const g of data.grades) {
      if (!ids.has(g.match_id) || !SEEN.includes(g.grade)) continue;
      const r = row(ci, g.match_id);
      if (r) r[g.grade] += 1;
    }
    for (const x of data.results) {
      if (!ids.has(x.match_id) || roleOf.get(x.hero_id) !== role || !target.has(x.goal_id) || !x.total) continue;
      const r = row(ci, x.match_id);
      if (!r) continue;
      r.goalGames += 1;
      if ((100 * x.correct) / x.total >= target.get(x.goal_id)) r.atTarget += 1;
    }
  });
  for (const c of out) {
    for (const r of c.rows) {
      r.n = r.missed + r.late + r.applied + r.automatic;
      r.good = r.n ? (r.applied + r.automatic) / r.n : null;
      r.goalRate = r.goalGames ? r.atTarget / r.goalGames : null;
    }
  }
  return { games: inRole.length, conditions: out };
}
