# Architecture diagrams

All generated from the code, so they can't drift. Run `npm run diagrams` after a migration or when files move.

| Diagram | File | Made from |
|---|---|---|
| Database tables, by group (dbdiagram.io) | [../data-model/overlearn.dbml](../data-model/overlearn.dbml) | migrations + [dbml-meta.json](../data-model/dbml-meta.json) |
| Same, groups as mock schemas | [../data-model/overlearn-schemas.dbml](../data-model/overlearn-schemas.dbml) | same |
| Database tables, in the browser (Mermaid) | [../data-model/er.md](../data-model/er.md) | same |
| JavaScript files and who imports whom | [modules.md](modules.md) | `import` statements in `src/` and `scripts/` |
| Data lineage: which pages reach which tables, which code touches each table, triggers and views | [lineage.md](lineage.md) | SQL text in `src/` followed through function calls, plus triggers and views from the migrations |

Scripts live in `scripts/diagrams/`. `schema.mjs` applies every migration to an in-memory SQLite database and reads the result with PRAGMAs, so the structure is always the real one.

**What the database can't hold** (groups, colors, notes, which INTEGER columns are booleans) lives in `docs/data-model/dbml-meta.json`. A new table must be added to a group there or `npm test` and `npm run diagrams` fail with the table's name. Column notes are keyed by table then column.
