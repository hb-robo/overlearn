# Coaching Platform — Infrastructure Plan

> Snapshot of the living doc at https://claude.ai/artifact/YVx1uNU9xmxQNGCkDL9SsV (updated 2026-12-05). Diagrams, charts and screenshots stay in the live doc.

Dec 3, 2026 · Hayden

## Recommendation

Stay on Cloudflare (Workers, D1, R2, Queues, Cron Triggers) for the pilot and the first paid tier, and manage it with Terraform from day one. The app is small, relational and read-heavy, and every piece it needs exists on the platform it already runs on, on the $5/month Workers Paid plan.

AWS is not needed. Terraform state lives in HCP Terraform's free tier (local execution mode) and transactional email goes through Cloudflare Email Service, so the whole platform sits in one Cloudflare account and one bill. Move the database to Postgres only if one of the exit triggers in the comparison below fires. The plan keeps that move cheap by putting all SQL behind one data layer.

The real work for the platform is not infrastructure. It is multi-user auth, row-level authorization on every query, billing entitlements, and the uploader. Those cost the same effort on either cloud.

**Status, 5 Dec 2026.** The foundation is built and running: repo [hb-robo/overlearn](https://github.com/hb-robo/overlearn), HCP Terraform (org hb-robo, workspaces overlearn-staging and overlearn-prod, local execution), one D1 database and R2 bucket per environment, and GitHub Actions deploys. Staging serves staging.overlearn.hayden.cool and prod serves overlearn.hayden.cool. The app has a single owner login by password; multi-user auth, Queues, the jobs Worker, Email Service, billing and the uploader are not built yet.

## Cloudflare vs AWS for this workload

Cloudflare wins on cost floor, ops load and the fact that the app already runs there. AWS wins on Postgres, mature IAM and breadth, none of which a 20-student pilot needs.

| Need | Cloudflare | AWS equivalent | Edge |
| --- | --- | --- | --- |
| Compute | Workers (already used) | Lambda + API Gateway or a Function URL | Cloudflare: no cold starts, no VPC |
| Relational DB | D1 (SQLite), 10 GB per database, 30-day point-in-time restore | Aurora Serverless v2 Postgres or RDS | Cloudflare at pilot scale; AWS past the exit triggers |
| Files and VODs | R2, free egress | S3, egress billed per GB | Cloudflare |
| Video playback | Stream (encode + player) | MediaConvert + CloudFront, assembled by you | Cloudflare |
| Queues and cron | Queues, Cron Triggers, Workflows | SQS, EventBridge Scheduler, Step Functions | Even |
| Auth | A library in the Worker (no managed user pool) | Cognito | AWS slightly, but Cognito is awkward to customize |
| Email | Email Service (public beta), 3,000/month included | SES | AWS on maturity; Cloudflare is enough for magic links and digests |
| Isolation and permissions | Account API tokens, coarse | Organizations, IAM, SCPs | AWS |
| Fixed monthly floor | $5 | about $32 (lean) to $69 (private network), with staging | Cloudflare |

**Concept: the VPC trap.** On AWS, Lambda that talks to RDS usually sits inside a VPC. Reaching the internet from there (OverFast, Stripe) then needs a NAT gateway, about $32/month per AZ before traffic. Aurora's Data API or a public RDS endpoint avoids it but adds its own trade-offs. Cloudflare has no equivalent cost.

**Exit triggers** (move the database to Postgres when one fires):

- A single database approaches 10 GB. At pilot scale the data is a few MB; mention rows and game logs grow slowly.
- You need cross-coach analytics or full-text search that SQLite handles poorly.
- Write contention shows up. D1 runs one writer per database, which is fine for hundreds of users logging a game every 20 minutes.

If one fires, the cheapest path is Postgres (Neon, or RDS on AWS) reached from the same Workers through Hyperdrive, Cloudflare's connection pooler. That swaps the database without moving the app.

## Components

One Worker serves pages and the API; a second consumer Worker runs queued and scheduled jobs. Everything else is a binding (D1, R2, Queues) or an outside API (Stripe, OverFast, email).

*[Image: platform architecture · Cloudflare plus four outside services (see the live doc)]*

Requests flow down from the three clients into the app Worker; only the jobs Worker talks to OverFast and email, so slow outside calls never block a page.

### Auth and coach/player roles

- **Sign-in:** email magic link plus Discord OAuth (where this audience already has accounts). Battle.net OAuth (openid scope) is a separate "link account" step that proves BattleTag ownership; it gives no rank.
- **Library:** a Workers-compatible auth library (Better Auth is the common choice) storing users and sessions in D1. Sessions are opaque ids in an HttpOnly cookie, not JWTs, so revoking a coach's access is one row delete.
- **Roles:** a `role` on users is not enough, because a coach is also a player. Use `coach_profiles` (exists = can coach) and `coach_students(coach_id, student_id, status, invited_at)`, created through an invite code the coach shares.
- **Concept: authorization lives in queries.** D1 has no row-level security. Every read goes through a helper that takes the session user and adds `WHERE user_id = ?` or a join through `coach_students`. Write one test per table that a stranger gets zero rows.

### Database

- D1, one database per environment, with `user_id` on every owned table (the migration the feasibility doc already describes).
- Migrations as numbered SQL files applied with `wrangler d1 migrations apply`, run in CI before deploy.
- Keep SQL in one data module (or a query builder such as Drizzle or Kysely) so a later Postgres move is a dialect change, not a rewrite.
- Backups: Time Travel gives 30-day point-in-time restore on the paid plan. Add a nightly `d1 export` to R2 for anything older.

### Replays and VODs

Replay codes are the default review format; video is only for coordinated team play, where comms matter.

- **Replay codes (default).** Store the code with map, date and timestamped notes. In-game replays give the coach a free camera, which is more instructive than a fixed POV recording, and they cost nothing to store.
- **Concept: replay codes expire.** A code lives until the next update that wipes replays. Not every update does: patch notes say either "Replay codes have been wiped" or that the previous patch's codes are still available, and both bug-fix patches and hotfixes have gone each way. So a code is a short-lived pointer, and the review notes and cues are the durable record. The app keeps a small \`game_patches\` table (date, wipes_replays, source link), entered by an admin when Blizzard announces a patch. A daily cron can watch the patch notes page for those phrases and flag a new entry for review. Each shared code shows "review by \<next wiping patch\>" when one is announced, otherwise "valid until the next wiping patch". The in-game replay list is long (about 50 recent matches as of Dec 2026), so the wiping patch is the deadline that matters; the quick log can still offer a code field so it is captured while the game is fresh.
- **Team comms video (later, team phase).** Only coordinated play needs video, to capture voice comms. Accept a link first (YouTube unlisted, Twitch, Medal). If uploads are needed, the browser uploads straight to R2 through a presigned multipart URL, and an R2 lifecycle rule deletes them after N days.
- **Other games** fit the same model with a per-game replay type: CS2 and Dota 2 produce demo files (small uploads to R2), and League of Legends and Valorant have in-client replays. Check each game's expiry rules before relying on them.

### KovaaK's uploader

- A small desktop agent (Go or Rust compiles to one Windows .exe) watches the KovaaK's stats folder and POSTs each new run's CSV fields to `/api/aim-runs`.
- Auth with a per-user upload token generated in the web app; store only its hash in D1. Use the stats filename as an idempotency key so re-sends are no-ops.
- Hidden cost: an unsigned .exe triggers Windows SmartScreen warnings. A code-signing certificate is a yearly fee; budget for it before a public release, not for the pilot.

### Rank data

- Rank is optional and self-reported by default. For players who link a public BattleTag, a daily Cron Trigger enqueues one job per player; the consumer calls OverFast and stores a `rank_snapshots` row. Peak rank is the max of snapshots.
- Run your own OverFast container or use the public instance politely (one call per player per day, back off on errors). Private profiles fail; fall back to self-report.

### Background jobs

- **Cue scheduling needs no job.** Compute the next `due_at` when a cue is graded, in the same request. "Due cues" is then an indexed query. This is the usual spaced-repetition pattern.
- **Note mention extraction** runs synchronously at save time, as already decided. The one-off backfill is a script run with `wrangler`.
- **Real jobs** (Cron Trigger into a Queue): daily rank snapshots, reminder or digest emails, nightly D1 export, retrying failed Stripe webhook work. Queues retry with backoff and park failures in a dead-letter queue.

### Billing

- Stripe Managed Payments (Stripe as merchant of record), using Stripe Checkout for sign-up, the Customer Portal for card changes and cancellation, and a webhook endpoint that writes an `entitlements` row. The app checks entitlements, never Stripe, at request time.
- Verify webhooks with the async signature check (Workers have Web Crypto, not Node crypto) and handle each event id once.
- **Concept: sales tax.** Selling subscriptions to players in many countries makes you liable for VAT and US sales tax. Stripe Tax calculates it but you still file. A merchant of record (Paddle, Lemon Squeezy) files for you at a higher fee. Decided (2026-12-04): Stripe Managed Payments, about 6.4% + 30¢ a charge, so Stripe files sales tax and VAT. Tips go through Ko-fi: a link on the site, with no integration, no webhook, and nothing unlocked. Connect Ko-fi to PayPal so tips stay out of the coach-billing Stripe account.
- Decided 4 Dec 2026: the coach pays, per coach, in tiers by student count. Players can buy only the yearly supporter plan.

## Environments and deploys

Three environments, each with its own Worker, D1 database, R2 bucket and queues, so a bad migration on staging never touches pilot data.

| Env | Where | Data | Deploys |
| --- | --- | --- | --- |
| local | wrangler dev with local D1 `overlearn-db` (Miniflare) | migrations, optional player-zero import | on save |
| staging | staging.overlearn.hayden.cool | player-zero import | every merge to main, by GitHub Actions |
| prod | overlearn.hayden.cool | your data now; pilot users later | push a `v*` tag on main, or run the Deploy workflow by hand |

- Put the platform in its own repository and on its own domain, separate from the hayden.cool Worker. Move existing /ow data once with a D1 export and import, assigning it to your new user id.
- GitHub Actions: lint and test, then `wrangler d1 migrations apply`, then `wrangler deploy --env <env>`. Stripe test mode keys on staging, live keys on prod, all as Worker secrets.
- **Concept: migrations go forward only.** D1 cannot run a migration inside a rollback-safe deploy. Write additive migrations (add column, backfill, switch reads, drop later) so the previous Worker version still works if you roll back code.

**As built** (`docs/ci.md`): pull requests run tests, a Worker dry-run build for both envs, `terraform validate` and a read-only plan. A deploy runs one at a time per environment, refuses any plan that deletes or replaces a resource, and fails if `wrangler.toml`'s D1 id differs from Terraform's output. GitHub Free has no required reviewers on a private repo, so the prod gate is that only you push tags. Runtime secrets (`OWNER_PASSWORD_HASH`, optional `OWNER_EMAIL`) are set per env with `npm run set-password -- staging|prod`, not in CI. Bot Fight Mode on hayden.cool challenged the `/healthz` check from GitHub's runners; the check now warns on a challenge, and with Bot Fight Mode off it is a real check again.

## Cost: Cloudflare vs AWS, end to end

Cloudflare costs $5/month through 500 users and about $43 at 5,000; the cheapest sensible AWS build costs $32, $34 and $83 for the same loads. The gap is AWS's fixed floor at small scale (an always-on database in each environment) and video egress at large scale.

| Monthly total, USD | Cloudflare | AWS lean | AWS private network |
| --- | --- | --- | --- |
| Pilot, 21 users, VOD links | $5 | $32 | $69 |
| 500 users, VOD links | $5 | $34 | $71 |
| 500 users, VOD uploads | $8 | $39 | $76 |
| 5,000 users, VOD links | $43 | $83 | $119 |
| 5,000 users, VOD uploads | $73 | $214 | $250 |

"AWS lean" runs Lambda outside a VPC against a publicly reachable RDS instance (TLS, strong credentials). "Private network" puts RDS in private subnets and adds a NAT gateway so Lambda can still reach Stripe and OverFast, which is the usual production setup.

### Line items

| Line item | CF pilot | CF 500 | CF 5,000 | AWS pilot | AWS 500 | AWS 5,000 |
| --- | --- | --- | --- | --- | --- | --- |
| Compute + API (Workers Paid; Lambda + HTTP API) | $5.00 | $5.00 | $10.77 | $0.08 | $2.06 | $31.26 |
| Database, prod (D1; RDS Postgres t4g.micro, t4g.small at 5,000) | $0 | $0 | $23.25 | $13.98 | $13.98 | $27.96 |
| Database, staging | $0 | $0 | $0 | $13.98 | $13.98 | $13.98 |
| Public IPv4 for RDS | n/a | n/a | n/a | $3.65 | $3.65 | $3.65 |
| NAT gateway + its IPv4 (private network only) | n/a | n/a | n/a | $36.50 | $36.50 | $36.50 |
| Email | $0 | $0 | $9.45 | $0.01 | $0.30 | $3.00 |
| DNS | $0 | $0 | $0 | $0.50 | $0.50 | $0.50 |
| Logs | $0 | $0 | $0 | $0 | $0 | $2.19 |
| Queues, cron, auth, Terraform state | $0 | $0 | $0 | $0 | $0 | $0 |
| VOD uploads, if offered (R2; S3 + CloudFront) | $0 | $2.85 | $29.85 | $0 | $4.60 | $131.00 |

Not included because they are the same on both: domain registration, Stripe Managed Payments fees (about 6.4% + $0.30 per charge), the uploader's code-signing certificate, and OverFast.

### What drives the difference

- **Fixed floor.** RDS bills every hour it runs, in prod and staging. D1, Workers and Queues bill only for use, and staging rides on the same $5 plan.
- **Concept: CPU time vs wall time.** Workers bill CPU milliseconds; time spent waiting on the database is free. Lambda bills wall-clock duration, so every query wait is paid for. That is why AWS compute is 3x Cloudflare's at 5,000 users.
- **Egress.** R2 never charges to download. On AWS, CloudFront's first 1 TB a month is free and then costs $0.085/GB, so 2 TB of coach VOD viewing is about $85 on top of S3 storage.
- **Where Cloudflare costs more: storage.** D1 storage is $0.75/GB-month past 5 GB, against $0.115 for RDS gp3. At 5,000 heavy users the database reaches about 36 GB in a year, which is Cloudflare's largest line ($23) and also exceeds D1's 10 GB per-database cap. The fix is one D1 database per coach (100,000 databases are included), or Postgres through Hyperdrive.
- **New-account credits.** A brand-new AWS account gets up to $200 in credits on the 6-month free plan, which would cover the pilot's AWS bill for that period. It does not change the steady-state comparison.

### Assumptions

- Heavy use: every user logs and reviews 5 games a day (150 a month). Each game is about 25 dynamic requests, 20 rows written and 4 KB of stored data. Real usage will likely be lower, which helps Cloudflare more than AWS because AWS's costs are mostly fixed.
- Workers average 10 ms CPU per request. Lambda averages 100 ms at 512 MB.
- 6 emails per user a month (magic links, weekly digest).
- VOD uploads: 10% of users upload four 1 GB files a month, kept 30 days and watched once by the coach.
- One staging environment on each platform. Terraform state is $0 on HCP Terraform's free tier, and would be $0 in R2 too (500 managed resources; this platform has roughly 20 to 40). Prices are us-east-1 list prices on 2026-12-03 from Cloudflare's docs and AWS's pricing pages and Price List API. The NAT gateway rate is taken from AWS's published example, and Workers Logs is assumed to stay inside the included allowance after Cloudflare's December 1 observability pricing change.

## Terraform on Cloudflare

Terraform creates the long-lived resources; Wrangler ships code and migrations. Splitting it that way keeps the two tools from fighting over the same Worker.

### What each tool owns

| Terraform (Cloudflare provider) | Wrangler (in CI) |
| --- | --- |
| D1 databases, R2 buckets and lifecycle rules, Queues, DNS records, custom domains, scoped API tokens | Worker code and bindings (`wrangler deploy`), D1 migrations, secrets |

Terraform outputs the D1 and queue ids; the Wrangler config for each environment references them.

### Layout

```text
infra/
  modules/platform/ # one environment: D1 and R2 today; queues, DNS, email domain later
  envs/staging/     # module call + cloud block (workspace overlearn-staging)
  envs/prod/        # module call + cloud block (workspace overlearn-prod)
```

- **State and locking: HCP Terraform, local execution mode.** Each environment has a `cloud { organization = "..."; workspaces { name = "overlearn-prod" } }` block in place of `backend`, and each workspace is set to Local execution. HCP stores state, versions it and locks it; `plan` and `apply` still run on your machine or in GitHub Actions, so the Cloudflare token never goes to HashiCorp.
- **Setup:** create a free HCP organization and the two workspaces, run `terraform login` locally, and give CI an HCP team token as `TF_TOKEN_app_terraform_io`. No bootstrap bucket is needed.
- **Free tier fit:** 500 managed resources and one concurrent run; this platform has roughly 20 to 40 resources, and one run at a time suits a solo workflow.
- **Fallback:** if HCP's free tier changes, move state to an R2 bucket through the `s3` backend (Cloudflare's [remote R2 backend](https://developers.cloudflare.com/terraform/advanced-topics/remote-backend/) guide) with `terraform init -migrate-state`. R2 has no documented locking, so that setup needs a GitHub Actions `concurrency` group instead.
- Run `terraform plan` on pull requests (read-only token, no lock), apply staging on merges to main, and apply prod on `v*` tags.

### Tokens and isolation

Cloudflare's isolation unit is the account, and its permissions are scoped API tokens. Make one token per job rather than one global key:

| Token (GitHub secret) | Scope | Used by |
| --- | --- | --- |
| `CF_TERRAFORM_TOKEN` | Account: D1 Edit, Workers R2 Storage Edit; this account only | `terraform apply` in deploys, and your shell |
| `CF_TERRAFORM_READ_TOKEN` | D1 Read, Workers R2 Storage Read | read-only plans on pull requests |
| `CF_DEPLOY_TOKEN` | Workers Scripts Edit, D1 Edit, Account Settings Read; Workers Routes Edit and Zone Read on hayden.cool | `wrangler deploy` and migrations. D1 Edit must be scoped to the account, or deploys fail with error 7403 |
| `TF_API_TOKEN` | HCP Terraform team token for overlearn-staging and overlearn-prod | GitHub Actions |

Queues, DNS and Email Service scopes get added to the Terraform token when those resources move into Terraform.

If the platform later takes outside money or a co-founder, move it into its own Cloudflare account so billing and access separate cleanly. For the pilot, a dedicated zone and scoped tokens in your existing account are enough.

### Email Service

- Bind it in Wrangler (`send_email` binding) and call `env.EMAIL.send({ to, from, subject, html, text })` from the jobs Worker. The sending domain must be onboarded, with SPF and DKIM.
- Sending to arbitrary recipients needs Workers Paid, which the plan already has. It is still a public beta, and new accounts start with a conservative daily quota that grows over time.
- Hedge: keep all sending behind one `sendEmail()` function, so switching to Resend or Postmark is a one-file change if the beta misbehaves.

## Rollout and open questions

Build in the order the pilot needs it; billing and the uploader wait until the pilot shows players keep logging.

1. **Foundation (done 4 Dec 2026):** repo, HCP Terraform workspaces, scoped API tokens, staging and prod D1 and R2, CI deploys. The Email Service sending domain waits for the final domain.
2. **Owner app (done):** password login for one owner, quick log, self VOD review, goals, cues and check-ins, and the player-zero import of the /ow data. [PR 11](https://github.com/hb-robo/overlearn/pull/11) rebuilt the log and review pages to match the game log sketch and added map parts, goal lessons and widened-cue gaps. [PR 12](https://github.com/hb-robo/overlearn/pull/12) added the public home and Methods pages. Both merged 5 Dec 2026 and deploy to staging from main; prod gets them with the next release tag.
3. **Multi-user:** auth (magic link + Discord), user_id scoping through the data module, stranger-gets-nothing tests.
4. **Coach loop:** invites, coach_students, coach views of assigned goals, cues and reviews; replay codes with timestamped notes.
5. **Pilot** (one coach, 3 to 20 students, about four weeks). Gate: logging retention good enough to justify the next steps.
6. **Paid tier:** Stripe Managed Payments, entitlements, email.
7. **Extras:** rank snapshots, KovaaK's uploader (signed), VOD uploads to R2.

**Open questions for you**

- Decided 2026-12-04: the coach pays, per coach, in tiers by student count (tier prices decided later). Students and solo players are free.
- Decided 2026-12-04: Stripe Managed Payments as merchant of record, and Ko-fi for tips. Details are in the business model doc: https://claude.ai/artifact/K1CFVVkq4RXimeehLTUd81
- Is self-reported rank enough for the pilot, so OverFast can wait?
- Do players need to upload VODs, or are YouTube/Twitch links plus replay codes enough?

## Sources

- [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) and [D1 limits](https://developers.cloudflare.com/d1/platform/limits)
- [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) (Queues, Workflows, cron)
- [R2 pricing](https://developers.cloudflare.com/r2/pricing) and [Stream pricing](https://developers.cloudflare.com/stream/pricing)
- [D1 free-tier limit enforcement, 2026-09-01](https://developers.cloudflare.com/changelog/post/2026-09-01-d1-free-tier-limit-enforcement/)
- [Aurora pricing](https://aws.amazon.com/rds/aurora/pricing/) and [Aurora Serverless v2 auto-pause](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/aurora-serverless-v2-auto-pause.html)
- [Feasibility doc](https://claude.ai/artifact/9FiNAQSc1wXzD3Gc7H8aEn) and [development plan](https://claude.ai/artifact/FB8WPC8tfYebhiEMGtPQkD)

- [Remote R2 backend for Terraform](https://developers.cloudflare.com/terraform/advanced-topics/remote-backend/)
- [Email Service](https://developers.cloudflare.com/email-service/), [its pricing](https://developers.cloudflare.com/email-service/platform/pricing/) and [changelog](https://developers.cloudflare.com/changelog/product/email-service/)

- [HCP Terraform plans](https://developer.hashicorp.com/terraform/cloud-docs/overview) and [free tier announcement](https://www.hashicorp.com/en/blog/continuing-hcp-terraform-s-enhanced-free-tier-experience)

- AWS: [Lambda](https://aws.amazon.com/lambda/pricing/), [API Gateway](https://aws.amazon.com/api-gateway/pricing/), [RDS for PostgreSQL](https://aws.amazon.com/rds/postgresql/pricing/) (instance and gp3 rates read from the [Price List API](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRDS/current/us-east-1/index.json)), [VPC (IPv4, NAT)](https://aws.amazon.com/vpc/pricing/), [S3](https://aws.amazon.com/s3/pricing/), [CloudFront](https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/), [SES](https://aws.amazon.com/ses/pricing/), [Route 53](https://aws.amazon.com/route53/pricing/), [CloudWatch](https://aws.amazon.com/cloudwatch/pricing/), [Cognito](https://aws.amazon.com/cognito/pricing/), [Free Tier](https://aws.amazon.com/free/)

Figures marked approximate are from memory, not a fetched page.
