# Overlearn

*Practice past correct.*

An opt-in coach/student practice tool, growing out of the Overwatch tracker at
`hayden.cool/ow`. Players log matches and review them against **goals**
(process goals counted correct/total) and **cues** (if-then checks that surface
by context and are scheduled Anki-style). Coaches build curriculums, assign
goals and run VOD reviews.

## Layout

```
docs/plans/     planning docs, snapshots of the live Claude docs (links inside)
docs/design/    game log + review sketch (Design canvas source)
src/            Cloudflare Worker (server-rendered)
migrations/     D1 migrations, from docs/plans/04-data-plan.md
infra/          Terraform: D1, R2 (state in HCP Terraform, local execution)
scripts/        player-zero import from the old ow-db
legacy/         the old hayden.cool/ow tracker, read-only reference
test/           node --test
```

## Plans

| Doc | Live version |
| --- | --- |
| [OW tracker dev plan](docs/plans/01-ow-tracker-dev-plan.md) | [link](https://claude.ai/artifact/FB8WPC8tfYebhiEMGtPQkD) |
| [Feasibility](docs/plans/02-feasibility.md) | [link](https://claude.ai/artifact/9FiNAQSc1wXzD3Gc7H8aEn) |
| [Infrastructure](docs/plans/03-infrastructure.md) | [link](https://claude.ai/artifact/YVx1uNU9xmxQNGCkDL9SsV) |
| [Data plan](docs/plans/04-data-plan.md) | [link](https://claude.ai/artifact/3gn7TLGHrHKsNqXh7K8Se3) |
| [Player zero import](docs/plans/05-player-zero-import.md) | [link](https://claude.ai/artifact/G9RwEGisD2LGUdgQFRwgFs) |
| [Business model](docs/plans/06-business-model.md) | [link](https://claude.ai/artifact/K1CFVVkq4RXimeehLTUd81) |
| [Launch walkthrough](docs/plans/07-launch-walkthrough.md) | [link](https://claude.ai/artifact/Gj4EPs1ZU49ma89ng3xDTP) |
| Game log + review sketch ([source](docs/design/game-log-sketch/)) | [link](https://claude.ai/artifact/BkNz9gFWkKkKm14pnPejgr) |

## Develop

```bash
npm install
npm run db:migrate:local   # apply migrations to local D1
npm run dev                # http://localhost:8787, /healthz checks D1
npm test
```

## The app (first slice)

Server-rendered pages for one owner: browse and edit games, goals, cues and
check-ins, and review a game (grade the cues that came up, pick its lesson,
mark it reviewed). No registration yet; one password signs in as the owner.

| Setting | Kind | What it does |
| --- | --- | --- |
| `OWNER_PASSWORD_HASH` | secret | PBKDF2 hash of the login password, set with `npm run set-password` |
| `OWNER_EMAIL` | secret, optional | which `users` row is the owner; unset = the only user |
| `PUBLIC_BROWSE` | var, optional | `"1"` lets signed-out visitors read games, goals and cues (never check-ins or edits) |

```bash
# asks for the password twice (typing hidden) and stores only its hash
npm run set-password -- local     # writes .dev.vars (gitignored) for wrangler dev
npm run set-password -- staging   # wrangler secret put OWNER_PASSWORD_HASH --env staging
npm run set-password -- prod
printf '%s' "you@example.com" | npx wrangler secret put OWNER_EMAIL --env staging
```

Sessions are rows in `sessions` (the cookie holds a random token, the table
its SHA-256). Logging out deletes the row; `DELETE FROM sessions` signs every
browser out.

Deploys run in GitHub Actions: merge to `main` deploys staging, then prod if
staging succeeded. See [docs/ci.md](docs/ci.md) for the flow and the secrets to set.
Pilot domain is `overlearn.hayden.cool`, kept in `APP_ORIGIN` so a later move
to `overlearn.gg` is one config change.
