# Deployment Readiness Report — Hostinger

_Generated: 25 September 2026_
_Project: himlayan-cemetery-management_
_Audited by: OpenCode AI_

## 🎯 Overall Readiness Score
**8.5/10** — Solid Laravel 13 + Inertia/React codebase with good security hygiene and CI. Since the 25 September report: the destructive Docker entrypoint is fixed (`migrate --force`, empty-DB-only seeding), the test suite is fully green (**340/340**), the seeded `Admin@123` default is gone (invite-only account creation), `SESSION_SECURE_COOKIE` is documented, and the invite-only auth hardening is in place (see `ACCOUNT_SECURITY_AUDIT.md` — security posture 8.5/10). Remaining deductions: no automated asset/deploy pipeline (`public/build` still gitignored), no Hostinger-specific deploy path, DB-driver split (Postgres default vs MySQL on shared hosts), and open audit items #3/#9/#13.

## ✅ Ready
- Standard Laravel 13 layout (`app/`, `config/`, `routes/`, `database/`, `resources/js`) — React is **integrated via Inertia**, not a separate SPA, so a single docroot (`public/`) serves everything.
- `public/.htaccess` present and correct for Apache/shared hosting: SPA front-controller fallback, `Authorization` and `X-XSRF-Token` pass-through, `-Indexes` (public/.htaccess:9-24).
- `.env` is gitignored and **no secrets are committed** — verified with repo-wide grep for `base64:` APP keys / API-key patterns (`.gitignore:3`); `.env.example` is tracked and complete for core vars.
- API lives under `/api` inside the `web` middleware group (`routes/web.php:182`) and the frontend calls **relative paths** (`/api/...`, `resources/js/lib/gisApi.ts:139-145`) → no `VITE_API_URL`, no CORS dependency, works on any domain/subfolder-free install.
- Migrations are genuinely cross-driver: one portable `create` per table (driver-specific behavior isolated to `2026_10_01_000035_add_driver_specific_auth_indexes.php`, which returns early on sqlite and skips the `lower(email)` unique index on mysql; `app/Support/Migrations/RebuildsEnumCheck` stays available for future enum changes) — no raw Postgres-only SQL left unguarded.
- Schema quality is good: FKs + indexes on hot tables (`2026_10_01_000012_create_contracts_table.php:70-81` — 6 foreign keys, 6 indexes).
- Server-side security: RBAC via `role:` middleware (EnsureUserRole.php:18-45) with activity logging, login brute-force protection (LoginRequest.php:75 — 5 attempts/IP), password-reset throttled (`routes/auth.php:43,47`), CSRF on every `web`/`/api` mutation.
- No debug tooling shipped — `telescope`, `horizon`, `_debugbar` are absent from `composer.json`; no `dd()`/`dump()`/`var_dump()` in `app/`, no `console.log()` in `resources/js` (only intentional `console.warn` fallbacks).
- CI runs PHP tests + ESLint + `tsc` + `vite build` on every push (`.github/workflows/ci.yml:1-52`).
- Production-grade caching is compatible: `php artisan route:cache` verified to succeed locally (closure routes serialize fine); Docker stage already runs `composer install --no-dev --optimize-autoloader` (Dockerfile:58).
- Vite build is sane: output to `public/build` (laravel-vite-plugin default), vendor code-split via `manualChunks` (vite.config.js:20-44), only build-time `VITE_APP_NAME` consumed (no secrets exposed to the browser).

