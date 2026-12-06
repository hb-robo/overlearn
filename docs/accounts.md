# Accounts and sign-in

Players sign in with a 6-digit code sent by email (plan: the "Overlearn
accounts and first-run plan" Claude doc). One form for both: a new email gets
an account when its code is used, then picks a handle on `/welcome`.

## Moving parts

| Piece | Where |
| --- | --- |
| Codes and links (hashed, 15 min, 5 tries, single use) | `login_codes` (migration 0019), `src/data/login-codes.js` |
| Send limits: 1/min and 5/hour per email, 20/hour per IP | `LIMITS` in `src/data/login-codes.js` |
| Sending | `sendEmail()` in `src/lib/email.js`, binding `EMAIL` (Cloudflare Email Service) |
| Bot check | Cloudflare Turnstile, `TURNSTILE_SITE_KEY` var + `TURNSTILE_SECRET` secret; off when unset |
| Sessions | `sessions` table, 30 days, `src/lib/auth.js` |
| Handle step | `src/pages/welcome.js`; accounts without `users.setup_at` are sent there |
| Admin (patch list) | `users.is_admin` (migration 0018) |
| Old owner password | `/login/password`, only while `OWNER_PASSWORD_HASH` is set |

## Turning it on (once per Cloudflare account)

1. **Onboard the sending domain.** In the Cloudflare dashboard, open Email
   Service and onboard `overlearn.hayden.cool` for sending (it adds the
   SPF/DKIM records to the hayden.cool zone). Until it's active, sends fail
   with `E_SENDER_DOMAIN_NOT_AVAILABLE` and `/login` says email isn't set up.
   The sender is `EMAIL_FROM` in `wrangler.toml` (`login@overlearn.hayden.cool`).
2. **Deploy token.** `CF_DEPLOY_TOKEN` may need the Email Sending permission
   for the `send_email` binding; add it if a deploy fails on the binding.
3. **Turnstile (optional, recommended before sharing the site).** Dashboard →
   Turnstile → add a widget for `overlearn.hayden.cool` and
   `staging.overlearn.hayden.cool`. Put the site key in `TURNSTILE_SITE_KEY`
   (wrangler.toml, per env) and the secret with
   `npx wrangler secret put TURNSTILE_SECRET --env prod` (and `--env staging`).
4. **Retire the password.** Once an email code works on prod for your
   address, `npx wrangler secret delete OWNER_PASSWORD_HASH --env prod`.
   Your account is the `users` row with your email; signing in with a code
   reaches it.

## Local dev

`wrangler dev` has no email binding; `DEV_EMAIL_LOG = "1"` prints each code
and link to the terminal instead.

## Leaving

Settings → Account has **Download** (`/settings/export`: one JSON file of the
account's own rows; session, upload-token and sign-in-code hashes are left
out) and **Delete account** (type the handle or email to confirm). Delete is
immediate: every row hangs off `users` with `ON DELETE CASCADE`, and sign-in
codes for the email go too. The only admin can't delete their account.
