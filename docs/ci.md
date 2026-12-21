# CI and deploys

| When | Workflow | What runs |
| --- | --- | --- |
| Any pull request | `ci.yml` | Each job runs only if its files changed (see below): ESLint (`npm run lint`), `npm test`, sqlfluff on `migrations/` (SQLite dialect, `.sqlfluff`), `npm audit` (high+), gitleaks over full history, Worker build (`wrangler deploy --dry-run`) for both envs |
| Push to `main` (merge) | `deploy.yml` | no repeat of tests (the PR passed CI); skipped when only `docs/`, `legacy/` or `*.md` changed. Staging: D1 id check, D1 migrations, `wrangler deploy`, `/healthz` check. If staging succeeds, the same for prod |
| Push a `v*` tag | `deploy.yml` | prod alone (no staging). The tag must point at a commit on `main`. Useful to redeploy or mark a release |
| Actions > Deploy > Run workflow | `deploy.yml` | redeploy staging or prod by hand (prod only from `main`) |

PR path filters (`changes` job in `ci.yml`): `test` (lint, tests, Worker build) runs for changes under `src/`, `test/`, `public/`, `scripts/`, `migrations/` or to `package*.json`, `wrangler.toml`, `eslint.config.js`; `sql` for `migrations/` or `.sqlfluff`; `audit` for `package*.json`; `secrets` always. Docs-only PRs run just the secret scan. A manual run executes everything. `brand.yml` is already limited to `src/brand.js` and `scripts/build-brand.mjs`.

Ship to prod: merge the PR. Prod follows staging in the same run, and is
skipped if any staging step fails (D1 check, migrations, deploy or
`/healthz`). The one soft spot: if Cloudflare bot protection challenges the
`/healthz` curl, staging passes with a warning, so prod still deploys.

Because merging now ships to prod, a migration reaches prod data minutes after
merge. Staging runs it first on its own data; a migration that fails there
stops prod.

Safety rails in the deploy job: one deploy per environment at a time (never
cancelled mid-migration), and it fails if `wrangler.toml`'s `database_id`
differs from the D1 database Cloudflare has under that name. CI never creates
or deletes Cloudflare resources; do that by hand with wrangler.

## One-time setup (by hand)

GitHub: repo **Settings > Secrets and variables > Actions**.

| Name | Kind | Value / how to make it |
| --- | --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Variable | Cloudflare dashboard, account home, "Account ID" |
| `CF_DEPLOY_TOKEN` | Secret | Account > Workers Scripts > Edit, Account > D1 > Edit, Account > Account Settings > Read; Zone > Workers Routes > Edit and Zone > Zone > Read, zone `hayden.cool` only |

If the first deploy fails on the custom domain with an auth error, add
Zone > DNS > Edit (hayden.cool) to `CF_DEPLOY_TOKEN`.

Runtime secrets the Worker reads (such as `TURNSTILE_SECRET`) are not CI
secrets: set them once per env with `npx wrangler secret put NAME --env staging`.

On a free private repo, GitHub doesn't offer environment secrets, required
reviewers or branch protection, so secrets live at repo level and the
approval for prod is the merge itself. With GitHub Pro you can move the
Cloudflare secrets into the `staging`/`production` environments and add a
required reviewer to `production` to get a pause between staging and prod.
