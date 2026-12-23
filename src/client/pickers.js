// Searchable pickers (src/pages/form-bits.js scopePicker / mapPicker): the
// native select stays in the page and does the submitting; this hides it and
// puts a button + search box in front, filled from the picker's <template>. A
// pick sets the select and fires its change event, so data-autosubmit and the
// cue preview react as they did to the select. The matching rules are in
// pick-logic.js (unit tested).
import { matchesQuery, normKey, stepClamped } from "./pick-logic.js";

export function setupPickers() {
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
      o.dataset.key = normKey(r.dataset.s);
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
      const q = normKey(search.value);
      for (const o of items) o.hidden = !matchesQuery(o.dataset.key, q);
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
      if (e.key === "ArrowDown") { e.preventDefault(); activate(vis[stepClamped(i, vis.length, 1)]); }
      else if (e.key === "ArrowUp") { e.preventDefault(); activate(vis[stepClamped(i, vis.length, -1)]); }
      else if (e.key === "Enter") { e.preventDefault(); if (vis[i]) choose(vis[i]); }
      else if (e.key === "Escape") { e.preventDefault(); close(); btn.focus(); }
      else if (e.key === "Tab") close();
    });
    paint();
  }
}
