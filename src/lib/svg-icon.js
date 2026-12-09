// Blizzard's career-page role icons are SVG sprites: the art sits in an
// element with id="icon" (a <symbol>, <g> or nested <svg>) whose own size
// doesn't match its link, so drawn as-is it renders at native size and
// clips. This cuts that element out into a standalone SVG with a viewBox,
// so it scales into any box (used as a CSS mask, like the other role
// icons). Scripts and event handlers are dropped; the response also gets a
// sandboxing CSP.
const MAX = 64 * 1024;

// eslint-disable-next-line security/detect-non-literal-regexp -- name is always a literal from this file
const attr = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`))?.[1] ?? null;

function viewBoxOf(tag) {
  const vb = attr(tag, "viewBox");
  if (vb && /^[\d\s.,-]+$/.test(vb)) return vb.trim();
  const w = parseFloat(attr(tag, "width")), h = parseFloat(attr(tag, "height"));
  return w > 0 && h > 0 ? `0 0 ${w} ${h}` : null;
}

export function standaloneIcon(text, id = "icon") {
  if (typeof text !== "string" || text.length > MAX) return null;
  const clean = text
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "");
  const root = clean.match(/<svg\b[^>]*>/i)?.[0];
  if (!root) return null;
  const safeId = String(id).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // eslint-disable-next-line security/detect-non-literal-regexp -- id is regex-escaped above
  const target = clean.match(new RegExp(`<(symbol|g|svg)\\b[^>]*\\sid\\s*=\\s*"${safeId}"[^>]*>`, "i"));
  let inner, vb;
  if (target && target.index > clean.indexOf(root)) {
    const name = target[1].toLowerCase();
    const start = target.index + target[0].length;
    const end = clean.indexOf(`</${name}>`, start);
    if (end < 0) return null;
    // A <g> keeps its own transform and fill, so it stays wrapped; a
    // symbol's or nested svg's children go in directly under its viewBox.
    inner = name === "g" ? clean.slice(target.index, end + 4) : clean.slice(start, end);
    vb = (name === "g" ? null : viewBoxOf(target[0])) ?? viewBoxOf(root);
  } else {
    inner = clean.slice(clean.indexOf(root) + root.length, clean.lastIndexOf("</svg>"));
    vb = viewBoxOf(root);
  }
  if (!vb) return null;
  // The defs a symbol may refer to (gradients, clip paths) come along.
  const defs = (clean.match(/<defs\b[\s\S]*?<\/defs>/gi) ?? []).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${vb}">${defs}${inner}</svg>`;
}
