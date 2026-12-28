// Capitalize the first letter: "gold" -> "Gold".
export const cap = (s) => s[0].toUpperCase() + s.slice(1);

// "Soldier: 76" -> "soldier-76".
export const slugOf = (name) =>
  String(name).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
