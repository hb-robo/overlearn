// The review form's behavior: goal tallies, the lesson builder and its
// preview, grade-driven strips, and the Mark reviewed gate. Decisions live in
// review-logic.js (unit tested); test/e2e/log-review.e2e.js drives the rest.
import { chips } from "./combo.js";
import { mentions } from "../lib/match.js";
import { goalPct, hitsTarget, ifBits, isGoalLesson, missingForFinish, narrowShown, previewText, tally } from "./review-logic.js";

export function setupReview(form, ref = { heroes: [] }) {
  // Played with / against: the same chip pickers as the log form.
  for (const block of form.querySelectorAll("[data-chips]")) chips(block, ref.heroes);
  const finish = form.querySelector("[data-finish]");
  const hint = form.querySelector("[data-finish-hint]");
  const hasLesson = !!form.querySelector(".lesson-now");

  // Goal tallies: correct = +1 to both, miss = +1 to the total; undo
  // walks back this page's taps. Typed numbers stay as they are.
  const taps = new WeakMap();
  for (const b of form.querySelectorAll("[data-tally=hit], [data-tally=miss]")) b.hidden = false;
  form.addEventListener("click", (e) => {
    const b = e.target.closest("[data-tally]");
    if (!b) return;
    const row = b.closest("[data-goal-row]");
    const c = row.querySelector("[data-c]");
    const t = row.querySelector("[data-t]");
    const undo = row.querySelector("[data-tally=undo]");
    const log = taps.get(row) ?? [];
    taps.set(row, log);
    const kind = b.dataset.tally;
    const next = tally(Number(c.value) || 0, Number(t.value) || 0, kind, kind === "undo" ? log.pop() : undefined);
    if (!next) return;
    if (kind !== "undo") log.push(kind);
    c.value = next.c;
    t.value = next.t;
    undo.hidden = !log.length;
    update();
  });

  const preview = form.querySelector("[data-preview]");
  const ifSummary = form.querySelector("[data-if-summary]");
  const nudge = form.querySelector("[data-goal-nudge]");
  // A slot's words for the preview: its checked quick pick, else the
  // pick in its "other" select ("with Zarya", "vs. Tank").
  const val = (n) => {
    const el = form.querySelector(`input[name=${n}]:checked`);
    if (el) return el.parentElement.textContent.trim();
    const sel = form.querySelector(`select[name=${n}_more]`);
    if (!sel || !sel.value) return "";
    const name = sel.selectedOptions[0].textContent.trim();
    return sel.dataset.word === "as" ? name : `${sel.dataset.word} ${name}`;
  };
  // Quick picks and the select fill one slot: picking one clears the
  // other. A select pick that's also a quick pick checks the chip.
  const setSlot = (n, value) => {
    const sel = form.querySelector(`select[name=if_${n}_more]`);
    let chip = false;
    for (const el of form.querySelectorAll(`input[name=if_${n}]`)) {
      el.checked = !!value && el.value === value;
      chip = chip || el.checked;
    }
    if (sel) sel.value = chip ? "" : value || "";
  };
  // Load a cue's If and Then into the builder to sharpen it.
  const loadCue = (input) => {
    const sc = JSON.parse(input.dataset.scope);
    for (const n of ["me", "ally", "enemy"]) setSlot(n, sc[n]);
    pickRadio("if_map", sc.map);
    pickRadio("if_part", sc.part);
    const then = form.querySelector("input[name=then]");
    if (then) then.value = sc.then || "";
    const from = form.querySelector("input[name=sharpen_from]");
    if (from) from.value = input.value;
  };
  form.addEventListener("change", (e) => {
    const t = e.target;
    if (t.name === "sharpen_cue" && t.checked) loadCue(t);
    const m = /^if_(me|ally|enemy)(_more)?$/.exec(t.name || "");
    if (m && m[2] && t.value) setSlot(m[1], t.value);
    else if (m && !m[2] && t.checked) {
      const sel = form.querySelector(`select[name=if_${m[1]}_more]`);
      if (sel) sel.value = "";
    }
    update();
  });
  form.addEventListener("input", update);

  // Goal-split hint: show a strip when the note names something past
  // notes on this goal kept naming.
  form.addEventListener("input", (e) => {
    if (!e.target.matches("[data-note]")) return;
    for (const strip of e.target.closest("[data-goal-row]").querySelectorAll("[data-split]")) {
      strip.hidden = !mentions(e.target.value, JSON.parse(strip.dataset.terms));
    }
  });
  const lessonDetails = form.querySelector(".lesson > details");
  const pickRadio = (name, value) => {
    for (const el of form.querySelectorAll(`input[name=${name}]`)) el.checked = value != null && el.value === value;
  };
  form.addEventListener("click", (e) => {
    const draft = e.target.closest("[data-draft]");
    const sharpen = e.target.closest("[data-sharpen]");
    if (!draft && !sharpen) return;
    if (lessonDetails) lessonDetails.open = true;
    if (draft) {
      const d = JSON.parse(draft.dataset.draft);
      pickRadio("lesson_mode", "new");
      setSlot("me", d.me);
      pickRadio("if_map", d.map);
      pickRadio("if_part", d.part);
      setSlot("ally", d.ally);
      setSlot("enemy", d.enemy);
      const then = form.querySelector("input[name=then]");
      update();
      then.scrollIntoView({ block: "center" });
      then.focus();
    } else {
      const id = sharpen.dataset.sharpen;
      pickRadio("lesson_mode", "sharpen");
      pickRadio("sharpen_cue", id);
      const pick = form.querySelector(`[data-sharpen-pick="${id}"] input`);
      const then = form.querySelector("input[name=then]");
      if (pick) loadCue(pick);
      update();
      if (then) {
        then.scrollIntoView({ block: "center" });
        then.focus();
      }
    }
  });

  // After a grade: the narrow-cue strip, and the cue becomes pickable
  // for Sharpen with its grade beside it.
  const GRADE_LABEL = { missed: "missed", late: "late", applied: "applied", automatic: "automatic", not_seen: "didn't come up" };
  function syncCue(row) {
    const id = row.dataset.cue;
    const g = (row.querySelector(`input[name="g_${id}"]:checked`) || {}).value || "";
    const shown = Number(row.dataset.shown) + 1;
    const cameUp = Number(row.dataset.cameUp);
    const strip = row.querySelector("[data-narrow]");
    if (strip) {
      strip.hidden = !narrowShown(g, "partial" in row.dataset, shown, cameUp);
      strip.querySelector("[data-narrow-text]").textContent = `${cameUp} of ${shown}`;
    }
    const pick = form.querySelector(`[data-sharpen-pick="${id}"]`);
    if (pick) {
      pick.hidden = !g;
      if (!g) pick.querySelector("input").checked = false;
      const lab = pick.querySelector("[data-grade-label]");
      lab.textContent = GRADE_LABEL[g] || "";
      lab.style.color = g === "missed" || g === "late" ? "var(--bad)" : g === "not_seen" ? "var(--muted)" : "var(--good)";
    }
    const any = [...form.querySelectorAll("[data-sharpen-pick]")].some((p) => !p.hidden);
    const has = form.querySelector("[data-sharpen-has]");
    const none = form.querySelector("[data-sharpen-none]");
    if (has) has.hidden = !any;
    if (none) none.hidden = any;
  }
  form.addEventListener("change", (e) => {
    const row = e.target.closest("[data-cue-row]");
    if (row) syncCue(row);
  });

  function update() {
    for (const row of form.querySelectorAll("[data-goal-row]")) {
      const c = Number(row.querySelector("[data-c]").value) || 0;
      const t = Number(row.querySelector("[data-t]").value) || 0;
      const p = goalPct(c, t);
      row.querySelector("[data-ratio]").textContent = t ? p + "%" : "—";
      const meter = row.querySelector("[data-meter]");
      if (meter) meter.style.width = p + "%";
      const pct = row.querySelector("[data-pct]");
      if (pct && row.dataset.target) pct.classList.toggle("hit", hitsTarget(c, t, row.dataset.target));
    }
    const me = val("if_me");
    const map = val("if_map");
    const part = val("if_part");
    const ally = val("if_ally");
    const enemy = val("if_enemy");
    const thenEl = form.querySelector("input[name=then]");
    const then = thenEl ? thenEl.value.trim() : "";
    // Matches scopePhrase on the server: "As Ana, on Busan (Attack), vs. Winston".
    const slots = { me, map, part, ally, enemy };
    const bits = ifBits(slots);
    if (preview) preview.textContent = previewText(bits, then);
    if (ifSummary) ifSummary.textContent = bits ? bits[0].toUpperCase() + bits.slice(1) : "Pick your hero";
    // Only the hero set: no trigger the game hands you, so it saves as a goal.
    const mode = (form.querySelector("input[name=lesson_mode]:checked") || {}).value;
    const asGoal = isGoalLesson(mode, slots);
    if (nudge) nudge.hidden = !asGoal;
    if (preview && asGoal) preview.textContent = `New goal for ${me}: ${then || "…"}`;

    const goalsOk = [...form.querySelectorAll("[data-goal-row]:not([data-check-row])")].every((row) => {
      const sel = row.querySelector("select");
      return !sel.value || Number(row.querySelector("[data-t]").value) > 0;
    });
    // A spot check: a count, or "Didn't come up" (which greys the counts).
    let checksOk = true;
    for (const row of form.querySelectorAll("[data-check-row]")) {
      const none = row.querySelector("[data-check-none]").checked;
      row.classList.toggle("off", none);
      if (!none && !(Number(row.querySelector("[data-t]").value) > 0)) checksOk = false;
    }
    const cuesOk = [...form.querySelectorAll("[data-cue-row]")].every((row) => row.querySelector("input:checked"));
    const noLesson = form.querySelector("[data-no-lesson]");
    const missing = missingForFinish({ goalsOk, checksOk, cuesOk, hasLesson, mode, sharpenPicked: !!form.querySelector("input[name=sharpen_cue]:checked"), then, slots, bits, noLessonTicked: !!(noLesson && noLesson.checked) });
    finish.disabled = missing.length > 0;
    finish.textContent = mode === "new" && asGoal && then ? "Save as goal · mark reviewed" : "Mark reviewed";
    hint.textContent = missing.length ? `Still needed: ${missing.join(", ")}.` : "Ready to save.";
  }
  update();
}
