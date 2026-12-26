# Run Overlearn on your machine and step through it

This is the fastest way to learn the code: run the real Worker locally, log a game, and watch the form turn into database rows. Everything here was run against the current `main`.

## 1. One-time setup

Needs Node 24 (the repo's `.devcontainer` and CI both use 24).

```bash
npm ci                      # installs wrangler, esbuild, etc.
npm run db:migrate:local    # applies migrations/0001..0087 to a local SQLite D1
npm run dev                 # builds the browser bundle, then `wrangler dev`
```

Open http://localhost:8787. `/healthz` should answer `{"ok":true}`.

**What just happened.** `wrangler dev` runs your Worker inside `workerd` (the same runtime as production) and gives it a local stand-in for D1: a SQLite file under `.wrangler/state/v3/d1/`. It is gitignored and totally separate from staging and prod. To start over, stop the server and delete `.wrangler/`, then migrate again. `npm run dev` first runs `scripts/build-client.mjs` (the `predev` hook), which bundles `src/client/main.js` into the gitignored `src/client-bundle.js` that the Worker serves as `/app.js`.

## 2. Make an account (no email needed)

Go to `/signup`: pick a handle, a 10+ character password, type it twice. You land on `/welcome`, then `/start`. If you would rather use the email-code login, `DEV_EMAIL_LOG = "1"` in `wrangler.toml` prints the code in the terminal running `wrangler dev` instead of sending mail.

Gotcha: the session cookie is `__Host-` prefixed (Secure). Browsers accept that on `http://localhost`, but curl will not send it back unless you pass it by hand, so use a browser.

## 3. Attach a debugger

`wrangler dev` always opens an inspector on port 9229 (I checked `http://localhost:9229/json` answers). Two ways in:

**Chrome DevTools (no setup).** With `npm run dev` running, press `d` in its terminal if your wrangler version lists that hotkey, or open the `devtoolsFrontendUrl` from `http://localhost:9229/json` in Chrome. The Sources tab shows your modules (`src/index.js`, `src/pages/log.js`, ...). Click a line number to set a breakpoint.

**VS Code.** Add `.vscode/launch.json`:

```json
{
  "version": "0.2.0",
  "configurations": [
    {
      "name": "Attach to wrangler dev",
      "type": "node",
      "request": "attach",
      "port": 9229,
      "attachSimplePostMessage": false,
      "continueOnAttach": true,
      "restart": true,
      "sourceMaps": true,
      "resolveSourceMapLocations": null
    }
  ]
}
```

Run `npm run dev` in a terminal first, then start this configuration. Breakpoints go in the real files.

Two things to know. The code is plain JavaScript, so breakpoints land on the right lines. A breakpoint pauses the whole Worker, so the browser will spin until you resume. And wrangler reloads the Worker when you save a file, which drops the debugger session; reattach (the `restart: true` above does this in VS Code).

## 4. Four things to step through

Set the breakpoint, do the action in the browser, then step with F10 (over) and F11 (into).

| Goal | Breakpoint | Do this |
| --- | --- | --- |
| How a request is routed | `src/index.js`, `async fetch(request, env, exec)` and the line `return await route.handler(ctx)` | Load any page. Look at `ctx` in the variables pane: `ctx.user`, `ctx.game`, `ctx.settings`, `ctx.db`. Every handler gets this one object. |
| How a game is saved | `src/pages/log.js`, `export async function save(ctx)` | Submit the Log form. Watch `readForm` -> `readValues` -> `resolveAll` (turns "kr" into the King's Row id) -> `saveMatch`. |
| The actual SQL | `src/data/matches.js`, `saveMatch`, on the line `return` / `db.batch(stmts)` near its end | Inspect `stmts`: one entry per row it will write (`matches`, `ow_matches`, `match_picks`, `goal_counts`, check-ins). They all run as one D1 batch, which is one transaction. |
| How a review is graded | `src/pages/review.js`, `save`, then `src/data/matches.js` `saveReview` | Open a game, `/games/<id>/review`, grade a cue. Then see `replaySchedule` in `src/data/schedule.js` recompute when the cue is due. |

## 5. Looking at the database

```bash
npx wrangler d1 execute overlearn-db --local --command "SELECT id, played_at FROM matches ORDER BY played_at DESC LIMIT 5"
npx wrangler d1 execute overlearn-db --local --command "SELECT slot, entity_id, goal_id FROM match_picks ORDER BY id DESC LIMIT 10"
npx wrangler d1 execute overlearn-db --local --command "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
```

Run the first two right after logging a game to see exactly what `saveMatch` wrote. `docs/data-model/overlearn.dbml` is the map of all tables; paste it into dbdiagram.io for a picture.

## 6. Logs

- `console.log` / `console.error` in the Worker print in the `wrangler dev` terminal. A 500 shows its stack there (the page itself only says "Something broke").
- In prod and staging the same output is in the Cloudflare dashboard under Workers -> overlearn-prod -> Logs (`[observability]` in `wrangler.toml` turns it on).

## 7. The tests are another way to read the code

```bash
npm test                    # node --test test/*.test.js, no Cloudflare needed
node --test test/ownership.test.js        # one file
npm run e2e                 # real Chromium driving the log + review forms
```

Tests do not use `wrangler dev`. `test/helpers/d1.js` is a ~100-line imitation of the D1 API on Node's built-in SQLite, and it applies every file in `migrations/`. So `test/app.test.js` calls `worker.fetch(...)` directly with a fake `env`; reading one such test is the shortest path to seeing what a handler needs. You can also put a breakpoint in a handler and run `node --inspect-brk --test test/app.test.js`.

One caveat from project memory: D1 has limits Node's SQLite does not (for example 100 bound parameters per statement, and the shim checks for it). Before merging a migration, apply it on local workerd with step 1, not only in tests.

## 8. Small things to try by hand

Good first edits, each one file, each shows the full loop (edit, save, wrangler reloads, refresh):

1. Change the "Not found" message in `notFound()` in `src/index.js`, then visit `/nope`.
2. Add `console.log(JSON.stringify(rows))` in `log.js` `save` right before `saveMatch`, log a game, read it in the terminal.
3. Add a new route: one line in the `ROUTES` array in `src/index.js` plus a 5-line handler that returns `page(ctx, { title: "Hi", body: html\`<p>${ctx.user.display_name}</p>\` })`. This is how every page in the app is built.
