// Tiny HTML templating: html`...` escapes every interpolated value unless it
// is itself html`...` output (or raw()). Arrays render item by item, and
// null / undefined / false render as nothing, so `${cond && html`...`}` works.

class Safe {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function esc(v) {
  return String(v).replace(/[&<>"']/g, (c) => ESC[c]);
}

export const raw = (s) => new Safe(String(s));

function render(v) {
  if (v == null || v === false) return "";
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(render).join("");
  return esc(v);
}

export function html(strings, ...vals) {
  let out = strings[0];
  for (let i = 0; i < vals.length; i++) out += render(vals[i]) + strings[i + 1];
  return new Safe(out);
}

// <option> list. items: [{ value, label }]; selected compares as strings.
export function options(items, selected) {
  return items.map(
    (o) => html`<option value="${o.value}"${String(o.value) === String(selected ?? "") ? raw(" selected") : ""}>${o.label}</option>`,
  );
}
