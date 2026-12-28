# Accounts and sign-in

Players sign in with a 6-digit code sent by email (plan: the "Overlearn
accounts and first-run plan" Claude doc). One form for both: a new email gets
an account when its code is used, then picks a handle on `/welcome`.

## Without an email

`/signup` makes an account from a handle and a password (min 10 chars),
`/login/handle` signs in. No mail is ever sent. These accounts have `users.email` NULL (UNIQUE, so many NULLs are fine;
`hasEmail()` in `src/lib/password.js` is a null check, and every email send checks it).
Passwords are PBKDF2-SHA256 at 100k iterations (the Workers cap) in
`users.password_hash`. Sign-ups (5/hour/IP) and wrong passwords (8/15 min
per handle, 30 per IP) are throttled via `auth_attempts` (migration 0040).
There is no reset: with no email nothing can prove who you are. Settings →
Account lets them change the password. Not built: adding an email later.

## Moving parts

| Piece | Where |
| --- | --- |
| Codes and links (hashed, 15 min, 5 tries, single use) | `login_codes` (migration 0019), `src/data/people/login-codes.js` |
| Send limits: 1/min and 5/hour per email, 20/hour per IP | `LIMITS` in `src/data/people/login-codes.js` |
| Sending | `sendEmail()` in `src/lib/email.js`, binding `EMAIL` (Cloudflare Email Service) |
| Bot check | Cloudflare Turnstile, `TURNSTILE_SITE_KEY` var + `TURNSTILE_SECRET` secret; off when unset |
| Sessions | `sessions` table, 30 days, `src/lib/auth.js` |
| Handle step | `src/pages/welcome.js`; accounts without `users.setup_at` are sent there |
| Admin (patch list) | `users.is_admin` (migration 0018) |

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
4. **Remove the old password secret.** The owner password login is gone
   from the code; delete its leftover secret with
   `npx wrangler secret delete OWNER_PASSWORD_HASH --env prod` (and
   `--env staging`, and `OWNER_EMAIL` if set).

## Local dev

`wrangler dev` has no email binding; `DEV_EMAIL_LOG = "1"` prints each code
and link to the terminal instead.

## Leaving

Settings → Account has **Download** (`/settings/export`: one JSON file of the
account's own rows; session, upload-token and sign-in-code hashes are left
out) and **Delete account** (type the handle or email to confirm). Delete is
immediate: every row hangs off `users` with `ON DELETE CASCADE`, and sign-in
codes for the email go too. The only admin can't delete their account.

## Badges and the pilot

Profile badges are listed in `src/data/people/badges.js`. Admin and Coach follow
from the account; Pilot and Supporter are given out at `/admin/users`.

While `PILOT_SIGNUPS = "1"` (wrangler.toml, every env), each new account
gets the Pilot badge, and migration 0021 gave it to every account that
existed before. **When Overlearn formally launches on overlearn.gg, set
`PILOT_SIGNUPS = "0"` in every env.** A test fails if an env's
`APP_ORIGIN` is on overlearn.gg while it is still `"1"`. Badges already
given stay.

## Coaching (pilot)

Coaching is turned on per account by an admin: on `/admin/users`, give the **Coach** badge to a username. That creates the account's coach profile, and the account gets a **Students** link in the header (`/coach`). Removing the Coach badge ends that coach's links and cancels their unused invites.

- A coach makes an invite link on `/coach`. Each link works once and expires after 7 days.
- The student opens `/join/<code>`, signs in or signs up, sees what the coach will see, and accepts. Check-in and win/loss summaries are off unless the student ticks them.
- Students see their coaches in Settings → Coaching, where they change sharing or end coaching. Coaches end it from `/coach`. Ended links are kept (status `ended`) and grant nothing.
- A student can have more than one coach in a game.

### Coach profile

A coach fills in Settings > Coach profile (bio, taking students, roles (or All
roles), up to 6 hero specializations, rank range, languages, up to 3 https links, up to 3 "How I coach"
items). It shows as a line under the coach's profile banner, a Coaching tab
on their profile, and the bio/heroes/ranks/languages on their invite page
(links are left off the invite page). All of it renders from
src/pages/coach-bits.js.

## Linking both sign-in methods

Settings > Account lets a signed-in user add the missing method. An email account with a handle can **add a password** (`POST /settings/password/add`), after which `/login/handle` works for it. A handle-and-password account can **add an email**: a code is emailed (same `login_codes` table and limits as sign-in), and entering it replaces the `@no-email.invalid` placeholder and turns on email notifications. An address already on another account is refused after the code is verified. Nothing merges accounts and neither method can be removed. Code: `src/pages/link-login.js`.
