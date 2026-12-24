import { beepTimes, clockText, volumeGain, wedgeDash } from "./reminder-logic.js";

// Next up: the practice reminder, a soft beep every N seconds.
//
// Beeps are scheduled on the Web Audio clock (osc.start(when)), up to
// HORIZON seconds ahead, not fired from setInterval: browsers throttle
// timers in background tabs (to once a second, then once a minute), but
// audio already scheduled on the audio thread plays on time. A slow refill
// timer tops the queue up; even throttled to once a minute it has half an
// hour of slack. Volume is one master gain, so it changes live.
export function setupReminder(root) {
  const HORIZON = 7200;
  const go = root.querySelector("[data-r-go]");
  const test = root.querySelector("[data-r-test]");
  const every = root.querySelector("[data-r-every]");
  const vol = root.querySelector("[data-r-vol]");
  const title = root.querySelector("[data-r-title]");
  const help = root.querySelector("[data-r-help]");
  const clock = root.querySelector("[data-r-clock]");
  const wedge = root.querySelector("[data-r-wedge]");
  const fold = root.querySelector("[data-r-fold]");
  const state = root.querySelector("[data-r-state]");
  const goalLine = root.querySelector("[data-r-goal]");
  const WEDGE = 2 * Math.PI * 8;
  // Wide screens show the whole card; a phone folds it to one line.
  const wide = matchMedia("(min-width: 641px)");
  fold.open = wide.matches;
  fold.addEventListener("toggle", () => { if (wide.matches && !fold.open) fold.open = true; });
  // The goal(s) shown above in Before you queue: read off the page, so the
  // reminder always names what that panel names.
  const goals = () => [...document.querySelectorAll(".gp-goals .ti a")].map((a) => a.textContent.trim()).filter(Boolean);
  const every_ = () => { const o = every.selectedOptions[0]; return o ? o.textContent.trim() : ""; };
  const KEY = "overlearn.reminder";
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
    if ([...every.options].some((o) => o.value === String(saved.every))) every.value = String(saved.every);
    if (saved.vol >= 0 && saved.vol <= 100) vol.value = String(saved.vol);
  } catch { /* storage blocked: defaults */ }
  const remember = () => { try { localStorage.setItem(KEY, JSON.stringify({ every: Number(every.value), vol: Number(vol.value) })); } catch { /* ignore */ } };
  let ctx = null, master = null, beeps = [], nextAt = 0, running = false, refill = null, tick = null;
  const level = () => volumeGain(vol.value);
  function audio() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.connect(ctx.destination);
      ctx.onstatechange = () => { if (running) paint(); };
    }
    master.gain.value = level();
    if (ctx.state !== "running") ctx.resume();
    return ctx;
  }
  // A soft sine blip: 15 ms in, ~250 ms fade out.
  function beepAt(when) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    env.gain.setValueAtTime(0.0001, when);
    env.gain.linearRampToValueAtTime(1, when + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, when + 0.28);
    osc.connect(env);
    env.connect(master);
    osc.start(when);
    osc.stop(when + 0.3);
    beeps.push({ osc, when });
  }
  function fill() {
    const now = ctx.currentTime;
    beeps = beeps.filter((b) => b.when > now - 1);
    const plan = beepTimes(nextAt, now, Number(every.value), HORIZON);
    for (const t of plan.times) beepAt(t);
    nextAt = plan.next;
  }
  function clear() {
    for (const b of beeps) { try { b.osc.stop(); } catch { /* already ended */ } }
    beeps = [];
  }
  // The clock face is a pie that drains clockwise toward the next beep,
  // then refills. It's a stroke on a circle: dash length = what's left.
  function paint() {
    root.classList.toggle("on", running);
    go.textContent = running ? "Stop" : "Start beeping";
    go.classList.toggle("solid", !running);
    help.hidden = running;
    clock.hidden = !running;
    const g = goals();
    goalLine.hidden = !running || !g.length;
    goalLine.textContent = g.join(" · ");
    state.textContent = running ? "on" : `off · every ${every_()}`;
    if (!running) return;
    if (ctx.state !== "running") { title.textContent = "Paused"; wedge.style.strokeDasharray = `0 ${WEDGE}`; return; }
    const step = Number(every.value);
    const next = beeps.find((b) => b.when > ctx.currentTime);
    const left = next ? Math.max(0, next.when - ctx.currentTime) : 0;
    title.textContent = clockText(left);
    state.textContent = `on · next beep ${clockText(left)}`;
    wedge.style.strokeDasharray = wedgeDash(left, step, WEDGE);
  }
  function start() {
    if (!audio()) { title.textContent = "This browser can't play the reminder."; return; }
    running = true;
    nextAt = ctx.currentTime + Number(every.value);
    fill();
    refill = setInterval(() => { if (running) fill(); }, 20000);
    tick = setInterval(paint, 200);
    paint();
  }
  function stop() {
    running = false;
    clearInterval(refill);
    clearInterval(tick);
    clear();
    paint();
  }
  go.addEventListener("click", () => (running ? stop() : start()));
  test.addEventListener("click", () => {
    if (!audio()) return;
    master.gain.value = level();
    beepAt(ctx.currentTime + 0.05);
  });
  every.addEventListener("change", paint);
  paint();
  vol.addEventListener("input", () => { remember(); if (master) master.gain.setTargetAtTime(level(), ctx.currentTime, 0.01); });
  // The next beep moves to a full interval from now.
  every.addEventListener("change", () => {
    remember();
    if (!running) return;
    clear();
    nextAt = ctx.currentTime + Number(every.value);
    fill();
    paint();
  });
  // Back in the tab: top up the queue at once, in case the refill was held.
  document.addEventListener("visibilitychange", () => { if (running && !document.hidden) { fill(); paint(); } });
}
