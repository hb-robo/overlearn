# infra

Terraform for long-lived Cloudflare resources (D1, R2; later DNS, email domain,
queues). Wrangler owns code deploys, migrations and secrets.

First run per environment:

1. Create a free HCP Terraform org, set `organization` in `envs/*/main.tf`, and
   create workspaces `overlearn-staging` and `overlearn-prod` with **Local** execution mode.
2. `terraform login`
3. `export CLOUDFLARE_API_TOKEN=...` (scoped: D1, R2, DNS for the zone)
4. `cd envs/staging && terraform init && terraform apply -var cloudflare_account_id=...`
5. Paste the `d1_database_id` output into `wrangler.toml` under `[env.staging]`.

Fallback if HCP's free tier changes: an R2 bucket via the `s3` backend and
`terraform init -migrate-state` (no locking, so use a CI concurrency group).
