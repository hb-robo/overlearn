// The practice reminder's arithmetic, apart from Web Audio so it can be unit
// tested (test/reminder-logic.test.js). reminder.js does the sound and the DOM.

// Slider 0-100 -> gain. Squared so the low end is fine-grained; 0.6 at most.
export const volumeGain = (vol) => 0.6 * (vol / 100) ** 2;

// Beeps to schedule from `nextAt` up to `horizon` seconds past `now`, one per
// `step` seconds; `next` is where the following refill picks up.
export function beepTimes(nextAt, now, step, horizon) {
  const times = [];
  let next = nextAt;
  while (next < now + horizon) {
    times.push(next);
    next += step;
  }
  return { times, next };
}

// Seconds left -> "m:ss", rounded up so it never shows 0:00 before the beep.
export function clockText(left) {
  const whole = Math.ceil(left);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

// The pie: a stroke whose dash length is the share of the interval left.
export const wedgeDash = (left, step, circ) => `${(Math.min(1, left / step) * circ).toFixed(2)} ${circ}`;
