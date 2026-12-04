# legacy

Read-only copies of earlier code, kept for reference and for the player-zero import.

## ow-tracker

The Overwatch tracker section of the hayden.cool Worker (`hayden.cool/ow`),
copied from [hb-robo/hayden.cool](https://github.com/hb-robo/hayden.cool) at
commit `4301552` (2026-12-01, "Merge pull request #25 from hb-robo/ow-learn-span").

Copied: `src/ow/`, `src/shared/`, `test/ow/`, `migrations/ow/` (the real ow-db
schema, 0001 to 0011), `public/style.css`, `worker.js`, `wrangler.toml`,
`package.json`. Left out: the blog (`src/blog/`, `src/home/`, `schema.sql`,
`data/notes.sql`).

This copy is not built or deployed from here. `worker.js` still imports the
blog and home sections, and the tests need `iron-webcrypto` installed, so run
them in the hayden.cool repo. The live tracker keeps running from that repo
until the player-zero import passes its checks
(`docs/plans/05-player-zero-import.md`).
