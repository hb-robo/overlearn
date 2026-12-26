# Guided tour: infra and code

Written from the code on `main` (migrations up to 0087). Where this disagrees with older notes or plan docs, trust this and the code.

## Part 1. Infra: what happens from merge to prod

### The pieces (all Cloudflare, nothing else)

| Piece | What it is | Where it is configured |
| --- | --- | --- |
| **Worker** | One JavaScript program (`src/index.js`) that answers every HTTP request. Runs on Cloudflare's edge in the `workerd` runtime. There is no server to manage. | `wrangler.toml` (`main = "./src/index.js"`) |
| **D1** | Cloudflare's hosted SQLite. The Worker sees it as `env.DB`. One database per environment. | `[[d1_databases]]` blocks |
| **Static assets** | Files in `public/` (icons, manifest, link-preview images). A request that matches one is answered by Cloudflare and **never reaches the Worker**. | `[assets]` |
| **Cron trigger** | Every 3 hours Cloudflare calls `scheduled()` in `src/index.js`: it reads Overwatch patch notes (`src/data/patch-watch.js`) and syncs the hero kit (`src/data/ow-kit.js`). | `[triggers]` |
| **Email Service** | Sends login codes. Bound as `env.EMAIL`; only staging and prod have it. | `send_email` in `[env.*]` |
| **Workers Logs** | `console.log/error` output searchable in the dashboard. | `[observability]` |

R2 is mentioned in older notes but nothing in `wrangler.toml` uses it today.

### Three environments, one config file

`wrangler.toml` holds the defaults (that is **local dev**: a placeholder D1 id, `APP_ORIGIN = http://localhost:8787`) and two overrides:

- `[env.staging]` -> Worker `overlearn-staging`, D1 `overlearn-staging`, https://staging.overlearn.hayden.cool
- `[env.prod]` -> Worker `overlearn-prod`, D1 `overlearn-prod`, https://overlearn.hayden.cool

Same code in all three; only the bindings and variables differ. `APP_ORIGIN` is how the app knows its own domain (the move to overlearn.gg is meant to be a change to this value).

### What happens when you merge to `main`

1. **On every pull request** (`.github/workflows/ci.yml`): a `changes` job looks at which files changed and only runs the jobs that matter. The `test` job runs `npm run lint`, `typecheck`, `npm test`, and a `wrangler deploy --dry-run` for both envs (bundles the Worker and validates the config without touching Cloudflare). Other jobs: `sql` (sqlfluff lint on migrations), `e2e` (browser test), dependency audit, secret scanning. Nothing in CI can change Cloudflare.
2. **On merge to `main`** (`deploy.yml`, skipped for docs-only changes): deploy to **staging**, and if that succeeds, deploy to **prod** in the same run. So merge = release.
3. **Each deploy** (`deploy-env.yml`) does, in this order:
   1. Check that the D1 id in `wrangler.toml` matches the database Cloudflare has by that name (stops you migrating the wrong one).
   2. `wrangler d1 migrations apply ... --remote`: new files in `migrations/` run against the real database.
   3. `wrangler deploy --env <env>`: uploads the new Worker (this also runs `scripts/build-client.mjs`, the `[build]` command).
   4. Curl `/healthz` and require `{"ok":true}`.

The order matters: schema first, code second. So a migration must keep working with the **old** code for the minute until the new code lands. Concurrency is one deploy per environment at a time, and a running deploy is never cancelled mid-migration.

Secrets are the GitHub Actions secret `CF_DEPLOY_TOKEN` and variable `CLOUDFLARE_ACCOUNT_ID` (see `docs/ci.md`). Terraform and HCP were removed; resources are created by hand with `wrangler`.

### The one risky edge

Migrations are one-way and run on prod data on merge. That is why the notes say to bookmark D1 Time Travel before a prod merge: `npx wrangler d1 time-travel info overlearn-prod --env prod` prints a bookmark you can restore to. Local testing: `npm run db:migrate:local` after wiping `.wrangler/`.

## Part 2. Code

### Map of the folders

```
src/index.js        the router and request lifecycle (read this file first)
src/pages/          one file per area; each exports handlers that return a Response
src/data/           SQL. Pages call these; almost no SQL lives in pages
src/lib/            small shared tools: html templating, auth, http helpers, ulid, time
src/games/          per-game knowledge (ow2.js: heroes, maps, shorthand, patch-notes reader)
src/client/         JavaScript that runs in the browser (bundled to /app.js by esbuild)
src/style.js        the CSS, as a JS string
migrations/         0001..0087 numbered SQL files, applied in order, never edited after merge
test/               node --test; test/helpers/d1.js fakes D1 on node:sqlite
docs/data-model/    overlearn.dbml, the schema map
```

There is no framework. The whole app is: a list of routes, functions that read the database and return HTML strings, and a tiny `html` tagged template (`src/lib/html.js`) that escapes everything you interpolate unless it is already html. Pages are server-rendered; the browser script only adds behaviour to the log and review forms.

### The request lifecycle (`fetch` in `src/index.js`)

