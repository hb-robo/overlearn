// Browser behavior for the log and review pages, served as /app.js. Every
// page works without it; this adds the sketch's interactions on top:
// shorthand suggestions, hero chips, swapped-hero rows, goal tally buttons, the
// tilt prompt, the lesson preview and the Mark reviewed gate.
//
// client() is shipped via toString, so it must stay self-contained (it may
// only use matchNames and mentions, which /app.js defines next to it).
import { matchNames, mentions } from "./lib/match.js";
import { ROLE_ICONS } from "./icons.js";

export function client() {
  document.documentElement.classList.add("js");

  // Settings used to be one page. An old /settings#tracking link (an email,
  // a bookmark) goes to the page that section moved to.
  if (location.pathname === "/settings" && location.hash) {
    var moved = { tracking: "/settings/log", "queue-break": "/settings/log", visibility: "/settings/privacy", suggestions: "/settings/privacy", notifications: "/settings/privacy", coaching: "/settings/coaching", "coach-profile": "/settings/coaching" }[location.hash.slice(1)];
    if (moved) location.replace(moved + location.search + location.hash);
  }

  function ready(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn);
    else fn();
  }

  // Small pictures from /media: a hero portrait (initial underneath, from
  // data-i) or a map tile. Both are decoration; the name sits beside them.
  function pic(entry, cls) {
    const el = document.createElement("span");
    el.setAttribute("aria-hidden", "true");
    if (!entry || !entry.slug) {
      el.className = (entry && entry.pic === "maps" ? "mapthumb " : "portrait ") + cls + " empty";
      return el;
    }
    el.className = (entry.pic === "maps" ? "mapthumb " : "portrait ") + cls;
    if (entry.pic !== "maps") el.dataset.i = entry.name.slice(0, 1);
    const img = document.createElement("img");
    img.alt = "";
    img.decoding = "async";
    img.src = `/media/${entry.pic}/${entry.slug}`;
    el.append(img);
    return el;
  }

  // The account menu (profile, settings, log out) is a <details>: click or tap opens
  // it without JS; this adds open on mouse hover, and closes it on an
  // outside click or Escape.
  ready(() => {
    const gear = document.querySelector("details.gear");
    if (!gear) return;
    // The account chip opens on a hover anywhere over icon, name and caret.
    const zone = gear.closest(".me-chip") ?? gear;
    let hovered = false;
    zone.addEventListener("pointerenter", (e) => {
      if (e.pointerType === "mouse") { hovered = true; gear.open = true; }
    });
    zone.addEventListener("pointerleave", (e) => {
      if (e.pointerType === "mouse" && hovered) { hovered = false; gear.open = false; }
    });
    gear.querySelector("summary").addEventListener("click", (e) => {
      if (hovered) { e.preventDefault(); hovered = false; }
    });
    document.addEventListener("click", (e) => { if (gear.open && !zone.contains(e.target)) gear.open = false; });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && gear.open) { gear.open = false; gear.querySelector("summary").focus(); } });
  });

  // Copy buttons: [data-copy] copies the nearest [data-copy-src] field.
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-copy]");
    if (!b) return;
    const src = b.parentElement.querySelector("[data-copy-src]");
    if (!src || !navigator.clipboard) return;
    navigator.clipboard.writeText(src.value).then(() => {
      const label = b.textContent;
      b.textContent = "Copied";
      setTimeout(() => (b.textContent = label), 1500);
    });
  });

  // Table rows marked rowlink open their a.stretch link on a click
  // anywhere in the row, except on another link, button or form control,
  // or when text is being selected. Ctrl/Cmd/middle click opens a tab.
  document.addEventListener("click", (e) => {
    const row = e.target.closest("tr.rowlink");
    if (!row || e.target.closest("a, button, input, select, textarea, label, summary, details")) return;
    if (String(window.getSelection && window.getSelection()).length) return;
    const link = row.querySelector("a.stretch");
    if (!link) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey) window.open(link.href, "_blank", "noopener");
    else window.location.href = link.href;
  });
  document.addEventListener("auxclick", (e) => {
    const row = e.button === 1 && e.target.closest("tr.rowlink");
    if (!row || e.target.closest("a")) return;
    const link = row.querySelector("a.stretch");
    if (link) window.open(link.href, "_blank", "noopener");
  });

  // Radios marked data-toggleable can be clicked off again (result, grades,
  // lesson chips), like the sketch's pressed buttons.
  document.addEventListener("pointerdown", (e) => {
    const label = e.target.closest("label");
    const input = label ? label.querySelector("input[data-toggleable]") : e.target.closest("input[data-toggleable]");
    if (input) input.dataset.was = input.checked ? "1" : "";
  });
  document.addEventListener("click", (e) => {
    const input = e.target.closest("input[data-toggleable]");
    if (input && input.dataset.was === "1") {
      input.checked = false;
      input.dataset.was = "";
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  document.addEventListener("change", (e) => {
    if (e.target.matches("[data-autosubmit]")) e.target.form.submit();
  });

  let uid = 0;
  function combo(input, list, onPick, onEnterEmpty) {
    const box = document.createElement("div");
    box.className = "combo-list";
    box.setAttribute("role", "listbox");
    box.id = "cb" + ++uid;
    box.hidden = true;
    input.after(box);
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", box.id);
    input.setAttribute("aria-expanded", "false");
    let items = [];
    let hi = 0;
    function close() {
      items = [];
      box.hidden = true;
      input.setAttribute("aria-expanded", "false");
    }
    function render() {
      box.textContent = "";
      items.forEach((it, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.setAttribute("role", "option");
        b.setAttribute("aria-selected", String(i === hi));
        const entry = list.find((x) => x.name === it.name);
        const name = document.createElement("span");
        name.className = "tok";
        if (entry && entry.slug) name.append(pic(entry, "xs"));
        else {
          name.className = "role " + (it.tag || "").toLowerCase();
          name.innerHTML = ROLE_ICONS[(it.tag || "").toLowerCase()] || "";
        }
        name.append(it.name);
        const tag = document.createElement("span");
        tag.className = "tag";
        tag.textContent = it.via ? `${it.tag} · ${it.via}` : it.tag;
        b.append(name, tag);
        b.addEventListener("mousedown", (e) => {
          e.preventDefault();
          choose(i);
        });
        box.append(b);
      });
      box.hidden = !items.length;
      input.setAttribute("aria-expanded", String(!!items.length));
    }
    function choose(i) {
      const it = items[i];
      close();
      if (it) onPick(it.name, it);
    }
    input.addEventListener("input", () => {
      items = matchNames(input.value, list);
      if (items.length === 1 && items[0].name === input.value) items = [];
      hi = 0;
      render();
    });
    input.addEventListener("keydown", (e) => {
      if (!items.length) {
        if (e.key === "Enter" && onEnterEmpty && input.value.trim()) {
          e.preventDefault();
          onEnterEmpty();
        }
        return;
      }
      if (e.key === "ArrowDown") { e.preventDefault(); hi = (hi + 1) % items.length; render(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); hi = (hi - 1 + items.length) % items.length; render(); }
      else if (e.key === "Enter") { e.preventDefault(); choose(hi); }
      else if (e.key === "Tab" && !e.shiftKey) choose(hi);
      else if (e.key === "Escape") close();
    });
    input.addEventListener("blur", () => setTimeout(close, 100));
  }

  function chips(block, list) {
    const input = block.querySelector("input[data-combo]");
    const holder = block.querySelector(".chips");
    const label = block.querySelector("label");
    const hidden = document.createElement("input");
    hidden.type = "hidden";
    hidden.name = input.name;
    input.removeAttribute("name");
    block.append(hidden);
    let names = input.value.split(",").map((s) => s.trim()).filter(Boolean);
    input.value = "";
    const base = label.textContent;
    function sync() {
      hidden.value = names.join(", ");
      label.textContent = base + (names.length ? ` (${names.length})` : "");
      holder.textContent = "";
      for (const n of names) {
        const entry = list.find((x) => x.name === n);
        const b = document.createElement("button");
        b.type = "button";
        b.className = "chip";
        b.setAttribute("aria-label", "Remove " + n);
        const s = document.createElement("span");
        s.className = "tok";
        if (entry) s.append(pic(entry, "xs"));
        s.append(n);
        const x = document.createElement("span");
        x.className = "x";
        x.textContent = "×";
        b.append(s, x);
        b.addEventListener("click", () => {
          names = names.filter((y) => y !== n);
          sync();
        });
        holder.append(b);
      }
    }
    function add(name) {
      if (name && !names.includes(name)) names.push(name);
      input.value = "";
      sync();
    }
    combo(input, list, add, () => {
      const best = matchNames(input.value, list)[0];
      if (best) add(best.name);
    });
    // Anything typed but not picked when the form is sent still counts.
    input.form.addEventListener("submit", () => {
      if (input.value.trim()) {
        const best = matchNames(input.value, list)[0];
        add(best ? best.name : input.value.trim());
      }
    });
    sync();
  }

  const VAL = ["very unpleasant", "unpleasant", "neutral", "pleasant", "very pleasant"];
  const ARO = ["very calm", "calm", "steady", "activated", "wired"];
  const parseMood = (s) => {
    const p = String(s || "").split(",").map(Number);
    return p.length === 2 && !p.some(isNaN) ? { v: p[0], a: p[1] } : null;
  };

  // Next up: Quick log and Log a game open the log form in a dialog, so the
  // page underneath (and anything running on it, like the reminder timer)
  // stays put. The form is the real /log one, fetched, so the page and the
  // dialog never drift. Anything unexpected falls back to the /log page.
  function setupLogDialog(dlg) {
    const body = dlg.querySelector("[data-ld-body]");
    const note = document.querySelector("[data-ld-note]");
    const parse = (text) => new DOMParser().parseFromString(text, "text/html");
    function show(doc) {
      const src = doc.querySelector("form[data-log]");
      if (!src) throw new Error("no log form");
      const data = doc.getElementById("ref-data");
      const form = document.importNode(src, true);
      body.replaceChildren(form);
      setupLog(form, data ? JSON.parse(data.textContent) : { heroes: [], maps: [] });
      form.addEventListener("submit", submit);
      const map = form.querySelector("input[name=map]");
      if (map && !map.value) map.focus();
    }
    async function submit(e) {
      e.preventDefault();
      const form = e.target;
      for (const b of form.querySelectorAll("button")) b.disabled = true;
      try {
        const res = await fetch("/log", { method: "POST", body: new URLSearchParams(new FormData(form)) });
        if (res.redirected && /[?&]saved=/.test(res.url)) return saved();
        show(parse(await res.text()));
      } catch {
        HTMLFormElement.prototype.submit.call(form);
      }
    }
    async function saved() {
      dlg.close();
      body.replaceChildren();
      note.textContent = "Game saved. It's in To review.";
      note.hidden = false;
      try {
        // Only the review lists: the reminder panel beside it keeps running.
        const doc = parse(await (await fetch("/")).text());
        for (const key of ["now", "earlier"]) {
          const list = document.querySelector(`.next-up [data-rq=${key}]`);
          const next = doc.querySelector(`.next-up [data-rq=${key}]`);
          if (list && next) list.replaceWith(next);
        }
      } catch { /* the list refreshes on the next visit */ }
    }
    async function open() {
      note.hidden = true;
      body.textContent = "Loading…";
      dlg.showModal();
      try {
        show(parse(await (await fetch("/log")).text()));
      } catch {
        location.href = "/log";
      }
    }
    document.addEventListener("click", (e) => {
      const a = e.target.closest && e.target.closest('a[href="/log"]');
      if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      open();
    });
    dlg.querySelector("[data-ld-close]").addEventListener("click", () => dlg.close());
  }

  // Next up: the practice reminder, a soft beep every N seconds.
  //
  // Beeps are scheduled on the Web Audio clock (osc.start(when)), up to
  // HORIZON seconds ahead, not fired from setInterval: browsers throttle
  // timers in background tabs (to once a second, then once a minute), but
  // audio already scheduled on the audio thread plays on time. A slow refill
  // timer tops the queue up; even throttled to once a minute it has half an
  // hour of slack. Volume is one master gain, so it changes live.
  function setupReminder(root) {
    const HORIZON = 7200;
    const go = root.querySelector("[data-r-go]");
    const test = root.querySelector("[data-r-test]");
    const every = root.querySelector("[data-r-every]");
    const vol = root.querySelector("[data-r-vol]");
    const title = root.querySelector("[data-r-title]");
    const help = root.querySelector("[data-r-help]");
    const clock = root.querySelector("[data-r-clock]");
    const wedge = root.querySelector("[data-r-wedge]");
    const WEDGE = 2 * Math.PI * 8;
    const KEY = "overlearn.reminder";
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
      if ([...every.options].some((o) => o.value === String(saved.every))) every.value = String(saved.every);
      if (saved.vol >= 0 && saved.vol <= 100) vol.value = String(saved.vol);
    } catch { /* storage blocked: defaults */ }
    const remember = () => { try { localStorage.setItem(KEY, JSON.stringify({ every: Number(every.value), vol: Number(vol.value) })); } catch { /* ignore */ } };
    let ctx = null, master = null, beeps = [], nextAt = 0, running = false, refill = null, tick = null;
    const level = () => 0.6 * (vol.value / 100) ** 2;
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
      const step = Number(every.value);
      const now = ctx.currentTime;
      beeps = beeps.filter((b) => b.when > now - 1);
      while (nextAt < now + HORIZON) { beepAt(nextAt); nextAt += step; }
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
      if (!running) return;
      if (ctx.state !== "running") { title.textContent = "Paused"; wedge.style.strokeDasharray = `0 ${WEDGE}`; return; }
      const step = Number(every.value);
      const next = beeps.find((b) => b.when > ctx.currentTime);
      const left = next ? Math.max(0, next.when - ctx.currentTime) : 0;
      const whole = Math.ceil(left);
      title.textContent = `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
      wedge.style.strokeDasharray = `${(Math.min(1, left / step) * WEDGE).toFixed(2)} ${WEDGE}`;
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

  function setupLog(form, ref) {
    // Cues that fit what's typed so far, to grade while the game is fresh.
    // Grades already picked survive a refresh of the list.
    const cueBox = form.querySelector("[data-log-cues]");
    if (cueBox) {
      const hint = form.querySelector("[data-log-cues-hint]");
      let timer = 0;
      let seq = 0;
      const refresh = () => {
        clearTimeout(timer);
        timer = setTimeout(async () => {
          const mine = ++seq;
          const keep = {};
          for (const r of cueBox.querySelectorAll("input[type=radio]:checked")) keep[r.name] = r.value;
          const fd = new FormData(form);
          for (const k of [...fd.keys()]) if (/^g_/.test(k)) fd.delete(k);
          try {
            const res = await fetch(cueBox.dataset.url, { method: "POST", body: new URLSearchParams(fd) });
            if (!res.ok || mine !== seq) return;
            cueBox.innerHTML = await res.text();
            for (const [name, value] of Object.entries(keep)) {
              const r = cueBox.querySelector('input[name="' + name + '"][value="' + value + '"]');
              if (r) r.checked = true;
            }
            cueBox.hidden = hint.hidden = !cueBox.firstElementChild;
            const row = cueBox.closest(".lp-row");
            if (row) row.hidden = cueBox.hidden;
          } catch (err) { void err; }
        }, 350);
      };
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

    // Sides, sub-maps or Stadium rounds per hero, rebuilt when the map or
    // queue changes. A row keeps its picks while the choices stay the same;
    // otherwise every chip starts on.
    let partKey = null;
    function syncParts() {
      const stadium = (form.querySelector("input[name=queue]:checked") || {}).value === "stadium";
      const m = findMap(mapInput ? mapInput.value.trim() : "");
      const list = stadium ? (m ? ref.rounds : []) : m ? m.parts : [];
      const key = list.map((p) => p.slug).join(",");
      if (key === partKey) return;
      const first = partKey === null;
      partKey = key;
      rows().forEach((row, i) => {
        const slot = row.querySelector("[data-parts-slot]");
        if (!slot) return;
        const existing = slot.querySelector("[data-parts]");
        const shownKey = existing ? [...existing.querySelectorAll("input[type=checkbox]")].map((c) => c.value).join(",") : "";
        if (first && shownKey === key) return; // server already rendered these
        slot.textContent = "";
        if (!list.length) return;
        const group = document.createElement("div");
        group.className = "seg sub-seg";
        group.setAttribute("role", "group");
        group.setAttribute("aria-label", "Sides or rounds played on this hero");
        group.dataset.parts = "";
        const pv = document.createElement("input");
        pv.type = "hidden";
        pv.name = `pv_${i}`;
        pv.value = "1";
        group.append(pv);
        for (const p of list) {
          const label = document.createElement("label");
          const box = document.createElement("input");
          box.type = "checkbox";
          box.name = `parts_${i}`;
          box.value = p.slug;
          box.checked = true;
          label.append(box, p.label);
          group.append(label);
        }
        slot.append(group);
      });
    }
    // Rows can be removed and re-added in any order; number them in the
    // order they show before sending.
    form.addEventListener("submit", () => {
      rows().forEach((row, i) => {
        for (const el of row.querySelectorAll("input[name]")) el.name = el.name.replace(/^(hero|parts|pv)_\d+$/, `$1_${i}`);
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
    const moodName = (m) => (m ? `${VAL[m.v + 2]}, ${ARO[m.a + 2]}` : "Not recorded");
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
    // Opening Change prefills the time with now (in the account's time zone),
    // so only the part that differs needs editing; closing it unchanged goes
    // back to "now, when you save".
    const playedBox = form.querySelector("details.played-d");
    if (played && playedBox) {
      let filled = "";
      const nowLocal = () => {
        const p = {};
        for (const x of new Intl.DateTimeFormat("en-CA", { timeZone: played.dataset.tz || undefined, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date())) p[x.type] = x.value;
        return `${p.year}-${p.month}-${p.day}T${p.hour === "24" ? "00" : p.hour}:${p.minute}`;
      };
      playedBox.addEventListener("toggle", () => {
        if (playedBox.open && !played.value) {
          filled = nowLocal();
          played.max = filled;
          played.value = filled;
          played.dispatchEvent(new Event("change", { bubbles: true }));
        } else if (!playedBox.open && filled && played.value === filled) {
          played.value = "";
          filled = "";
          played.dispatchEvent(new Event("change", { bubbles: true }));
        }
      });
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
        text.textContent = n ? `${VAL[n.v + 2]}, ${ARO[n.a + 2]}` : "Not recorded";
        const on = !!(n && s && s.v - n.v >= 2 && n.a >= s.a);
        spike.hidden = !on;
        if (!on) for (const r of spike.querySelectorAll("input")) r.checked = false;
      };
      form.addEventListener("change", (e) => {
        if (e.target.name === "now" || e.target.name === "start" || e.target.name === "start_skip") update();
      });
      form.addEventListener("carried-change", update);
      update();
    }

    // The folded queue line follows the picks.
    const queueText = form.querySelector("[data-queue-text]");
    if (queueText) form.addEventListener("change", (e) => {
      if (!["queue", "format_id", "stack_size"].includes(e.target.name)) return;
      queueText.textContent = ["queue", "format_id", "stack_size"].map((n) => {
        const r = form.querySelector(`input[name=${n}]:checked`);
        return r ? r.closest("label").textContent.trim() : "";
      }).filter(Boolean).join(" · ");
    });

    // Stadium is always 5v5 role queue.
    const fmt = [...form.querySelectorAll("input[name=format_id]")];
    const queue = () => (form.querySelector("input[name=queue]:checked") || {}).value;
    const syncQueue = () => {
      const stadium = queue() === "stadium";
      for (const r of fmt) {
        const ok = /5v5/i.test(r.parentElement.textContent);
        r.disabled = stadium && !ok;
        if (stadium && ok) r.checked = true;
      }
    };
    form.addEventListener("change", (e) => {
      if (e.target.name !== "queue") return;
      syncQueue();
      syncParts();
    });
    syncQueue();
    syncParts();
  }

  // Goal and cue forms: the picture beside each picker follows its select.
  // Pictures come from the page's <template data-faces>, keyed by id.
  function faceFrom(form, id) {
    const tpl = form.querySelector("template[data-faces]");
    const hit = tpl && tpl.content.querySelector(`[data-id="${CSS.escape(id)}"]`);
    return hit && hit.firstElementChild ? hit.firstElementChild.cloneNode(true) : null;
  }
  // Searchable pickers (src/pages/form-bits.js scopePicker / mapPicker): the
  // native select stays in the page and does the submitting; this hides it
  // and puts a button + search box in front, filled from the picker's
  // <template>. A pick sets the select and fires its change event, so
  // data-autosubmit and the cue preview react as they did to the select.
  function setupPickers() {
    const norm = (x) => x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f.\s'-]/g, "");
    let current = null;
    const close = () => {
      if (!current) return;
      current.pop.hidden = true;
      current.btn.setAttribute("aria-expanded", "false");
      current = null;
    };
    document.addEventListener("click", (e) => { if (current && !current.root.contains(e.target)) close(); });
    for (const root of document.querySelectorAll("[data-pick]")) {
      const sel = root.querySelector("select");
      const tpl = root.querySelector("template[data-pick-rows]");
      if (!sel || !tpl) continue;
      const rows = [...tpl.content.querySelectorAll(".sp-o")];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `sp-btn ${sel.className}`.trim();
      btn.setAttribute("aria-haspopup", "listbox");
      btn.setAttribute("aria-expanded", "false");
      btn.setAttribute("aria-label", `${root.dataset.pickLabel || "Pick"}: choose`);
      const pop = document.createElement("div");
      pop.className = "sp-pop";
      pop.hidden = true;
      const search = document.createElement("input");
      search.type = "search";
      search.className = "sp-q";
      search.placeholder = "Type to search";
      search.autocomplete = "off";
      search.setAttribute("aria-label", `Search ${root.dataset.pickLabel || ""}`.trim());
      const list = document.createElement("div");
      list.className = "sp-list";
      list.setAttribute("role", "listbox");
      let lastGroup = null;
      const items = rows.map((r) => {
        if (r.dataset.g && r.dataset.g !== lastGroup) {
          const h = document.createElement("div");
          h.className = "sp-h";
          h.textContent = r.dataset.g;
          h.dataset.head = r.dataset.g;
          list.append(h);
        }
        lastGroup = r.dataset.g;
        const o = r.cloneNode(true);
        o.setAttribute("role", "option");
        o.dataset.key = norm(r.dataset.s);
        list.append(o);
        return o;
      });
      pop.append(search, list);
      sel.hidden = true;
      sel.setAttribute("aria-hidden", "true");
      sel.tabIndex = -1;
      root.classList.add("on");
      root.append(btn, pop);
      const multi = "multi" in root.dataset;
      const car = () => Object.assign(document.createElement("span"), { className: "sp-car", textContent: "\u25BE" });
      const chosen = () => items.filter((o) => [...sel.selectedOptions].some((x) => x.value === o.dataset.v));
      const paint = () => {
        if (multi) {
          // Several picks: each one's picture and name side by side, or the "any" label.
          const on = chosen();
          const bits = on.length
            ? on.map((o) => {
                const c = document.createElement("span");
                c.className = "sp-chip";
                c.append(...[...o.children].filter((x) => x.tagName !== "SMALL").map((x) => x.cloneNode(true)));
                return c;
              })
            : [Object.assign(document.createElement("span"), { className: "sp-n faint", textContent: root.dataset.pickAny || "Any" })];
          btn.replaceChildren(...bits, car());
          for (const o of items) o.setAttribute("aria-selected", String(on.includes(o)));
          return;
        }
        const hit = items.find((o) => o.dataset.v === sel.value) || items[0];
        btn.replaceChildren(...[...hit.children].filter((c) => c.tagName !== "SMALL").map((c) => c.cloneNode(true)), Object.assign(document.createElement("span"), { className: "sp-car", textContent: "\u25BE" }));
        for (const o of items) o.setAttribute("aria-selected", String(o === hit));
      };
      const visible = () => items.filter((o) => !o.hidden);
      const activate = (o) => {
        for (const x of items) x.classList.toggle("act", x === o);
        if (o) o.scrollIntoView({ block: "nearest" });
      };
      const filter = () => {
        const q = norm(search.value);
        for (const o of items) o.hidden = !!q && !o.dataset.key.includes(q);
        for (const h of list.querySelectorAll(".sp-h")) {
          let n = h.nextElementSibling;
          let any = false;
          while (n && !n.classList.contains("sp-h")) { if (!n.hidden) any = true; n = n.nextElementSibling; }
          h.hidden = !any;
        }
        activate(visible()[0]);
      };
      const choose = (o) => {
        if (multi) {
          // Tick or untick; the list stays open for the next pick.
          const opt = [...sel.options].find((x) => x.value === o.dataset.v);
          if (opt) opt.selected = !opt.selected;
          sel.dispatchEvent(new Event("change", { bubbles: true }));
          paint();
          return;
        }
        if (o.dataset.v !== sel.value) {
          sel.value = o.dataset.v;
          sel.dispatchEvent(new Event("change", { bubbles: true }));
        }
        paint();
        close();
        btn.focus();
      };
      const open = () => {
        close();
        pop.hidden = false;
        btn.setAttribute("aria-expanded", "true");
        current = { root, pop, btn };
        search.value = "";
        filter();
        activate(multi ? chosen()[0] : items.find((o) => o.dataset.v === sel.value));
        search.focus();
      };
      btn.addEventListener("click", () => (current && current.root === root ? close() : open()));
      search.addEventListener("input", filter);
      pop.addEventListener("click", (e) => { const o = e.target.closest(".sp-o"); if (o) choose(o); });
      pop.addEventListener("keydown", (e) => {
        const vis = visible();
        const i = vis.findIndex((o) => o.classList.contains("act"));
        if (e.key === "ArrowDown") { e.preventDefault(); activate(vis[Math.min(i + 1, vis.length - 1)]); }
        else if (e.key === "ArrowUp") { e.preventDefault(); activate(vis[Math.max(i - 1, 0)]); }
        else if (e.key === "Enter") { e.preventDefault(); if (vis[i]) choose(vis[i]); }
        else if (e.key === "Escape") { e.preventDefault(); close(); btn.focus(); }
        else if (e.key === "Tab") close();
      });
      paint();
    }
  }

  // New/edit cue: the If is the picked context, read back as one sentence
  // the way scopeArt writes it ("As [Ana] Ana, vs. [Winston] Winston, hold
  // sleep until..."), pictures included. Part offers only the picked map's.
  function setupCueForm(form) {
    const out = form.querySelector("[data-cue-preview]");
    if (!out) return;
    const sel = (n) => form.querySelector(`select[name=${n}]`);
    const nameOf = (o) => o.textContent.replace(/ \((role|group|maps)\)$/, "").replace(/^[^:]+: /, "");
    const name = (el) => nameOf(el.selectedOptions[0]);
    const tok = (face, label) => {
      const t = document.createElement("span");
      t.className = "tok";
      if (face) {
        if (face.classList.contains("portrait")) face.classList.add("xxs");
        t.append(face);
      }
      t.append(label);
      return t;
    };
    const part = sel("part_id");
    // With only the picked map's parts on offer, the map name in front of
    // each one is noise.
    if (part) for (const o of part.querySelectorAll("optgroup option")) o.textContent = o.textContent.replace(/^[^:]+: /, "");
    const syncParts = () => {
      if (!part) return;
      // A part belongs to one map, so it is offered only when one map is picked.
      const maps = [...sel("map_id").selectedOptions].map((o) => o.value);
      const map = maps.length === 1 ? maps[0] : "";
      for (const g of part.querySelectorAll("optgroup")) {
        const on = g.dataset.map === map;
        g.hidden = !on;
        for (const o of g.children) o.disabled = !on;
      }
      if (part.selectedOptions[0] && part.selectedOptions[0].disabled) part.value = "";
      part.disabled = !map;
    };
    const sync = () => {
      const then = form.querySelector("textarea[name=then_text]").value.trim().replace(/[.\s]+$/, "") || "…";
      const bits = [];
      const slot = (n, word, faceId) => {
        const el = sel(n);
        const picked = el ? [...el.selectedOptions].filter((o) => o.value) : [];
        if (!picked.length) return;
        const toks = picked.map((o) => {
          let label = nameOf(o);
          if (n === "map_id" && picked.length === 1 && part && part.value) label += ` (${name(part)})`;
          return tok(faceFrom(form, faceId(o.value)), label);
        });
        const node = document.createDocumentFragment();
        toks.forEach((t, i) => node.append(...(i ? [" or ", t] : [t])));
        bits.push([word, node]);
      };
      slot("me_ref", "as", (id) => id);
      slot("map_id", "on", (id) => `mode:${id}`);
      slot("ally_ref", "with", (id) => id);
      slot("enemy_ref", "vs.", (id) => id);
      if (!bits.length) {
        out.textContent = "Pick a map, ally or enemy above.";
        return;
      }
      const nodes = [];
      bits.forEach(([word, t], i) => {
        nodes.push(`${i ? ", " : ""}${i ? word : word[0].toUpperCase() + word.slice(1)} `, t);
      });
      nodes.push(`, ${then}.`);
      out.replaceChildren(...nodes);
    };
    form.addEventListener("input", sync);
    form.addEventListener("change", (e) => {
      if (e.target.name === "map_id") syncParts();
      sync();
    });
    syncParts();
    sync();
  }

  function setupReview(form) {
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
      let cv = Number(c.value) || 0;
      let tv = Number(t.value) || 0;
      const kind = b.dataset.tally;
      if (kind === "undo") {
        const last = log.pop();
        if (!last) return;
        if (last === "hit") cv = Math.max(0, cv - 1);
        tv = Math.max(cv, tv - 1);
      } else {
        log.push(kind);
        if (kind === "hit") cv += 1;
        tv += 1;
      }
      c.value = cv;
      t.value = tv;
      undo.hidden = !log.length;
      update();
    });

    const preview = form.querySelector("[data-preview]");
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
    const lessonDetails = form.querySelector(".lesson details");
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
        strip.hidden = !(g === "not_seen" && !("partial" in row.dataset) && shown >= 5 && cameUp / shown <= 0.25);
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
        const p = t ? Math.round((100 * c) / t) : 0;
        row.querySelector("[data-ratio]").textContent = t ? p + "%" : "—";
        const meter = row.querySelector("[data-meter]");
        if (meter) meter.style.width = p + "%";
        const pct = row.querySelector("[data-pct]");
        if (pct && row.dataset.target) pct.classList.toggle("hit", t > 0 && p >= Number(row.dataset.target));
      }
      const me = val("if_me");
      const map = val("if_map");
      const part = val("if_part");
      const ally = val("if_ally");
      const enemy = val("if_enemy");
      const thenEl = form.querySelector("input[name=then]");
      const then = thenEl ? thenEl.value.trim() : "";
      // Matches scopePhrase on the server: "As Ana, on Busan (Attack), vs. Winston".
      const bits = [me && `as ${me}`, map && `${map}${part ? ` (${part})` : ""}`, ally, enemy && enemy.replace(/^vs /, "vs. ")].filter(Boolean).join(", ");
      if (preview) preview.textContent = `${bits ? bits[0].toUpperCase() + bits.slice(1) : "…"}, ${then || "…"}.`;
      // Only the hero set: no trigger the game hands you, so it saves as a goal.
      const mode = (form.querySelector("input[name=lesson_mode]:checked") || {}).value;
      const asGoal = mode === "new" && !!(me && !map && !part && !ally && !enemy);
      if (nudge) nudge.hidden = !asGoal;
      if (preview && asGoal) preview.textContent = `New goal for ${me}: ${then || "…"}`;

      const missing = [];
      const goalsOk = [...form.querySelectorAll("[data-goal-row]:not([data-check-row])")].every((row) => {
        const sel = row.querySelector("select");
        return !sel.value || Number(row.querySelector("[data-t]").value) > 0;
      });
      if (!goalsOk) missing.push("goal counts");
      // A spot check: a count, or "Didn't come up" (which greys the counts).
      let checksOk = true;
      for (const row of form.querySelectorAll("[data-check-row]")) {
        const none = row.querySelector("[data-check-none]").checked;
        row.classList.toggle("off", none);
        if (!none && !(Number(row.querySelector("[data-t]").value) > 0)) checksOk = false;
      }
      if (!checksOk) missing.push("the spot check");
      const cuesOk = [...form.querySelectorAll("[data-cue-row]")].every((row) => row.querySelector("input:checked"));
      if (!cuesOk) missing.push("a grade on every cue");
      const sharpenOk = mode === "sharpen" && form.querySelector("input[name=sharpen_cue]:checked") && then && (map || ally || enemy);
      const newOk = mode === "new" && then && bits.length;
      const noLesson = form.querySelector("[data-no-lesson]");
      if (!(hasLesson || sharpenOk || newOk || (noLesson && noLesson.checked))) missing.push("a lesson, or tick Nothing new this game");
      finish.disabled = missing.length > 0;
      finish.textContent = mode === "new" && asGoal && then ? "Save as goal · mark reviewed" : "Mark reviewed";
      hint.textContent = missing.length ? `Still needed: ${missing.join(", ")}.` : "Ready to save.";
    }
    update();
  }

  ready(() => {
    // Sign-up: the browser's time zone.
    for (const tz of document.querySelectorAll("input[data-tz]")) {
      if (!tz.value) tz.value = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    }
    const data = document.getElementById("ref-data");
    const ref = data ? JSON.parse(data.textContent) : { heroes: [], maps: [] };
    setupPickers();
    const cueForm = document.querySelector("form[data-cue-form]");
    if (cueForm) setupCueForm(cueForm);
    const log = document.querySelector("form[data-log]");
    if (log) setupLog(log, ref);
    const reminder = document.querySelector("[data-reminder]");
    if (reminder) setupReminder(reminder);
    const logDlg = document.querySelector("dialog[data-log-dlg]");
    if (logDlg) setupLogDialog(logDlg);
    const review = document.querySelector("form[data-review]");
    if (review) setupReview(review);
  });
}

// Wrangler's bundler (esbuild, keepNames) wraps nested functions in
// __name(fn, "name") calls, so the shipped source needs a stand-in.
export const CLIENT_JS = `"use strict";\nvar __name = (fn) => fn;\nconst matchNames = ${matchNames.toString()};\nconst mentions = ${mentions.toString()};\nconst ROLE_ICONS = ${JSON.stringify(ROLE_ICONS)};\n(${client.toString()})();\n`;
