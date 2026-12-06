# Bootstrapping Overlearn on overlearn.hayden.cool

> Snapshot of the living doc at https://claude.ai/artifact/Gj4EPs1ZU49ma89ng3xDTP (copied 2026-12-05). Done on 4 Dec 2026; deploys now run from GitHub Actions (`docs/ci.md`). Keep it for rebuilding an environment from scratch.

Dec 4, 2026 · Hayden

Five steps get the Worker serving at staging.overlearn.hayden.cool and then overlearn.hayden.cool: local setup, Cloudflare prep, HCP Terraform, staging, prod. Terraform creates each environment's D1 and R2; Wrangler applies migrations, deploys, and creates the custom domain (DNS record and certificate) for you.

**Status: done, 4 Dec 2026.** You bootstrapped staging and prod by hand with these steps (HCP org hb-robo, real D1 ids committed). The fix branch merged with [PR 6](https://github.com/hb-robo/overlearn/pull/6), and every deploy since runs from GitHub Actions (`docs/ci.md`): a merge to main deploys staging, a `v*` tag deploys prod. Keep this page for rebuilding an environment from scratch.

## Before you start

Work from `main`. The fix for the one real blocker came in through branch `claude/project-thread-hoxan1`, merged with PR 6: the Terraform env roots in `infra/envs/*` declared `provider "cloudflare" {}` without a `required_providers` block, so `terraform init` also looked for `hashicorp/cloudflare`, which doesn't exist, and failed. The same branch added `.gitattributes` (LF line endings), `npm run db:migrate:staging|prod`, a lockfile, and token scopes in `infra/README.md`.

Assumptions to confirm: hayden.cool's DNS zone is on the same Cloudflare account that runs the hayden.cool Worker, and no DNS record named `overlearn` or `staging.overlearn` exists yet.

What "up" means today: the owner app (log, review, goals, cues, check-ins) plus `/healthz`, which queries D1. Signing in needs the `OWNER_PASSWORD_HASH` secret in each environment (step 4).

| Item | Cost | Needed now? |
| --- | --- | --- |
| Workers Free (100k requests/day; D1 and R2 free allowances) | $0 | Enough for staging and a small pilot |
| Workers Paid (the plan's choice) | $5/month | Before real pilot traffic, or when you hit a free limit |
| R2 | $0 within 10 GB, but needs a card on file to enable | Yes, Terraform creates a bucket |
| HCP Terraform free tier | $0 | Yes, holds state |
| Workers custom domain + certificate | $0 | Yes |
| Cloudflare Access for staging (optional) | $0 up to 50 users | Optional |

Prices are from memory of Cloudflare's plan pages; check the dashboard before upgrading.

## Step 1: Local setup in WSL

Clone into your Linux home, not `/mnt/c`. Files under `/mnt/c` go through a slow Windows bridge, and a Windows git with `core.autocrlf=true` writes CRLF line endings that break shell scripts and SQL diffs. The new `.gitattributes` forces LF either way.

```bash
cd ~
git clone https://github.com/hb-robo/overlearn.git
cd overlearn
git config core.autocrlf input
node -v                                     # need 22.5+ for the import scripts; if not: nvm install --lts
npm ci                                      # installs wrangler from the lockfile
```

Install Terraform from HashiCorp's apt repo (Ubuntu's own package is old):

```bash
wget -O- https://apt.releases.hashicorp.com/gpg | sudo gpg --dearmor -o /usr/share/keyrings/hashicorp-archive-keyring.gpg
echo "deb [signed-by=/usr/share/keyrings/hashicorp-archive-keyring.gpg] https://apt.releases.hashicorp.com $(lsb_release -cs) main" | sudo tee /etc/apt/sources.list.d/hashicorp.list
sudo apt update && sudo apt install terraform
terraform version
```

Smoke test locally. This uses Miniflare's local D1 in `.wrangler/`, nothing in the cloud:

```bash
npm test
npm run db:migrate:local
npm run dev          # open http://localhost:8787/healthz -> {"ok":true}
```

I ran these three in a cloud checkout: tests pass and migrations 0001 to 0008 apply.

## Step 2: Cloudflare account prep

1. Log Wrangler in. In WSL it prints a URL; open it in your Windows browser and approve. This OAuth login is what you deploy and migrate with locally, so you don't need a deploy token yet.

   ```bash
   npx wrangler login
   npx wrangler whoami      # note the Account ID
   ```
2. Enable R2 once: dashboard > R2 Object Storage > purchase the plan. It's free within the allowance but asks for a card, and Terraform's bucket create fails until it's enabled.
3. Create a Terraform token: My Profile > API Tokens > Create Token > Custom token.
   - Account > D1 > Edit
   - Account > Workers R2 Storage > Edit
   - Account resources: include only your account
   - Leave out zone permissions for now. Add Zone > DNS > Edit for the final domain when Terraform starts owning DNS.
4. Copy the token into your password manager. You'll paste it into the shell per session rather than saving it in a file.

Why two credentials: Terraform's token can only touch D1 and R2, so a mistake in Terraform can't delete your Worker or DNS. Wrangler's login is broader, but it only lives on your machine.

## Step 3: HCP Terraform

1. Sign up at app.terraform.io and create an organization (any name, for example `hb-robo`).
2. Before any `terraform init`: Organization > Settings > General > **Default execution mode = Local**. `init` auto-creates the workspaces `overlearn-staging` and `overlearn-prod` from the `cloud` block, and they inherit this default. If one ends up as Remote, change it under that workspace's Settings > General.
3. Put the org name in both env roots and commit it (done: hb-robo is committed):

   ```bash
   sed -i 's/TODO-hcp-org/<your-org>/' infra/envs/staging/main.tf infra/envs/prod/main.tf
   git commit -am "Set HCP Terraform org"
   ```
4. Log in. It opens a browser for an HCP user token and saves it to `~/.terraform.d/credentials.tfrc.json`:

   ```bash
   terraform login
   ```

Why Local mode: HCP only stores, versions and locks the state file. Plan and apply run on your machine with your shell's Cloudflare token. In Remote mode the run happens on HashiCorp's workers, which don't have your token, so apply would fail (and you'd have to upload the token to them). Note the workspace names in the repo are `overlearn-*`, not `coach-*` (the infra plan now uses these names too).

