// The browser script's entry point (served as /app.js). Every page works
// without it; this adds the interactions on top and starts each piece that its
// page has: the account menu, copy buttons, row links, the cue form, the log
// form, the practice reminder, the Log a game dialog and the review form. The
// pieces and their tested logic are the other files in this folder.
//
// Bundled and minified into /app.js by scripts/build-client.mjs (esbuild), so
// it imports like any module. The bundle is generated, not committed.
import { setupLog } from "./log-form.js";
import { setupLogDialog } from "./log-dialog.js";
import { setupPickers } from "./pickers.js";
import { setupReminder } from "./reminder.js";
import { setupReview } from "./review-form.js";
import { safeSubmit } from "./safe-submit.js";

export function client() {
  document.documentElement.classList.add("js");

  // Settings used to be one page. An old /settings#tracking link (an email,
  // a bookmark) goes to the page that section moved to.
  if (location.pathname === "/settings" && location.hash) {
    var moved = { tracking: "/settings/log", "queue-break": "/settings/log", visibility: "/settings/privacy", suggestions: "/settings/privacy", notifications: "/settings/privacy", coaching: "/settings/coaching", "coach-profile": "/settings/coaching" }[location.hash.slice(1)];
    if (moved) location.replace(moved + location.search + location.hash);
  }

  // A rejected form comes back as a new page: put focus on the error so a
  // keyboard or screen reader user starts there, not at the top of the page.
  function ready(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn);
    else fn();
  }
  ready(function () {
    var err = document.querySelector("[data-error]");
    if (err) err.focus();
  });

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

  // Goal and cue forms: the picture beside each picker follows its select.
  // Pictures come from the page's <template data-faces>, keyed by id.
  function faceFrom(form, id) {
    const tpl = form.querySelector("template[data-faces]");
    const hit = tpl && tpl.content.querySelector(`[data-id="${CSS.escape(id)}"]`);
    return hit && hit.firstElementChild ? hit.firstElementChild.cloneNode(true) : null;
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
    if (log) {
      setupLog(log, ref);
      safeSubmit(log);
    }
    const reminder = document.querySelector("[data-reminder]");
    if (reminder) setupReminder(reminder);
    const logDlg = document.querySelector("dialog[data-log-dlg]");
    if (logDlg) setupLogDialog(logDlg, setupLog);
    const review = document.querySelector("form[data-review]");
    if (review) {
      setupReview(review, ref);
      safeSubmit(review);
    }
  });
}

client();