## ⚠️ Warnings
- **Compiled assets are not shipped anywhere.** `/public/build` is gitignored (.gitignore:19), CI builds them but publishes no artifact, and there is no deploy job — a fresh server upload gets no Vite manifest → every page 500s.
- **Default DB driver is PostgreSQL** (`.env.example:27`), and your local `.env` is `mysql`. The MySQL code paths exist but **have never been exercised in CI** (`phpunit.xml:27` forces `sqlite`), so first MySQL migration run is untested.
- **Queued mail**: 5 notifications implement `ShouldQueue` (`app/Notifications/*.php`) with `QUEUE_CONNECTION=database` — without a worker, contract/payment/burial notifications silently pile up.
- **Scheduler**: 4 commands (`routes/console.php:5-8`) need a cron entry (`php artisan schedule:run`); nothing in the repo documents a Hostinger cron setup.
- **`env()` used outside config**: `bootstrap/app.php:21` (`env('APP_ENV') === 'testing'`) evaluates to `null` once `config:cache` is run — the testing-only CSRF bypass silently becomes dead code (benign today, but it is the classic config-cache footgun).
- ~~**No cache step documented for a normal deploy**~~ **RESOLVED**: README "Deploying to Production" and `docs/DEPLOY_CHECKLIST.md` document the `config:cache` / `route:cache` / `view:cache` steps for manual installs (the Docker entrypoint still runs them automatically at `deploy/entrypoint.sh`).
- **`.env.example` is local-oriented**: `APP_DEBUG=true`, `LOG_LEVEL=debug`, `MAIL_MAILER=log` (`.env.example:4,23,59`) — nothing enforces `APP_DEBUG=false` for production.
- **`SESSION_SECURE_COOKIE` must be set manually**: it is now documented in `.env.example` (commented example + HTTPS note) but not enabled by default — production must set `SESSION_SECURE_COOKIE=true` behind SSL.
- ~~**Seeded credentials are public knowledge**~~ **RESOLVED**: `UserSeeder` has been **removed entirely** — no account is ever seeded in any environment. The first admin is created with `php artisan admin:create` and everyone else is invited; passwords are chosen by users, never seeded.
- ~~**Dead/incomplete env documentation**~~ **RESOLVED (Gemini)**: `GEMINI_API_KEY` was documented in `README.md` / `render.yaml` / `deploy/entrypoint.sh` with zero references in PHP/JS code — **removed entirely** in the cleanup (never in `.env.example`); the separately flagged `VITE_MAYOR_NAME` / `VITE_TREASURER_NAME` build-time reads lived in `CemeteryLotRentalContract.tsx` (now removed) and are read nowhere today.
- **Repo bloat for FTP/panel uploads**: 485 tracked files incl. a 3.84 MB `CemeteryLotApplicationnewupdated.xls` (root), 1.89 MB letterhead PNGs, 1.47 MB fonts, and a `docs/`+`*.md` sprawl; `.gitattributes` only `export-ignore`s `.github`.
- ~~**Test suite is red**~~ **RESOLVED**: `php artisan test` (PHP 8.5.1 / SQLite `:memory:`) now passes **340/340**; CI (`.github/workflows/ci.yml`) runs PHP tests + lint + typecheck + build. The old 25-failure/14-error baseline (273 tests) is gone.
- CORS uses Laravel framework defaults (`api/*`, `allowed_origins: *`, `supports_credentials: false`; no `config/cors.php`) — fine for the current same-origin app, but cross-origin browser access with cookies would be rejected.
- Google Fonts is loaded from a CDN in `resources/views/app.blade.php:9-12` — external dependency at first paint.

## 🚫 Blockers
- ~~`deploy/entrypoint.sh` runs `migrate:fresh` on every container start~~ **RESOLVED**: `deploy/entrypoint.sh:109-111` now runs `php artisan migrate --force` (comment: "NEVER `migrate:fresh` here — it would wipe production data") and no longer seeds anything — the first admin is created with `php artisan admin:create`.
- No artifact/deploy pipeline for assets: `.gitignore:19` ignores `/public/build`, `.github/workflows/ci.yml` builds but discards it, and there is no `deploy.sh`/release job — **a Hostinger upload from this repo yields "Vite manifest not found"** on every route (`resources/views/app.blade.php:17`). *(Manual path now documented: README "Deploying to Production" + `docs/DEPLOY_CHECKLIST.md` — build assets before upload.)*
- `.env.example:27` defaults to `DB_CONNECTION=pgsql`, but **Hostinger Shared/Cloud does not offer PostgreSQL (MySQL only; Postgres/Redis are VPS-only per Hostinger docs)** and `pdo_pgsql` is not available there — deploying the example env verbatim gives `could not find driver` 500s.
- ~~`UserSeeder` seeds the well-known password `Admin@123`~~ **RESOLVED**: `UserSeeder` no longer exists — no accounts are seeded anywhere (the entrypoint runs no seeds), `DatabaseSeeder` writes only feature-flag rows, and the first admin comes from `php artisan admin:create` plus invites.
- ~~CI gate is failing~~ **RESOLVED**: suite is 340/340 green; CI (tests → lint → typecheck → build) passes on push/PR.

