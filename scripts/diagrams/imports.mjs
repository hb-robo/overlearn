// Shared by gen-modules.mjs and gen-lineage.mjs: the JavaScript files under
// src/ and scripts/ and the static import graph between them.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const ROOTS = ["src", "scripts"];
const EXT = /\.(m?js|mts|ts)$/;
function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : EXT.test(n) ? [p] : [];
  });
}
const files = ROOTS.flatMap((r) => walk(join(ROOT, r))).map((p) => relative(ROOT, p)).sort();
const known = new Set(files);

const SPEC = /(?:\bimport\s+(?:[\w*{}\s,$]+?\s+from\s+)?|\bexport\s+(?:\*|\{[^}]*\})\s*(?:as\s+\w+\s*)?from\s+|\bimport\()\s*["']([^"']+)["']/g;
const edges = []; // [from, to]
const external = new Map(); // package -> importers
for (const f of files) {
  const src = readFileSync(join(ROOT, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const m of src.matchAll(SPEC)) {
    const spec = m[1];
    if (spec.startsWith("node:") || spec.startsWith("cloudflare:")) continue;
    if (!spec.startsWith(".")) {
      const pkg = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
      external.set(pkg, [...new Set([...(external.get(pkg) ?? []), f])]);
      continue;
    }
    const base = relative(ROOT, resolve(ROOT, dirname(f), spec));
    const hit = [base, `${base}.js`, `${base}.mjs`, `${base}.mts`, `${base}.ts`, join(base, "index.js")].find((c) => known.has(c));
    if (hit) edges.push([f, hit]);
  }
}
export const uniq = [...new Map(edges.map((e) => [e.join(">"), e])).values()];
export { files, external };
export const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
