# CI and deploys

| When | Workflow | What runs |
| --- | --- | --- |
| Any pull request | `ci.yml` | `npm test`, Worker build (`wrangler deploy --dry-run`) for both envs, `terraform fmt`/`validate`, `terraform plan` for staging and prod (read-only token, shown in the run summary) |
| Push to `main` (merge) | `deploy.yml` | tests, then staging: `terraform apply`, D1 migrations, `wrangler deploy`, `/healthz` check |
| Push a `v*` tag | `deploy.yml` | tests, then the same for prod. The tag must point at a commit on `main` |
| Actions > Deploy > Run workflow | `deploy.yml` | redeploy staging or prod by hand (prod only from `main`) |

Ship to prod:

```bash
git checkout main && git pull
git tag v0.1.0 && git push origin v0.1.0
```

Safety rails in the deploy job: one deploy per environment at a time (never
cancelled mid-migration), it refuses any Terraform plan that deletes or
replaces a resource (a replaced D1 is an empty D1), and it fails if
`wrangler.toml`'s `database_id` differs from Terraform's output.

## One-time setup (by hand)

GitHub: repo **Settings > Secrets and variables > Actions**.

| Name | Kind | Value / how to make it |
| --- | --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Variable | Cloudflare dashboard, account home, "Account ID" |
| `TF_API_TOKEN` | Secret | HCP Terraform: Organization settings > Teams > owners > Create a team token (or User settings > Tokens) |
| `CF_TERRAFORM_TOKEN` | Secret | Cloudflare custom token: Account > D1 > Edit, Account > Workers R2 Storage > Edit, your account only. The token you used locally works |
| `CF_TERRAFORM_READ_TOKEN` | Secret | Same, but D1 > Read and Workers R2 Storage > Read. Used by PR plans |
| `CF_DEPLOY_TOKEN` | Secret | Account > Workers Scripts > Edit, Account > D1 > Edit, Account > Account Settings > Read; Zone > Workers Routes > Edit and Zone > Zone > Read, zone `hayden.cool` only |

If the first deploy fails on the custom domain with an auth error, add
Zone > DNS > Edit (hayden.cool) to `CF_DEPLOY_TOKEN`.

Runtime secrets the Worker reads (session secret, login password) are not CI
secrets: set them once per env with `npx wrangler secret put NAME --env staging`.

On a free private repo, GitHub doesn't offer environment secrets, required
reviewers or branch protection, so secrets live at repo level and the
"approval" for prod is that only you push tags. With GitHub Pro you can move
the Cloudflare secrets into the `staging`/`production` environments and limit
`production` to `v*` tags.
