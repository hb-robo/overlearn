// Decisions in the review form (review-form.js) as plain functions, unit
// tested in test/review-logic.test.js.

// Goal tally buttons: a hit is +1 to both, a miss +1 to the total. Undo walks
// back the last tap (`last`: "hit" or "miss"); null when there is none.
export function tally(c, t, kind, last) {
  if (kind === "undo") {
    if (!last) return null;
    const cv = last === "hit" ? Math.max(0, c - 1) : c;
    return { c: cv, t: Math.max(cv, t - 1) };
  }
  return { c: kind === "hit" ? c + 1 : c, t: t + 1 };
}

export const goalPct = (c, t) => (t ? Math.round((100 * c) / t) : 0);
export const hitsTarget = (c, t, target) => t > 0 && goalPct(c, t) >= Number(target);

// The lesson preview sentence, as scopePhrase on the server writes it:
// "As Ana, on Busan (Attack), vs. Winston". Each slot is its words or "".
export function ifBits({ me, map, part, ally, enemy }) {
  return [me && `as ${me}`, map && `${map}${part ? ` (${part})` : ""}`, ally, enemy && enemy.replace(/^vs /, "vs. ")].filter(Boolean).join(", ");
}
export const previewText = (bits, then) => `${bits ? bits[0].toUpperCase() + bits.slice(1) : "…"}, ${then || "…"}.`;

// Only the hero set: no trigger the game hands you, so it saves as a goal.
export const isGoalLesson = (mode, { me, map, part, ally, enemy }) => mode === "new" && !!(me && !map && !part && !ally && !enemy);

// What still stands between the player and Mark reviewed.
export function missingForFinish({ goalsOk, checksOk, cuesOk, hasLesson, mode, sharpenPicked, then, slots, bits, noLessonTicked }) {
  const missing = [];
  if (!goalsOk) missing.push("goal counts");
  if (!checksOk) missing.push("the spot check");
  if (!cuesOk) missing.push("a grade on every cue");
  const sharpenOk = mode === "sharpen" && sharpenPicked && then && (slots.map || slots.ally || slots.enemy);
  const newOk = mode === "new" && then && bits.length;
  if (!(hasLesson || sharpenOk || newOk || noLessonTicked)) missing.push("a lesson, or tick Nothing new this game");
  return missing;
}

// A cue that keeps not coming up gets a "narrow it" strip: graded "didn't
// come up", not already partial, seen at least 5 times, up a quarter or less.
export const narrowShown = (grade, partial, shown, cameUp) => grade === "not_seen" && !partial && shown >= 5 && cameUp / shown <= 0.25;
