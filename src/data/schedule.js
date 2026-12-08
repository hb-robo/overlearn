// Cue scheduling (docs/plans/04-data-plan.md, "Cue scheduling"). Instead of
// stepping the schedule once per grade, it is replayed from the cue's whole
// grade history, so editing or deleting an old grade gives the same result as
// if it had been graded that way the first time.
const DAY = 24 * 60 * 60 * 1000;
export const LEARNED_STREAK = 3;
// Intervals grow geometrically, so without a ceiling ~21 good grades push
// due_at past the Date range and toISOString() throws. A year is plenty for
// a cue or goal check.
export const MAX_INTERVAL_DAYS = 365;

// ISO string (second precision) for a due time; null if ms isn't a valid
// date, so one bad stored value can't crash a page or a save.
function dueIso(ms) {
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function replaySchedule(grades, startState = "learning") {
  let interval = 1;
  let ease = 2.5;
  let streak = 0;
  let lastAutoDay = null;
  let state = startState === "suggested" ? "suggested" : "learning";
  let dueMs = null;
  const sorted = [...grades].sort((a, b) => (a.graded_at < b.graded_at ? -1 : a.graded_at > b.graded_at ? 1 : 0));
  for (const { grade, graded_at } of sorted) {
    if (grade === "not_seen") continue; // never moves the schedule
    const day = graded_at.slice(0, 10);
    if (grade === "missed") {
      interval = 1;
      ease = Math.max(1.3, ease - 0.2);
      streak = 0;
      if (state === "learned") state = "learning";
    } else if (grade === "late") {
      interval *= 1.2;
      ease = Math.max(1.3, ease - 0.15);
      streak = 0;
    } else if (grade === "applied") {
      interval *= ease;
      streak = 0;
    } else if (grade === "automatic") {
      interval *= ease * 1.3;
      ease += 0.15;
      if (day !== lastAutoDay) streak += 1;
      lastAutoDay = day;
      if (streak >= LEARNED_STREAK && state === "learning") state = "learned";
    }
    interval = Math.min(interval, MAX_INTERVAL_DAYS);
    dueMs = Date.parse(graded_at) + interval * DAY;
  }
  return {
    interval_days: Math.round(interval * 100) / 100,
    ease: Math.round(ease * 100) / 100,
    automatic_streak: streak,
    due_at: dueMs == null ? null : dueIso(dueMs),
    state,
  };
}

// Spot checks on done goals (migration 0030). Same idea as the cue
// schedule: replayed from the goal's whole check history since it was last
// marked done, so editing a check gives the same result as entering it right
// the first time. The clock is the game's played time.
//   held   (at or above target): the gap stretches by ease, ease rises
//   missed (below target):      the goal lapses back into the queue
//   didn't come up (total 0):   never moves the schedule
export const FIRST_CHECK_DAYS = 3;
export function replayGoalChecks(doneAt, checks, targetPct) {
  let interval = FIRST_CHECK_DAYS;
  let ease = 2.5;
  let dueMs = Date.parse(doneAt) + interval * DAY;
  let lapsedAt = null;
  const sorted = checks.filter((c) => c.played_at > doneAt).sort((a, b) => (a.played_at < b.played_at ? -1 : a.played_at > b.played_at ? 1 : 0));
  for (const c of sorted) {
    if (!(c.total > 0)) continue;
    if ((100 * c.correct) / c.total < targetPct) {
      lapsedAt = c.played_at;
      break;
    }
    interval *= ease;
    ease += 0.15;
    interval = Math.min(interval, MAX_INTERVAL_DAYS);
    dueMs = Date.parse(c.played_at) + interval * DAY;
  }
  return {
    interval_days: Math.round(interval * 100) / 100,
    ease: Math.round(ease * 100) / 100,
    due_at: dueIso(dueMs),
    lapsed_at: lapsedAt,
  };
}
