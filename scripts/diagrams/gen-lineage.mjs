// Generates docs/architecture/lineage.md: data lineage, i.e. where data comes
// from and goes to.
//   1. Page -> table: which tables each route module can read or write (the SQL
//      in the module and in everything it imports).
//   2. Table -> code: which files read and write each table.
//   3. Inside the database: triggers that write other tables, views and what
//      they select from.
// It scans SQL text and follows top-level function calls, so it is an upper bound
// (every branch of a function counts) and can miss calls made through objects. Dynamic table names (`FROM ${table}`) are shown as "named in code":
// a string equal to a table name, access unknown.
//   node scripts/diagrams/gen-lineage.mjs [--check]
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ROOT, files, stripComments, uniq } from "./imports.mjs";
import { loadSchema } from "./schema.mjs";

const meta = JSON.parse(readFileSync(new URL("../../docs/data-model/dbml-meta.json", import.meta.url), "utf8"));
const schema = loadSchema();
const groupOf = new Map(meta.groups.flatMap((g) => g.tables.map((t) => [t, g.name])));
const viewSql = new Map(schema.views.map((v) => [v.name, v.sql]));
const known = new Set([...groupOf.keys(), ...viewSql.keys()]);
const id = (s) => s.replace(/\W/g, "_");

// --- function-level access ----------------------------------------------
// Each top-level function or const is a node "file#name" with the tables its own
// text touches. Edges go to any imported or same-file name it mentions, so a page
// handler is only credited with the data functions it (transitively) calls.
const WRITE = /\b(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM)\s+([a-z_][a-z0-9_]*)/g;
const READ = /\b(?:FROM|JOIN)\s+([a-z_][a-z0-9_]*)/g;
const DECL = /^(?:export\s+)?(?:async\s+)?(?:function\s*\*?\s*(\w+)|(?:const|let|var)\s+(\w+)\s*=)/gm;
const nodes = new Map(); // "file#name" -> {file,name,text,w,r,d,calls:Set}
const fileNodes = new Map(); // file -> Map(name -> node)
const srcFiles = files.filter((f) => f.startsWith("src/"));
const resolveImport = (from, spec) => {
  const hit = uniq.filter(([a]) => a === from).map(([, b]) => b);
  const base = join(dirname(from), spec).replace(/\\/g, "/");
  return hit.find((h) => h === base || h === `${base}.js` || h === `${base}/index.js`);
};
const imports = new Map(); // file -> {names: Map(local -> [file, exported]), spaces: Map(local -> file)}
for (const f of srcFiles) {
  const src = stripComments(readFileSync(join(ROOT, f), "utf8"));
  const names = new Map(), spaces = new Map();
  for (const m of src.matchAll(/import\s+([^;]*?)\s+from\s+["'](\.[^"']+)["']/g)) {
    const target = resolveImport(f, m[2]);
    if (!target) continue;
    const ns = m[1].match(/\*\s+as\s+(\w+)/);
    if (ns) spaces.set(ns[1], target);
    for (const n of (m[1].match(/\{([^}]*)\}/)?.[1] ?? "").split(",")) {
      const [orig, local] = n.trim().split(/\s+as\s+/);
      if (orig) names.set(local ?? orig, [target, orig]);
    }
  }
  imports.set(f, { names, spaces });
  const decls = [...src.matchAll(DECL)].map((m) => ({ name: m[1] ?? m[2], at: m.index }));
  const map = new Map();
  decls.forEach((d, i) => {
    const text = src.slice(d.at, decls[i + 1]?.at ?? src.length);
    const n = { file: f, name: d.name, text, w: new Set(), r: new Set(), d: new Set(), calls: new Set() };
    for (const m of text.matchAll(WRITE)) if (known.has(m[1])) n.w.add(m[1]);
    const dels = new Map();
    for (const m of text.matchAll(/DELETE\s+FROM\s+([a-z_][a-z0-9_]*)/g)) dels.set(m[1], (dels.get(m[1]) ?? 0) + 1);
    const reads = new Map();
    for (const m of text.matchAll(READ)) if (known.has(m[1])) reads.set(m[1], (reads.get(m[1]) ?? 0) + 1);
    for (const [t, c] of reads) if (c > (dels.get(t) ?? 0)) n.r.add(t);
    // A const holding an SQL fragment (JOIN ow_matches ...) counts its table words as reads.
    if (/^(?:export\s+)?(?:const|let)\s/.test(text) && !/=>|function/.test(text.split("\n")[0]))
      for (const m of text.matchAll(/\b([a-z][a-z0-9_]*)\b/g)) if (known.has(m[1]) && !n.w.has(m[1])) n.r.add(m[1]);
    for (const m of text.matchAll(/["'`]([a-z][a-z0-9_]*)["'`]/g)) if (known.has(m[1]) && !n.w.has(m[1]) && !n.r.has(m[1])) n.d.add(m[1]);
    map.set(d.name, n);
    nodes.set(`${f}#${d.name}`, n);
  });
  fileNodes.set(f, map);
}
// Calls only: `name(` not preceded by a dot, so a local variable called `slot` or `follow` is not a call.
const idents = (text) => new Set([...text.matchAll(/(?<![.\w$])([A-Za-z_]\w*)\s*\(/g)].map((m) => m[1]));
for (const n of nodes.values()) {
  const { names, spaces } = imports.get(n.file);
  for (const w of idents(n.text)) {
    if (w !== n.name && fileNodes.get(n.file).has(w)) n.calls.add(`${n.file}#${w}`);
    const imp = names.get(w);
    if (imp && fileNodes.get(imp[0])?.has(imp[1])) n.calls.add(`${imp[0]}#${imp[1]}`);
  }
  for (const m of n.text.matchAll(/(?<![.\w$])(\w+)\.(\w+)\s*\(/g)) {
    const t = spaces.get(m[1]);
    if (t && fileNodes.get(t)?.has(m[2])) n.calls.add(`${t}#${m[2]}`);
  }
}
const direct = new Map(); // file -> {w, r, d}
for (const n of nodes.values()) {
  const a = direct.get(n.file) ?? { w: new Set(), r: new Set(), d: new Set() };
  n.w.forEach((t) => a.w.add(t));
  n.r.forEach((t) => a.r.add(t));
  n.d.forEach((t) => a.d.add(t));
  direct.set(n.file, a);
}
const importsOf = new Map(files.map((f) => [f, []]));
for (const [a, b] of uniq) importsOf.get(a).push(b);

// --- table -> code -------------------------------------------------------
const byTable = (kind) => {
  const m = new Map();
  for (const [f, acc] of direct) for (const t of acc[kind]) m.set(t, [...(m.get(t) ?? []), f]);
  return m;
};
const writers = byTable("w"), readers = byTable("r"), named = byTable("d");
const short = (f) => f.replace(/^src\//, "");
const list = (fs = []) => (fs.length ? fs.map((f) => `\`${short(f)}\``).join(", ") : "—");

// --- route module -> tables ---------------------------------------------
const index = stripComments(readFileSync(join(ROOT, "src/index.js"), "utf8"));
const ns = new Map([...index.matchAll(/import \* as (\w+) from "\.\/([^"]+)"/g)].map((m) => [m[1], `src/${m[2]}`]));
const routes = new Map(); // module file -> {routes: [], handlers: Set(name)}
for (const m of index.matchAll(/^\s*\["(GET|POST)", ([^,]+), (\w+)\.(\w+)/gm)) {
  const file = ns.get(m[3]);
  if (!file) continue;
  const e = routes.get(file) ?? { routes: [], handlers: new Set() };
  e.routes.push(`${m[1]} ${m[2].replace(/^["`]|["`]$/g, "")}`);
  e.handlers.add(m[4]);
  routes.set(file, e);
}
const reach = (starts) => {
  const seen = new Set(starts);
  const stack = [...starts];
  while (stack.length) for (const n of nodes.get(stack.pop())?.calls ?? []) if (!seen.has(n)) { seen.add(n); stack.push(n); }
  return seen;
};
const modules = [...routes.keys()].sort().map((file) => {
  const w = new Set(), r = new Set();
  for (const key of reach([...routes.get(file).handlers].map((h) => `${file}#${h}`))) {
    const n = nodes.get(key);
    n?.w.forEach((t) => w.add(t));
    n?.r.forEach((t) => r.add(t));
  }
  for (const t of w) r.delete(t);
  return { file, routes: routes.get(file).routes, w, r };
});
const groups = (set) => [...new Set([...set].map((t) => groupOf.get(t) ?? "views"))];

// --- inside the database -------------------------------------------------
const tablesIn = (sql, re, skip) => new Set([...sql.matchAll(re)].map((m) => m[1]).filter((t) => known.has(t) && t !== skip));
const trig = schema.triggers.map((t) => {
  const body = t.sql.replace(/^[\s\S]*?\bBEGIN\b/i, "");
  const writes = tablesIn(body, /\b(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE|DELETE\s+FROM)\s+([a-z_][a-z0-9_]*)/gi);
  return { ...t, writes, guard: /RAISE\s*\(/i.test(body) && !writes.size };
});
const derived = trig.filter((t) => t.writes.size);
const guards = trig.filter((t) => t.guard);

const out = [
  "# Data lineage",
  "",
  `Generated by \`npm run diagrams\` by scanning the SQL in \`src/\` and the migrations (0001-${schema.lastMigration}); do not edit by hand. Pair it with [modules.md](modules.md) (who imports whom) and [er.md](../data-model/er.md) (how tables relate).`,
  "",
  "**Read this as an upper bound.** A route is credited with every table touched by the functions it can reach through calls, so a function that reads a table in one branch still counts as a reader. Only direct calls (`name(...)` or `module.name(...)`) are followed, so a function passed as a callback or called through an object may be missed. Names built at runtime (`FROM ${table}`) show up as *named in code*, access unknown.",
  "",
  "## Which tables each page can reach",
  "",
  "Route modules are the files `src/index.js` sends requests to. The diagram shows only writes (arrow label = tables written in that group), because reads reach nearly every group and drown the picture; the table under it lists reads by group.",
  "",
  "```mermaid",
  "flowchart LR",
  ...modules.filter((m) => m.w.size).map((m) => `  ${id(m.file)}["${short(m.file).replace(/^pages\//, "")}"]`),
  ...meta.groups.map((g) => `  ${g.name}[("${g.name}")]\n  style ${g.name} fill:${g.color}33,stroke:${g.color}`),
];
for (const m of modules) {
  for (const g of meta.groups) {
    const nw = [...m.w].filter((t) => groupOf.get(t) === g.name).length;
    if (nw) out.push(`  ${id(m.file)} -->|${nw}| ${g.name}`);
  }
}
out.push("```", "", "| Route module | Routes | Writes | Reads |", "|---|---|---|---|");
for (const m of modules)
  out.push(`| \`${short(m.file)}\` | ${m.routes.length} | ${[...m.w].sort().map((t) => `\`${t}\``).join(", ") || "—"} | ${groups(m.r).sort().join(", ") || "—"} (${m.r.size}) |`);
out.push("", "Reads are summarised by group to stay readable; the full per-table lists are below under each table.", "");

out.push("## Which code touches each table", "", "Direct access only (the file's own SQL). *Named in code* = the table's name appears as a string but the SQL is built at runtime.", "");
for (const g of meta.groups) {
  out.push(`### ${g.name}`, "", "| Table | Written by | Read by | Named in code |", "|---|---|---|---|");
  for (const t of g.tables) out.push(`| \`${t}\` | ${list(writers.get(t))} | ${list(readers.get(t))} | ${list(named.get(t))} |`);
  out.push("");
}
const unused = [...groupOf.keys()].filter((t) => !writers.has(t) && !readers.has(t) && !named.has(t));
out.push("### Tables no source file mentions", "", "Only migrations, triggers or other tables' foreign keys touch these (or they are dead):", "", unused.length ? unused.map((t) => `- \`${t}\``).join("\n") : "None.", "");
const neverWritten = [...groupOf.keys()].filter((t) => !writers.has(t) && !named.has(t) && !unused.includes(t));
out.push("### Read by code but never written by it", "", "Filled by migrations (seed data), triggers, or the Worker's cron/sync paths I couldn't see:", "", neverWritten.length ? neverWritten.map((t) => `- \`${t}\`${derived.some((d) => d.writes.has(t)) ? " (filled by triggers)" : ""}`).join("\n") : "None.", "");

out.push("## Inside the database", "", "### Triggers that write other tables", "", "A write to the left table also changes the right tables, with no application code involved.", "", "```mermaid", "flowchart LR");
const pair = new Map();
for (const t of derived) for (const w of t.writes) if (w !== t.onTable) pair.set(`${t.onTable}|${w}`, (pair.get(`${t.onTable}|${w}`) ?? 0) + 1);
out.push(...[...pair].map(([k, n]) => `  ${id(k.split("|")[0])}["${k.split("|")[0]}"] -->|${n} trigger${n === 1 ? "" : "s"}| ${id(k.split("|")[1])}["${k.split("|")[1]}"]`), "```", "");
out.push("| Trigger | Fires on | Also writes |", "|---|---|---|", ...derived.map((t) => `| \`${t.name}\` | \`${t.onTable}\` | ${[...t.writes].map((w) => `\`${w}\``).join(", ")} |`), "");
out.push(`### Guard triggers`, "", `${guards.length} triggers only validate (they \`RAISE\` and write nothing), for example keeping a pick in the same game as its item:`, "", ...guards.map((t) => `- \`${t.name}\` on \`${t.onTable}\``), "");
out.push("### Views", "", "| View | Selects from |", "|---|---|", ...schema.views.map((v) => `| \`${v.name}\` | ${[...tablesIn(v.sql, /\b(?:FROM|JOIN)\s+([a-z_][a-z0-9_]*)/gi, v.name)].map((t) => `\`${t}\``).join(", ")} |`), "");

const text = out.join("\n");
const target = join(ROOT, "docs/architecture/lineage.md");
if (process.argv.includes("--check")) {
  let cur = "";
  try {
    cur = readFileSync(target, "utf8");
  } catch {
    cur = "";
  }
  if (cur !== text) {
    console.error("docs/architecture/lineage.md is out of date: run `npm run diagrams`");
    process.exit(1);
  }
  console.log("lineage.md is up to date");
} else {
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
  console.log(`wrote lineage.md (${modules.length} route modules, ${derived.length} derived-write triggers, ${unused.length} unmentioned tables)`);
}
