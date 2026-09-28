# Production Deploy Checklist

_Runbook for deploying himlayan-cemetery-management to production.
Related: [`../README.md`](../README.md) (Deploying to Production summary),
[`HOSTINGER_DEPLOY.md`](HOSTINGER_DEPLOY.md) (Hostinger shared-hosting setup +
CI deploy pipeline),
[`../DEPLOYMENT_READINESS.md`](../DEPLOYMENT_READINESS.md) (host analysis),
[`../SECURITY.md`](../SECURITY.md) (auth/security model).
Print it, tick each box, keep it with the change record._

## Before you touch the server

- [ ] 1. **Backup the production database** — the auth backfill migration
      (`2026_09_26_000005_backfill_auth_method_for_existing_users.php`) writes to
      `users` rows (columns added by `000001`–`000004`, flags by `000005`,
      `social_accounts.google_self_linked` by `000006`). Restore path verified
      (know how to restore before you need to).
- [ ] 2. **Set production env vars** (`.env` on the server, never your local one):
      `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`,
      `LEGACY_SSO_CUTOFF_DATE`, `MAIL_*` (real SMTP), `SESSION_SECURE_COOKIE=true`,
      plus the baseline `APP_ENV=production`, `APP_DEBUG=false`, `APP_URL`,
      `DB_*`, `SANCTUM_STATEFUL_DOMAINS`.
- [ ] 3. **Configure SMTP and send a test email to yourself** — invite links,
       password-change confirmation PINs, password-change notifications, and the
      scheduled reminders all depend on outbound mail. With `MAIL_MAILER=log`
      they are silently written to the log instead of delivered.
      Test with: `php artisan mail:test your@email.com` — must arrive in inbox
      (not just log).
- [ ] 4. **Add the production redirect URI to Google Cloud Console** —
      `https://yourdomain.tld/auth/google/callback` on the OAuth 2.0 Web client.
      It must match `GOOGLE_REDIRECT_URI` **exactly** or Google returns
      `redirect_uri_mismatch`. (Skip entirely if not using Google sign-in —
      with `GOOGLE_CLIENT_ID` empty the button is hidden.)

## Deploy

- [ ] 5. **Run migrations**: `php artisan migrate --force` — applies all
      migrations including the six 2026-09-26 auth migrations. The backfill is
      idempotent + chunked and writes classification counts to
      `storage/logs/laravel.log` (`[auth-method-backfill] …`).
      **Never run `migrate:fresh` against production** (the Docker entrypoint
      deliberately runs `migrate --force` only — `deploy/entrypoint.sh:109-111`).
- [ ] 5b. **Seed feature flags — required, exactly once after the first
      migrate**: `php artisan db:seed --class=SettingSeeder --force`. Without
      these `settings` rows every `feature:` / `tool:` / `role:` gated route
      answers **404** (the middleware aborts when the flag is missing), so
      whole sections of the app appear broken until this runs. The seeder is
      idempotent but resets each flag to its default (`1`) — don't re-run it
      after toggling flags in the admin UI. (Never seed `DatabaseSeeder`
      demo data in production.)
- [ ] 6. **Run the legacy-user audit**: `php artisan auth:audit-legacy-users` —
      review every flagged row **manually**. Do **not** pass `--suspend` until
      each account has been verified (the flag is a heuristic; false positives
      have occurred). The command is read-only without `--suspend`.
- [ ] 7. **Create the first admin, then verify login** — on an empty
      database run `php artisan admin:create` (one `super_admin` from
      interactive prompts or `--email`/`--name`/`--password` /
      `ADMIN_EMAIL`+`ADMIN_PASSWORD`; `UserSeeder` is **not** for production —
      it also creates the demo `jameson@`/`jose@example.com` rows). Create
      everyone else from `/admin/users` via invites. Then verify sign-in works
      (Google and/or email+password, depending on each account's auth method —
      `/admin/users` shows it).

## Smoke-test the auth flows

- [ ] 8. **Invite flow** — create a test user with auth method *Password* →
      invite email arrives → open `/invite/{token}` → set password → log in →
      delete the test user afterwards.
- [ ] 9. **Google link from `/profile`** — link an account whose Google email
      matches, confirm `GOOGLE_ACCOUNT_LINKED` appears in `/admin/audit`.
- [ ] 10. **Password change with PIN (any user)** — change your own password:
       202 + PIN email → confirm within 10 minutes → other sessions logged out.
- [ ] 11. **Secure Account** — `/profile` → Secure Account (or the signed email
       link) → confirm other sessions die and `ACCOUNT_SECURED` (high) is logged.

## Keep it alive

- [ ] 12. **Cron — two entries, every minute** (hPanel → Advanced → Cron
       Jobs). Use **absolute paths**: get the PHP binary with `which php` over
       SSH (the panel's default `php` may be the wrong version), and set the
       project path to the directory that contains `artisan`:

       ```cron
       * * * * * /home/USER/bin/php /home/USER/PROJECT/artisan schedule:run
       * * * * * /home/USER/bin/php /home/USER/PROJECT/artisan queue:work --stop-when-empty --max-time=50
       ```

       - `schedule:run` runs the four entries in `routes/console.php:5-8`
         (burial 08:00, installment 08:00, renewal 08:30, contract-term 09:00).
       - `queue:work --stop-when-empty --max-time=50` drains the
         `QUEUE_CONNECTION=database` jobs (the `ShouldQueue` mail
         notifications) and exits before the next minute — shared hosting has
         no persistent workers, so a stuck job must never run forever
         (`--max-time=50` bounds it).
- [ ] 13. **HTTPS enabled** + `SESSION_SECURE_COOKIE=true`; re-run
       `php artisan config:cache && php artisan route:cache && php artisan view:cache`
       after **any** `.env` change.

## After go-live

- [ ] 14. **Health check**: `curl -s -o /dev/null -w "%{http_code}" https://yourdomain.tld/up` → `200`.
- [ ] 15. **Build assets are present** — `public/build/manifest.json` exists in
       the release (`npm ci && npm run build` before upload; `public/build` is
       gitignored, so a bare git/FTP copy ships **no** assets → "Vite manifest
       not found" on every page).
- [ ] 16. **No secrets in the repo** — `.env` untracked, no `APP_KEY`/passwords
       committed; `SEED_USER_PASSWORD` (if used) lives only in server env.
- [ ] 17. **Backups + monitoring** — scheduled DB backups with a known restore
       drill; watch `storage/logs/laravel.log` for `LOGIN_FAILED`,
       `GOOGLE_LOGIN_REJECTED`, `ACCOUNT_SUSPENDED`, and `USER_INVITE_SEND_FAILED`.