## Step 4: Staging end to end

1. Create D1 `overlearn-staging` and R2 bucket `overlearn-staging-files`. `read -s` keeps the token out of your shell history; `TF_VAR_*` saves retyping the account id.

   ```bash
   read -rs CLOUDFLARE_API_TOKEN && export CLOUDFLARE_API_TOKEN
   export TF_VAR_cloudflare_account_id=<account id from wrangler whoami>
   cd infra/envs/staging
   terraform init        # downloads the provider, links the HCP workspace
   terraform plan        # expect: 2 to add
   terraform apply
   terraform output -raw d1_database_id
   ```
2. Paste that id into `wrangler.toml` under `[env.staging]`, replacing `TODO-from-terraform-output`. D1 ids aren't secrets, so commit it.
3. Apply migrations to the remote D1, then deploy:

   ```bash
   cd ~/overlearn
   npm run db:migrate:staging   # wrangler d1 migrations apply overlearn-staging --env staging --remote
   npm run deploy:staging       # wrangler deploy --env staging
   ```
4. Check it: `curl https://staging.overlearn.hayden.cool/healthz` should return `{"ok":true}`. The certificate can take a few minutes on the first deploy.

Set the owner password for the environment. It asks twice with hidden typing (12 characters minimum), hashes it, and uploads `OWNER_PASSWORD_HASH` itself:

```bash
npm run set-password -- staging
echo "<your email>" | npx wrangler secret put OWNER_EMAIL --env staging   # optional
```

What the deploy does: it uploads a Worker named `overlearn-staging`. Because the route has `custom_domain = true`, Cloudflare also creates the DNS record and certificate for `staging.overlearn.hayden.cool` in the hayden.cool zone. It errors if a DNS record with that name already exists; delete the old record and redeploy.

If `terraform plan` keeps showing a change to `read_replication` on the D1 database after the first apply, tell me. Newer 5.x provider versions sometimes need that attribute set explicitly; I couldn't run `init` from my sandbox to check.

## Step 5: Prod, and where the import fits

Prod is the same sequence with `prod` swapped in:

```bash
cd ~/overlearn/infra/envs/prod
terraform init && terraform apply
terraform output -raw d1_database_id      # paste under [env.prod] in wrangler.toml, commit
cd ~/overlearn
npm run db:migrate:prod
npm run deploy:prod
npm run set-password -- prod
curl https://overlearn.hayden.cool/healthz
```

The player-zero import isn't needed to get the site up. It goes after prod's migrations, in this order from `docs/plans/05-player-zero-import.md`:

Done 4 Dec 2026: local dry run and verify, then staging, then prod, with the runbook in the [player zero import plan](https://claude.ai/artifact/G9RwEGisD2LGUdgQFRwgFs).

Run the prod import once, against a freshly migrated prod. Before running it, take a restore point with `npx wrangler d1 time-travel info overlearn-prod --env prod` so you can roll back if the verify fails.

## Concepts and later steps

- **Custom domain vs route.** A custom domain makes the Worker the origin for a hostname, and Cloudflare manages the DNS record and certificate. A route attaches a Worker to a hostname that already has its own proxied DNS record. The repo uses custom domains, which is why Terraform doesn't touch DNS yet.
- **Migrations are tracked.** Wrangler records applied files in a `d1_migrations` table inside each database. Re-running `db:migrate:*` only applies new files. Never edit a migration that has already run remotely; add a new one.
- **`--env` matters.** Without `--env staging|prod`, Wrangler uses the top-level config: the local-only `overlearn-db` with the placeholder id. Use the npm scripts so you don't forget it.
- **Staging is public.** Anyone who guesses the URL can see it. Optionally put it behind Cloudflare Access (Zero Trust > Access > Applications, free up to 50 users) with an email-PIN rule for yourself.
- **Later, not now:** R2 and Email bindings in `wrangler.toml` when uploads and email ship, and the overlearn.gg move (Terraform takes over that zone's DNS; change `APP_ORIGIN` and `routes`, and set `PILOT_SIGNUPS = "0"` so new accounts stop getting the Pilot badge). The deploy token and GitHub Actions are done (`docs/ci.md`).
