// Capitalize the first letter: "gold" -> "Gold".
export const cap = (s) => s[0].toUpperCase() + s.slice(1);

// "Soldier: 76" -> "soldier-76".
export const slugOf = (name) =>
  String(name).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

// Letters and digits only, for matching names whose hyphens differ between
// sources: "d-mon" and "dmon" -> "dmon".
export const flattenString = (str) => String(str).toLowerCase().replace(/[^a-z0-9]/g, "");

// Display name for a key that came without one: "brand-new" -> "Brand New".
export const nameFromKey = (key) => String(key).replace(/(^|-)(\w)/g, (_, dash, letter) => (dash ? " " : "") + letter.toUpperCase());