For every request that is not a static file:

1. `/healthz` and `/robots.txt` are answered immediately.
2. `match()` finds the route in the `ROUTES` array: `[method, path regex, handler, access]`. Unknown path -> 404 page; known path wrong method -> 405.
3. POSTs are refused unless same-origin (CSRF guard).
4. `currentUser()` (`src/lib/auth.js`) reads the `__Host-overlearn-session` cookie, hashes it, and looks it up in `sessions`. The cookie holds a random token; the table only stores its SHA-256.
5. A `ctx` object is built: `{ request, env, url, db, user, settings, flags, game, ref(), ... }`. This is the single argument every handler receives.
6. Access check: `public`, `user` (must be signed in, else redirect to `/login`), `admin`. A new account without `setup_at` is sent to `/welcome` first.
7. `ctx.game` is loaded (the one seeded game, Overwatch), and `ctx.ref()` is a lazy loader for reference data (heroes, maps, modes) cached per request.
8. The handler runs. Anything it throws becomes an error page; `HttpError` carries a status, anything else is a 500 logged with `console.error`.

### Trace A: logging a game (`POST /log`)

The form is built by `logForm()` in `src/pages/log.js`; the browser script `src/client/log-form.js` adds the pickers and the shorthand ("rein" -> Reinhardt).

1. Route `["POST", "/log", log.save, "user"]`.
2. `save(ctx)` in `src/pages/log.js`: `readForm` -> `readValues` (raw strings) -> `resolveAll` (matches typed names to ids using `ctx.ref()`; pushes friendly errors instead of throwing).
3. Errors -> the same form is re-rendered with the values kept. No errors -> pick which goal is active for each hero (`pickGoal`), work out the carried-over mood check-in, then `saveMatch(...)`.
4. `saveMatch` in `src/data/matches.js` builds a list of prepared statements and sends them as one `db.batch()`, i.e. one transaction. Rows written: `matches` (the generic game record), `ow_matches` (Overwatch-only fields: mode, format, comp, stack, patch), `match_picks` (one row per hero or map pick, `slot` = `me` / `ally` / `enemy` / `map`), `ow_pick_parts` / `ow_pick_situations` (which parts of a map), `goal_counts`, `checkins`. IDs are ULIDs (`src/lib/ulid.js`): sortable, time-prefixed text.
5. Back in `save`: settings updated, optional cue grades saved, then `redirect("/log?saved=<id>")` (post/redirect/get).

Why the odd split into `matches` + `ow_matches` + `match_picks`? That is the multi-game direction in `docs/data-model/multi-game-direction.md`: generic practice tables, plus per-game fact tables prefixed `ow_`.

### Trace B: reading a page (`GET /plan`)

1. Route -> `plan.show` in `src/pages/plan.js`.
2. It loads data through `src/data/plan.js` (`loadPlan`): goals, cues, their scopes (`item_scope`), scheduling state. A lot of work is done in SQL and then arranged in JavaScript.
3. `render()` returns `page(ctx, { title, heading, body: html\`...\` })`. `page()` in `src/pages/layout.js` wraps the body in the site shell (header, nav, the CSS and `/app.js` tags) and returns a `Response`.

Every page follows this shape: data function -> `html` template -> `page()`.

### Trace C: reviewing a game (`POST /games/:id/review`)

`review.save` in `src/pages/review.js` validates goal counts, which cues came up (`surfacedCues`: cues whose scope matches this game's heroes, map and allies/enemies), their grades, and the lesson. `saveReview` in `src/data/matches.js` writes it all in one batch. Cue due dates are not stored incrementally: `replaySchedule()` in `src/data/schedule.js` recomputes the whole schedule from the grade history, so editing an old grade gives the same result as if it had always been that grade.

### The scheduled path (cron)

No request involved. Cloudflare calls `scheduled()` in `src/index.js`, which calls `watchPatches` (fetch Blizzard patch notes -> `recordDetected` -> `patches` rows so replay codes get a "review by" date) and `syncKit`. Test it locally with `npx wrangler dev --test-scheduled` and then `curl "http://localhost:8787/__scheduled"` (needs network access to Blizzard).

### Conventions worth knowing

- Every query that loads a user's row filters on `user_id`; someone else's id is a 404. `test/ownership.test.js` guards this.
- Migrations are append-only. Never edit a merged one; add the next number. Run `npm run lint:sql` before pushing (CI has failed on this before).
- New per-game fact tables are prefixed (`ow_`) and have no `game_id`; generic tables keep `game_id`.
- Shared renderers have guard tests so pages cannot drift apart (for example the goal row used in Plan, Play and the profile).
- `src/client-bundle.js` is generated; never edit or commit it.

## Part 3. If you want tracing later

Cloudflare Workers has built-in observability (already on via `[observability]`): logs per request. Tracing is a beta setting in `wrangler.toml` and shows each request's calls to D1 and `fetch`. It will not show your own function names without custom spans, so for learning the code, the debugger in `docs/guide/local-dev.md` gives much more.
