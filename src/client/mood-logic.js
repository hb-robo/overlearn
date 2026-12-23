// The check-in grid's words and the tilt rule, as plain functions
// (test/log-logic.test.js). Values run -2..2 on feeling (v) and energy (a).
export const VAL = ["very unpleasant", "unpleasant", "neutral", "pleasant", "very pleasant"];
export const ARO = ["very calm", "calm", "steady", "activated", "wired"];

// "1,-2" -> { v: 1, a: -2 }; anything else -> null.
export const parseMood = (s) => {
  const p = String(s || "").split(",").map(Number);
  return p.length === 2 && !p.some(Number.isNaN) ? { v: p[0], a: p[1] } : null;
};

export const moodName = (m) => (m ? `${VAL[m.v + 2]}, ${ARO[m.a + 2]}` : "Not recorded");

// Tilt prompt: feeling fell two steps or more since the start of the session
// while energy held or rose.
export const tiltSpike = (now, start) => !!(now && start && start.v - now.v >= 2 && now.a >= start.a);
