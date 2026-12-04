// Copied from legacy/ow-tracker/src/ow/notes.js (guessLessons), which can't be
// imported here because that file also pulls in the old Worker's auth and
// HTML helpers. Keep the two in step if the legacy copy is ever updated.

const key = (v) => String(v ?? "").trim().toLowerCase();

// A first guess at a note's lessons: one per line. Old notes mostly read
// "Orisa: …" or "Numbani: …", so a prefix naming heroes or a map becomes
// the target (one lesson per hero for "Reaper/Winston: …"); anything else
// is general, with the line kept whole.
export function guessLessons(note, { heroes, maps }) {
  const find = (list, part) =>
    list.find((x) => key(x.name) === part)
    ?? (part.length >= 3 ? list.find((x) => key(x.name).startsWith(part)) : undefined);

  return String(note ?? "").split("\n").map((l) => l.trim()).filter(Boolean).flatMap((line) => {
    const [, prefix, rest] = line.match(/^([^:]{1,40}?):\s*(.+)$/) ?? [];
    const parts = prefix ? prefix.split(/[/,]/).map((p) => key(p).replace(/^vs\.?\s+/, "")) : [];
    const targets = parts.map((p) => {
      const map = heroes.some((h) => key(h.name) === p) ? null : find(maps, p);
      if (map) return map.name;
      const hero = find(heroes, p);
      return hero ? `vs ${hero.name}` : null;
    });
    if (!targets.length || targets.includes(null)) return [{ about: "general", body: line }];
    return targets.map((about) => ({ about, body: rest }));
  });
}
