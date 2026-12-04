# infra

Terraform for long-lived Cloudflare resources (D1, R2; later DNS for the final
domain, email domain, queues). Wrangler owns code deploys, migrations, secrets
and the Workers custom domains (`routes` in `wrangler.toml`, which create their
own DNS record and certificate).

## One-time setup

1. Cloudflare dashboard: enable R2 once (R2 > Purchase plan; free tier, but it
   needs a payment method on file).
2. HCP Terraform (free): create an org, put its name in `organization` in
   `envs/*/main.tf`, and set **Settings > General > Default execution mode =
   Local** before the first `terraform init` (init creates the workspaces
   `overlearn-staging` / `overlearn-prod` and they inherit that default).
3. `terraform login` (stores an HCP token in `~/.terraform.d/credentials.tfrc.json`).
4. Cloudflare API token for Terraform (My Profile > API Tokens > Custom token):
   - Account > D1 > Edit
   - Account > Workers R2 Storage > Edit
   - Account resources: only your account. Add Zone > DNS > Edit later, when
     Terraform starts managing DNS for the final domain.

## Per environment

```bash
read -rs CLOUDFLARE_API_TOKEN && export CLOUDFLARE_API_TOKEN   # keeps it out of shell history
cd envs/staging
terraform init
terraform apply -var cloudflare_account_id=<account id>
```

Paste the `d1_database_id` output into `wrangler.toml` under `[env.staging]`,
then from the repo root: `npm run db:migrate:staging && npm run deploy:staging`.

Fallback if HCP's free tier changes: an R2 bucket via the `s3` backend and
`terraform init -migrate-state` (no locking, so use a CI concurrency group).

## CI

After the first manual apply, GitHub Actions runs plan on PRs and apply on
deploy (`.github/workflows/`, setup in `docs/ci.md`). Commit each env's
`.terraform.lock.hcl` so CI uses the same provider build.