## 📝 Action Checklist
1. [x] ~~Edit `deploy/entrypoint.sh` → `migrate --force` + empty-DB guard~~ **DONE** (`deploy/entrypoint.sh:109-111`; all seeding removed from the entrypoint).
2. [x] ~~Fix the 25 failing tests~~ **DONE** — `php artisan test` is **340/340** green.
3. [ ] hPanel → **Websites → Dashboard → PHP Configuration** → select **PHP 8.4** (project requires `composer.json:9` `"php": "^8.3"`; Hostinger offers 8.2–8.5) and confirm extensions `pdo_mysql`, `mbstring`, `gd`, `zip`, `fileinfo`, `dom`, `xml`, `exif` are enabled.
4. [ ] Create the production `.env` on the server (do **not** upload your local one): `APP_ENV=production`, `APP_DEBUG=false`, `APP_URL=https://yourdomain.tld`, `DB_CONNECTION=mysql` + Hostinger DB name/user/password from hPanel → Databases, `SESSION_SECURE_COOKIE=true`, `MAIL_MAILER=smtp` + Hostinger SMTP creds, `LOG_LEVEL=error`, `SANCTUM_STATEFUL_DOMAINS=yourdomain.tld`.
5. [ ] `php artisan key:generate --force` on the server (never copy your local `APP_KEY` from `.env`).
6. [ ] Build frontend assets **before** upload: `npm ci && npm run build` locally or as a CI job (Node 22 per `.github/workflows/ci.yml:43`) — the resulting `public/build/` (≈12.8 MB) must be part of the release.
7. [ ] Install PHP deps for production: `composer install --no-dev --optimize-autoloader --no-interaction --no-scripts && php artisan package:discover` (run via SSH on the panel, or build `vendor/` locally with `--no-dev` and upload it).
8. [ ] Upload the app **excluding** `.git/`, `node_modules/`, `tests/`, `docs/`, `*.md`, `.env.docker`, `storage/logs/*`, `CemeteryLotApplicationnewupdated.xls`, `MTO_PR_006_*.docx` (use the `.dockerignore` list as the template).
9. [ ] `chmod -R 775 storage bootstrap/cache` (and `chown -R` to the Hostinger site user) — required for logs, cache, sessions and uploads.
10. [ ] `php artisan storage:link` — the app serves avatars/reference images/certificates from `/storage/...` (`config/filesystems.php:44,77`; consumed in 9 frontend files, e.g. `resources/js/Components/Admin/MiniCemeteryMap.tsx:132`).
11. [ ] `php artisan migrate --force` — then optionally seed explicit flag rows: `php artisan db:seed --class=SettingSeeder --force` (missing rows already default to enabled; this just makes them toggleable in the admin UI). `DatabaseSeeder` runs the same seeder and nothing else.
12. [ ] Create the first admin with `php artisan admin:create` (no seeder creates accounts) and issue invites to everyone else from `/admin/users`.
13. [ ] `php artisan config:cache && php artisan route:cache && php artisan view:cache && php artisan event:cache` after every `.env` change.
14. [ ] Point the domain **docroot to `public/`** (hPanel → PHP Configuration / Domain settings), not the project root.
15. [ ] Add two Hostinger cron jobs (hPanel → Cron Jobs, `* * * * *`): `php /home/USER/PROJECT/artisan schedule:run` and `php /home/USER/PROJECT/artisan queue:work --stop-when-empty --max-time=50` (delivers the ShouldQueue notifications).
16. [ ] Re-run verification on the live URL: `curl -s -o /dev/null -w "%{http_code}" https://yourdomain.tld/up` → expect `200`; confirm `https://yourdomain.tld/storage/...` resolves (symlink) and `/login` works.
17. [ ] Add a deploy step to `.github/workflows/ci.yml` (or a `deploy.sh`) using **GitHub Secrets only** (`secrets.HOSTINGER_*`, `secrets.APP_KEY`, `secrets.DB_PASSWORD`) — no secrets in the repo (current state verified clean; keep it that way).
18. [x] ~~Decide the `GEMINI_API_KEY` question~~ **RESOLVED**: removed everywhere (`README.md`, `render.yaml`, `deploy/entrypoint.sh`) — the key was dead config with no Gemini code in the repo.
19. [ ] **Google SSO (optional)** — create an OAuth 2.0 Web client in Google Cloud Console with the authorised redirect URI `https://yourdomain.tld/auth/google/callback`, then set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` in the production `.env` (leave `GOOGLE_CLIENT_ID` empty to hide the button and keep password-only login) and re-run `php artisan config:cache`. The `php artisan migrate --force` in step 11 already applies the `social_accounts` table and nullable `users.password`. The redirect URI must match `GOOGLE_REDIRECT_URI` **exactly** or Google returns `redirect_uri_mismatch`.

## 🚀 Recommended Deployment Path
**VPS** — the app's proven deployment shape is Docker (multi-stage `Dockerfile` that builds assets with Node, `docker-compose.yml` with Postgres 15 + Redis, `deploy/entrypoint.sh`), PostgreSQL is the primary DB and **is unavailable on Hostinger Shared/Cloud**, and the app needs always-on daemons (queue worker + scheduler) plus root-level control to fix the `migrate:fresh` footgun. Shared hosting *can* work (Apache + `.htaccess` is already correct, PHP 8.3–8.5 available, MySQL-compatible migrations exist) but only after switching to MySQL, pre-building `public/build`, and wiring two cron jobs — choose it only if budget forces it, and treat the Action Checklist as mandatory.

## 📂 Files Reviewed
- `composer.json` / `composer.lock` (PHP `^8.3`, Laravel `^13.8`, dev-only extras; `laravel/pao` verified benign, Taylor Otwell/agent-test tooling)
- `package.json`, `vite.config.js`, `tsconfig.json`, `eslint.config.js`, `.npmrc`
- `.env.example`, `.env.docker`, `.env` (local values inspected, not committed), `.gitignore`, `.dockerignore`, `.gitattributes`
- `routes/web.php`, `routes/auth.php`, `routes/console.php`, `bootstrap/app.php`, `bootstrap/providers.php`
- `public/.htaccess`, `public/index.php`, `public/build/manifest.json` (local build present, gitignored)
- `config/{app,auth,session,cache,queue,mail,logging,filesystems,database}.php`
- `database/migrations/*` (55 files, incl. the 3 enum-`change()` migrations using `RebuildsEnumCheck`), `database/seeders/*`
- `app/Http/Middleware/*` (`EnsureUserRole`, `EnsureFeatureEnabled`), `app/Http/Requests/Auth/LoginRequest.php`
- `app/Support/Migrations/RebuildsEnumCheck.php`, `app/Notifications/*` (ShouldQueue), `app/Providers/AppServiceProvider.php`
- `resources/views/app.blade.php`, `resources/js/bootstrap.ts`, `resources/js/lib/gisApi.ts`, `CemeteryLotRentalContract.tsx`
- `Dockerfile`, `docker-compose.yml`, `render.yaml`, `deploy/{entrypoint.sh,nginx.conf,php-fpm.conf,php-upload.ini,supervisord.conf}`
- `.github/workflows/ci.yml`, `phpunit.xml`, `README.md`, `AGENTS.md`
- Test suite executed locally: `php artisan test` → **340/340 passing** (previous run: 273 tests / 234 pass / 25 fail / 14 errors, since fixed); `php artisan route:cache` verified OK
- Google SSO added: `composer.json` (`laravel/socialite ^5.31`), `config/services.php` (`google`), `app/Http/Controllers/Auth/GoogleAuthController.php`, `app/Models/SocialAccount.php`, `routes/auth.php`, `resources/js/Pages/Auth/Login.tsx`, `database/migrations/2026_09_25_00000{1,2}_*`, `tests/Feature/Auth/GoogleAuthenticationTest.php`
- Hostinger platform docs: PHP version matrix, database support (MySQL everywhere; Postgres/Redis/VPS-only), SSH availability

## ❓ Clarifying Questions
1. ~~Is the **Gemini AI concierge** still a requirement?~~ **Answered**: no — there was zero Gemini code in `app/` or `resources/js/`, so every `GEMINI_API_KEY` reference was removed in the cleanup.
2. Do you already own a **Hostinger VPS**, or only Shared/Cloud? (Determines whether Postgres from `docker-compose.yml` stays, or the whole stack must be re-pointed at MySQL.)
3. Will the app live at the **domain root** (`https://domain.tld/`) or in a subfolder? Vite's base path defaults to `/` (no `base` set in `vite.config.js`) and several frontend calls assume root-relative `/api` and `/storage`.
4. ~~Can the seeded demo accounts be **rotated or removed** (`Admin@123`, `jameson@example.com`, `jose@example.com` in `UserSeeder`)?~~ **Answered**: `UserSeeder` and the demo accounts were removed in the cleanup — accounts come only from `php artisan admin:create` + invites.
