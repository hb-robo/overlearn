// Shorthand matching for heroes and maps: "kr" -> King's Row, "jpc" -> Jetpack
// Cat, "wid" -> Widowmaker. The same function runs on the server (to resolve
// what was typed) and in the browser (served inside /app.js via toString), so
// it must stay self-contained: no imports, no outer variables.
//
// entries: [{ name, tag, aliases: [] }]. Returns up to 6 best matches,
// [{ name, tag, via }], via = the alias that matched.
export function matchNames(text, entries) {
  const norm = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();
  const subseq = (q, t) => {
    let i = 0;
    for (let j = 0; j < t.length && i < q.length; j++) if (t[j] === q[i]) i++;
    return i === q.length;
  };
  const q = norm(text).replace(/ /g, "");
  if (!q) return [];
  return entries
    .map((e) => {
      const n = norm(e.name);
      const words = n.split(" ").filter(Boolean);
      const flat = n.replace(/ /g, "");
      const init = words.map((w) => w[0]).join("");
      const aliases = e.aliases || [];
      let sc = 0;
      let via = "";
      if (flat === q) sc = 110;
      else if (aliases.includes(q)) { sc = 100; via = q; }
      else if (flat.startsWith(q)) sc = 90;
      else if (words.some((w) => w.startsWith(q))) sc = 80;
      else if (aliases.some((a) => a.startsWith(q))) { sc = 75; via = aliases.find((a) => a.startsWith(q)); }
      else if (q.length > 1 && init.startsWith(q)) sc = 70;
      else if (q.length > 2 && subseq(q, flat)) sc = 40;
      return { name: e.name, tag: e.tag, via, sc };
    })
    .filter((x) => x.sc > 0)
    .sort((a, b) => b.sc - a.sc || a.name.localeCompare(b.name))
    .slice(0, 6);
}

// Best single match, or null.
export function resolveName(text, entries) {
  return matchNames(text, entries)[0]?.name ?? null;
}

// Whole-word mention check for goal notes: does the text name any of the
// terms ("Winston", "monkey", "MEKA Base")? Same rules as matchNames: runs
// on both sides, so self-contained.
export function mentions(text, terms) {
  const norm = (t) => " " + String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
  const t = norm(text);
  return terms.some((term) => {
    const n = norm(term);
    return n.trim().length > 0 && t.includes(n);
  });
}
