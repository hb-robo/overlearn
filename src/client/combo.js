// The log form's search-and-pick boxes: pic() draws a hero portrait or map
// tile, combo() adds a suggestion list to an input, chips() turns an input
// into a row of removable picks. All three are DOM glue over pick-logic.js
// (unit tested); test/e2e/log-review.e2e.js drives them.
import { ROLE_ICONS } from "../icons.js";
import { addName, finishTyped, splitNames, step, suggest } from "./pick-logic.js";

// Small pictures from /media: a hero portrait (initial underneath, from
// data-i) or a map tile. Both are decoration; the name sits beside them.
export function pic(entry, cls) {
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

let uid = 0;
export function combo(input, list, onPick, onEnterEmpty) {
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
    items = suggest(input.value, list);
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
    if (e.key === "ArrowDown") { e.preventDefault(); hi = step(hi, items.length, 1); render(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); hi = step(hi, items.length, -1); render(); }
    else if (e.key === "Enter") { e.preventDefault(); choose(hi); }
    else if (e.key === "Tab" && !e.shiftKey) choose(hi);
    else if (e.key === "Escape") close();
  });
  input.addEventListener("blur", () => setTimeout(close, 100));
}

export function chips(block, list) {
  const input = block.querySelector("input[data-combo]");
  const holder = block.querySelector(".chips");
  const label = block.querySelector("label");
  const hidden = document.createElement("input");
  hidden.type = "hidden";
  hidden.name = input.name;
  input.removeAttribute("name");
  block.append(hidden);
  let names = splitNames(input.value);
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
    names = addName(names, name);
    input.value = "";
    sync();
  }
  combo(input, list, add, () => {
    const name = finishTyped(input.value, list, { keepUnmatched: false });
    if (name) add(name);
  });
  // Anything typed but not picked when the form is sent still counts.
  input.form.addEventListener("submit", () => {
    const name = finishTyped(input.value, list, { keepUnmatched: true });
    if (name) add(name);
  });
  sync();
}
