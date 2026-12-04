// Cue scheduling (docs/plans/04-data-plan.md, "Cue scheduling"). Instead of
// stepping the schedule once per grade, it is replayed from the cue's whole
// grade history, so editing or deleting an old grade gives the same result as
// if it had been graded that way the first time.
const DAY = 24 * 60 * 60 * 1000;
export const LEARNED_STREAK = 3;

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
    dueMs = Date.parse(graded_at) + interval * DAY;
  }
  return {
    interval_days: Math.round(interval * 100) / 100,
    ease: Math.round(ease * 100) / 100,
    automatic_streak: streak,
    due_at: dueMs == null ? null : new Date(dueMs).toISOString().replace(/\.\d{3}Z$/, "Z"),
    state,
  };
}
