// The log form's behavior: shorthand pictures, sides per hero, swapped-hero
// rows, inline cue grading, the carried-over mood and tilt prompt, the Played
// time. Decisions live in log-logic.js and mood-logic.js (unit tested);
// test/e2e/log-review.e2e.js drives the rest.
import { matchNames } from "../lib/match.js";
import { chips, combo, pic } from "./combo.js";
import { isFiveVFive, localInputValue, renumber, whenText } from "./log-logic.js";
import { moodName, parseMood, tiltSpike } from "./mood-logic.js";
import { swapper } from "./swap.js";

export function setupLog(form, ref) {
  // Cues that fit what's typed so far, to grade while the game is fresh.
  // Grades already picked survive a refresh of the list.
  const cueBox = form.querySelector("[data-log-cues]");
  if (cueBox) {
    const hint = form.querySelector("[data-log-cues-hint]");
    const swap = swapper({
      delay: 350,
      send() {
        const fd = new FormData(form);
        for (const k of [...fd.keys()]) if (/^g_/.test(k)) fd.delete(k);
        return fetch(cueBox.dataset.url, { method: "POST", body: new URLSearchParams(fd) });
      },
      apply(text) {
        const keep = {};
        for (const r of cueBox.querySelectorAll("input[type=radio]:checked")) keep[r.name] = r.value;
        cueBox.innerHTML = text;
        for (const [name, value] of Object.entries(keep)) {
          const r = cueBox.querySelector('input[name="' + name + '"][value="' + value + '"]');
          if (r) r.checked = true;
        }
        cueBox.hidden = hint.hidden = !cueBox.firstElementChild;
        const row = cueBox.closest(".lp-row");
        if (row) row.hidden = cueBox.hidden;
      },
    });
    const refresh = swap.refresh;
    const row = cueBox.closest(".lp-row");
    if (row) row.hidden = true;
    form.addEventListener("input", (e) => { if (!/^g_/.test(e.target.name || "")) refresh(); });
    form.addEventListener("change", (e) => { if (!/^g_/.test(e.target.name || "")) refresh(); });
    form.addEventListener("click", (e) => { if (e.target.closest("[data-remove-row],.chips button")) refresh(); });
    refresh();
  }
  const modeLabel = form.querySelector("[data-mode-label]");
  const mapInput = form.querySelector("input[name=map]");
  const findMap = (text) => {
    const best = text ? matchNames(text, ref.maps)[0] : null;
    return best ? ref.maps.find((m) => m.name === best.name) : null;
  };
  // The portrait beside a hero row and the tile beside the map field show
  // what the typed shorthand resolves to, as the server will read it.
  function syncPic(input) {
    const kind = input.dataset.combo;
    const slot = kind === "maps" ? form.querySelector("[data-map-thumb]") : input.closest("[data-hero-row]") && input.closest("[data-hero-row]").querySelector("[data-face]");
    if (!slot) return;
    const text = input.value.trim();
    const best = text ? matchNames(text, ref[kind])[0] : null;
    const entry = best ? ref[kind].find((x) => x.name === best.name) : null;
    slot.replaceChildren(pic(entry || { pic: kind }, kind === "maps" ? "lg" : ""));
  }
  for (const input of form.querySelectorAll("input[data-combo]")) {
    const list = ref[input.dataset.combo];
    if (input.closest("[data-chips]")) continue;
    input.addEventListener("input", () => syncPic(input));
    input.addEventListener("change", () => syncPic(input));
    combo(input, list, (name, it) => {
      input.value = name;
      syncPic(input);
      if (input.dataset.combo === "maps") {
        if (modeLabel) modeLabel.textContent = it.tag || "—";
        syncParts();
      }
    });
  }
  mapInput && mapInput.addEventListener("change", () => {
    const m = findMap(mapInput.value.trim());
    if (modeLabel) modeLabel.textContent = m ? m.tag || "—" : "—";
    syncParts();
  });

  // Full game or some of it (sections, sides, OT), sub-maps or Stadium rounds per hero. The server decides what the
  // choices are (POST /log/parts) and draws the checkboxes for every hero row;
  // a row keeps its ticks while the choices stay the same, otherwise every
  // box starts on. Nothing is asked until the map or queue changes, since
  // the server drew the first set with the page.
  const rowsBox = form.querySelector("[data-hero-rows]");
  let partKey = rowsBox ? rowsBox.dataset.partsKey : "";
  const partsSwap = swapper({
    send() {
      return fetch("/log/parts", {
        method: "POST",
        signal: AbortSignal.timeout(8000),
        body: new URLSearchParams({ queue: (form.querySelector("input[name=queue]:checked") || {}).value || "", map: mapInput ? mapInput.value : "", rows: String(rows().length) }),
      });
    },
    apply(text) {
      const tpl = document.createElement("template");
      tpl.innerHTML = text;
      const root = tpl.content.firstElementChild;
      if (!root || root.dataset.partsKey === partKey) return;
      partKey = root.dataset.partsKey;
      rows().forEach((row, i) => {
        const slot = row.querySelector("[data-parts-slot]");
        const fresh = root.querySelector(`[data-row-parts="${i}"]`);
        if (slot && fresh) slot.replaceChildren(...fresh.childNodes);
      });
      // Quick Play on Escort/Hybrid: the match's one side.
      const side = form.querySelector("[data-side-slot]");
      const freshSide = root.querySelector("[data-side]");
      if (side && freshSide) side.replaceChildren(...freshSide.childNodes);
      // The places a match visited stay ticked unless the map's places changed.
      const slot = form.querySelector("[data-places-slot]");
      const fresh = root.querySelector("[data-places-wrap]");
      const was = slot && slot.querySelector("[data-places]");
      const now = fresh && fresh.querySelector("[data-places]");
      if (slot && fresh && (was ? was.dataset.placesKey : "") !== (now ? now.dataset.placesKey : "")) slot.replaceChildren(...fresh.childNodes);
      syncPlaces();
    },
  });
  const syncParts = partsSwap.refresh;
  // A hero's chips only offer the places the match visited (all, if none ticked).
  function syncPlaces() {
    const ticked = new Set([...form.querySelectorAll("[data-places] input:checked")].map((el) => el.value));
    for (const lbl of form.querySelectorAll("[data-place]")) {
      const out = ticked.size > 0 && !ticked.has(lbl.dataset.place);
      lbl.hidden = out;
      if (out) lbl.querySelector("input").checked = false;
    }
  }
  form.addEventListener("change", (e) => { if (e.target.closest && e.target.closest("[data-places]")) syncPlaces(); });
  // A save right after changing the map must not carry boxes drawn for the
  // old map, which the server would read as "no sides ticked". So a save
  // waits for the newest answer; if it can't be had, the form says "all
  // sides" and the server fills them in.
  let forced = false;
  form.addEventListener("submit", (e) => {
    if (forced || partsSwap.inSync()) return;
    e.preventDefault();
    const by = e.submitter;
    partsSwap.refresh();
    partsSwap.settled().then((ok) => {
      if (!ok) {
        forced = true;
        const all = document.createElement("input");
        all.type = "hidden";
        all.name = "parts_all";
        all.value = "1";
        form.append(all);
      }
      form.requestSubmit(by);
    });
  }, { capture: true });

  // Rows can be removed and re-added in any order; number them in the
  // order they show before sending.
  form.addEventListener("submit", () => {
    rows().forEach((row, i) => {
      for (const el of row.querySelectorAll("input[name]")) el.name = renumber(el.name, i);
    });
  });
  for (const block of form.querySelectorAll("[data-chips]")) chips(block, ref.heroes);

  // Swapped heroes: spare rows stay hidden until asked for.
  const rows = () => [...form.querySelectorAll("[data-hero-row]")];
  for (const r of rows()) if (r.classList.contains("spare")) r.hidden = true;
  const addBtn = form.querySelector("[data-add-row]");
  function syncRows() {
    const shown = rows().filter((r) => !r.hidden);
    for (const r of shown) r.querySelector("[data-remove-row]").hidden = shown.length < 2;
    if (addBtn) addBtn.hidden = !rows().some((r) => r.hidden);
  }
  addBtn && addBtn.addEventListener("click", () => {
    const next = rows().find((r) => r.hidden);
    if (next) {
      next.hidden = false;
      next.querySelector("input").focus();
    }
    syncRows();
  });
  form.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-remove-row]");
    if (!btn) return;
    const row = btn.closest("[data-hero-row]");
    const inp = row.querySelector("input");
    inp.value = "";
    syncPic(inp);
    row.hidden = true;
    row.parentElement.insertBefore(row, addBtn);
    syncRows();
  });
  syncRows();

  // Coming in: a grid tap and "leave blank" undo each other, and the
  // state line follows whichever is set. The carry-over depends on when
  // the game was played, so a new Played time asks the server again.
  const startText = form.querySelector("[data-start-text]");
  const skipBox = form.querySelector("[data-start-skip]");
  const carriedInput = form.querySelector("input[name=carried]");

  const syncStart = () => {
    if (!startText) return;
    const picked = parseMood((form.querySelector("input[name=start]:checked") || {}).value);
    const carried = parseMood(carriedInput ? carriedInput.value : "");
    const note = form.querySelector("[data-carried-note]");
    if (note) note.hidden = !carried || !!picked || !!(skipBox && skipBox.checked);
    startText.textContent = picked ? moodName(picked) : skipBox && skipBox.checked ? "Not recorded" : moodName(carried);
  };
  form.addEventListener("change", (e) => {
    if (e.target.name !== "start" && e.target.name !== "start_skip") return;
    if (e.target.name === "start" && e.target.checked && skipBox) skipBox.checked = false;
    if (e.target.name === "start_skip" && e.target.checked) for (const r of form.querySelectorAll("input[name=start]")) r.checked = false;
    syncStart();
  });
  const played = form.querySelector("input[name=played_at]");
  // Time: Just now (blank, saved as the moment of saving) or Earlier, with
  // quick picks or an exact time.
  const timeRow = form.querySelector("[data-time]");
  if (played && timeRow) {
    const modes = [...timeRow.querySelectorAll("[data-when]")];
    const chips = [...timeRow.querySelectorAll("[data-ago]")];
    const panel = timeRow.querySelector("[data-earlier]");
    const text = timeRow.querySelector("[data-time-text]");
    const pick = timeRow.querySelector("[data-time-pick]");
    const tz = played.dataset.tz;
    const press = (list, on) => list.forEach((b) => b.setAttribute("aria-pressed", String(b === on)));
    const changed = () => played.dispatchEvent(new Event("change", { bubbles: true }));
    const show = () => { text.textContent = played.value ? `Played ${whenText(played.value)}` : ""; };
    const exact = (on) => { played.hidden = !on; pick.hidden = on; };
    const setAgo = (mins) => {
      played.max = localInputValue(new Date(), tz);
      played.value = localInputValue(new Date(Date.now() - mins * 60000), tz);
      show();
      changed();
    };
    for (const b of modes) b.addEventListener("click", () => {
      press(modes, b);
      if (b.dataset.when === "now") {
        panel.hidden = true;
        played.value = "";
        changed();
      } else {
        panel.hidden = false;
        exact(false);
        const half = chips.find((c) => c.dataset.ago === "30");
        press(chips, half);
        setAgo(30);
      }
    });
    for (const b of chips) b.addEventListener("click", () => { press(chips, b); exact(false); setAgo(Number(b.dataset.ago)); });
    pick.addEventListener("click", () => { press(chips, null); exact(true); played.focus(); });
    played.addEventListener("input", () => { press(chips, null); show(); });
    // Start state: a saved or retyped time shows its field; otherwise "Just now".
    panel.hidden = !played.value;
    show();
    exact(!!played.value);
  }
  if (played && carriedInput && startText) {
    let asked = 0;
    const lookup = async () => {
      const mine = ++asked;
      let c;
      try {
        const r = await fetch(`${carriedInput.dataset.carriedUrl}?at=${encodeURIComponent(played.value)}`, { credentials: "same-origin" });
        c = await r.json();
      } catch { return; }
      if (mine !== asked) return;
      carriedInput.value = c.mood || "";
      const note = form.querySelector("[data-carried-note]");
      if (note) note.textContent = c.note || "";
      const wrap = form.querySelector("[data-skip-wrap]");
      if (wrap) wrap.hidden = !c.mood;
      if (!c.mood && skipBox) skipBox.checked = false;
      // Outline the carried square on both grids; Now compares against it.
      if (!form.querySelector("input[name=start]:checked")) {
        for (const l of form.querySelectorAll("input[name=start], input[name=now]")) l.closest("label").classList.toggle("was", !!c.mood && l.value === c.mood);
      }
      const nowBox = form.querySelector("[data-now]");
      if (nowBox) nowBox.dataset.start = c.mood || "";
      syncStart();
      form.dispatchEvent(new CustomEvent("carried-change"));
    };
    played.addEventListener("change", lookup);
    // A time already in the field (kept by the browser on refresh or
    // back, or re-shown after an error) gets its carry-over too, unless
    // Coming in was already picked or left blank.
    if (played.value && !form.querySelector("input[name=start]:checked") && !(skipBox && skipBox.checked)) lookup();
  }

  // Tilt prompt: a big drop in feeling with energy held or rising.
  const now = form.querySelector("[data-now]");
  if (now) {
    const spike = form.querySelector("[data-spike]");
    const text = form.querySelector("[data-now-text]");
    const update = () => {
      const n = parseMood((form.querySelector("input[name=now]:checked") || {}).value);
      const picked = form.querySelector("input[name=start]:checked");
      const skip = form.querySelector("[data-start-skip]");
      const s = parseMood(picked ? picked.value : skip && skip.checked ? "" : now.dataset.start);
      text.textContent = moodName(n);
      const on = tiltSpike(n, s);
      spike.hidden = !on;
      if (!on) for (const r of spike.querySelectorAll("input")) r.checked = false;
    };
    form.addEventListener("change", (e) => {
      if (e.target.name === "now" || e.target.name === "start" || e.target.name === "start_skip") update();
    });
    form.addEventListener("carried-change", update);
    update();
  }

  // Queue selectors: tap, or slide a finger (or the mouse) across to pick.
  for (const bar of form.querySelectorAll(".queue-segs .seg")) {
    let down = false;
    bar.addEventListener("pointerdown", () => { down = true; });
    for (const end of ["pointerup", "pointercancel", "pointerleave"]) bar.addEventListener(end, () => { down = false; });
    bar.addEventListener("pointermove", (e) => {
      if (!down) return;
      const over = [...bar.querySelectorAll("label:not([hidden])")].find((l) => { const r = l.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right; });
      const radio = over?.querySelector("input");
      if (radio && !radio.checked && !radio.disabled) {
        radio.checked = true;
        radio.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
  }

  // The folded queue line follows the picks.
  const queueText = form.querySelector("[data-queue-text]");
  if (queueText) form.addEventListener("change", (e) => {
    if (!["queue", "format_id", "stack_size"].includes(e.target.name)) return;
    queueText.textContent = ["queue", "format_id", "stack_size"].map((n) => {
      const r = form.querySelector(`input[name=${n}]:checked`);
      const l = r?.closest("label");
      return l ? (l.title || l.textContent.trim()) : "";
    }).filter(Boolean).join(" · ");
  });

  // Stadium is always 5v5 role queue.
  const fmt = [...form.querySelectorAll("input[name=format_id]")];
  const queue = () => (form.querySelector("input[name=queue]:checked") || {}).value;
  const syncQueue = () => {
    const stadium = queue() === "stadium";
    for (const r of fmt) {
      const ok = isFiveVFive(r.parentElement.textContent);
      r.disabled = stadium && !ok;
      if (stadium && ok) r.checked = true;
    }
  };
  // Six-stack only exists in a 6v6 format; moving off one drops back to 5.
  const syncStack = () => {
    const six = form.querySelector("input[name=stack_size][value='6']");
    if (!six) return;
    const picked = form.querySelector("input[name=format_id]:checked");
    const ok = !!picked && /6v6/i.test(picked.parentElement.textContent);
    six.closest("label").hidden = !ok;
    if (!ok && six.checked) {
      const five = form.querySelector("input[name=stack_size][value='5']");
      if (five) { five.checked = true; five.dispatchEvent(new Event("change", { bubbles: true })); }
    }
  };
  form.addEventListener("change", (e) => {
    if (e.target.name === "format_id") syncStack();
    if (e.target.name !== "queue") return;
    syncQueue();
    syncStack();
    syncParts();
  });
  syncQueue();
  syncStack();
  syncParts();
}
