/**
 * What the Worker is handed as `env`: the bindings and vars in wrangler.toml,
 * plus secrets. Optional means the code copes without it. Functions that need
 * only part of it can take a Pick, e.g. `Pick<Env, "DB" | "FETCH">`.
 */
export interface Env {
  DB: D1Database;

  APP_ORIGIN?: string;
  GAME_SLUG?: string;
  OVERFAST_URL?: string;
  /** "1" turns it on. */
  PILOT_SIGNUPS?: string;

  /** Bound in staging and prod only. */
  EMAIL?: SendEmail;
  EMAIL_FROM?: string;
  /** "1" logs emails instead of sending them, for local dev. */
  DEV_EMAIL_LOG?: string;

  TURNSTILE_SITE_KEY?: string;
  /** Secret, so not in wrangler.toml. */
  TURNSTILE_SECRET?: string;

  /** Not a real binding: tests set it to stub the network. */
  FETCH?: typeof fetch;
}
