# Deployment Readiness Report — Hostinger Business Web Hosting

_Generated: 30 September 2026_
_Project: himlayan-cemetery-management (repo root = `D:\CapSProj\himlayan-cemetery-management`)_
_Git remote: `https://github.com/Ugatsy/Himlayan.git`, branch `master`
_Audited by: OpenCode (read-only inspection — no other files were modified)_

---

## 1. Project Structure

**Monorepo — Laravel + React in ONE repo.** This is not two repos and not a
monorepo with workspaces: a single `package.json` sits next to a single
`composer.json` in the repo root.

| Item | Location | Evidence |
|---|---|---|
| Laravel root | repo root | `artisan` at `.\artisan`; `composer.json` at `.\composer.json` |
| React root | repo root (sources in `resources/js/`) | `package.json` at `.\package.json` contains `"react": "^19.1.0"` (line 18) |
| Frontend entry | `resources/js/app.tsx` | `vite.config.js:9` → `input: 'resources/js/app.tsx'` |
| Web root | `public/` | `public/index.php`, `public/.htaccess` present |

React is **integrated via Inertia.js** (`@inertiajs/react` + `inertiajs/inertia-laravel`),
not shipped as an independent SPA. Every page is server-rendered by Laravel and
hydrated by React, so backend and frontend must deploy **together under one
document root** (`public/`).

Top-level directories (excluding untracked `node_modules/`, `vendor/`):

```
.github/    app/       bootstrap/  config/     database/  deploy/
docs/       page_layout/          print_layout/          public/
resources/  routes/    storage/    tests/
```

Top-level files of note: `artisan`, `composer.json`/`composer.lock`,
`package.json`/`package-lock.json`, `vite.config.js`, `phpunit.xml`, `tsconfig.json`,
`eslint.config.js`, `Dockerfile`, `docker-compose.yml`, `render.yaml`,
`.env.example`, `.env.hostinger.example`, `docs/HOSTINGER_DEPLOY.md`,
`docs/DEPLOY_CHECKLIST.md`.

---

## 2. Laravel Backend Readiness

### 2.1 composer.json / PHP version — ⚠️ BLOCKER-ADJACENT

- `composer.json` exists. Root constraint (`composer.json:9`): **`"php": "^8.3"`**.
- Framework: `"laravel/framework": "^13.8"` → locked at **v13.23.0**.
- **The lockfile is the real constraint:** `composer.lock` pins `symfony/*`
  at **v8.1.2** (`http-foundation`, `http-kernel`, `routing`, `mime`, … 16 packages)
  each declaring **`"php": ">=8.4.1"`**. Root `^8.3` therefore *looks* 8.3-compatible
  but **is not** — the effective minimum is **PHP 8.4**.
- Hostinger reality check (Hostinger support: *"How to change the PHP version of
  your Hostinger hosting plan"*, current as of 2026): hPanel offers **PHP 8.2 → 8.5**,
  **8.3 is the default for new sites**, and **PHP 8.1 is no longer offered**.
  So the "8.1 / 8.2 / 8.3" premise in the brief is outdated: 8.1 is gone, 8.2/8.3
  would be rejected by the locked Symfony 8.1 runtime. **You must select PHP 8.4
  (or 8.5) in hPanel → Websites → PHP Configuration.**
- CI agrees: both workflows install PHP **'8.4'** (`.github/workflows/ci.yml:17,65`,
  `.github/workflows/deploy.yml` "setup-php" step).
- Other required packages: `barryvdh/laravel-dompdf` (PDF), `laravel/socialite`
  (Google SSO), `tightenco/ziggy`, `inertiajs/inertia-laravel` — all pure-PHP, no
  compiled extensions beyond the usual (`gd` for dompdf, `pdo_mysql`, `mbstring`, `curl`, `fileinfo`).

### 2.2 .env.example — ✅ present

Exists at `./.env.example` (133 lines). Required/important keys:

| Group | Keys |
|---|---|
| App | `APP_NAME`, `APP_ENV`, `APP_KEY`, `APP_DEBUG`, `APP_URL` (line 5: `http://localhost`) |
| DB | `DB_CONNECTION` (**line 25: `pgsql`** ← must change), `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, `DB_SSLMODE` |
| Session | `SESSION_DRIVER=database`, `SESSION_LIFETIME`, `SESSION_DOMAIN`, `SESSION_SECURE_COOKIE` (commented, line 43) |
| Queue/cache | `QUEUE_CONNECTION=database`, `CACHE_STORE=database`, `REDIS_*` (unused on Hostinger) |
| Mail | `MAIL_MAILER`, `MAIL_SCHEME`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_FROM_ADDRESS/NAME` — lines 96-103 already document a **Hostinger SMTP preset** (`smtp.hostinger.com:465`) |
| OAuth | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` |
| Frontend | `VITE_APP_NAME` (line 133) |

**A Hostinger-specific template already exists**: `.env.hostinger.example`
(`DB_CONNECTION=mysql`, `DB_HOST=localhost`, `SESSION_SECURE_COOKIE=true`,
`APP_DEBUG=false`, Hostinger SMTP) — this is the file to copy to the server.

Local `./.env` (gitignored) currently has `APP_URL=http://127.0.0.1:8000`,
`APP_DEBUG=true`, `DB_CONNECTION=mysql` — **never upload it**; the deploy
workflow excludes `.env*` (`.github/workflows/deploy.yml`, rsync `--exclude '.env*'`).

### 2.3 config/cors.php — ❌ MISSING (but not required)

`config/cors.php` **does not exist** (only `app`, `auth`, `cache`, `database`,
`dompdf`, `filesystems`, `logging`, `mail`, `nueva-vizcaya-addresses`, `officials`,
`queue`, `session`, `services` are in `config/`).

This is fine because there is no cross-origin surface:

- All API endpoints live inside the **`web`** middleware group:
  `routes/web.php:206` → `Route::prefix('api')->middleware('web')->group(...)`
  (session cookie + CSRF, same origin).
- The frontend calls **relative** paths via `window.axios` (`/api/...`) and
  `fetch(url, { credentials: 'same-origin', ... X-XSRF-TOKEN })`
  (`resources/js/lib/jsonRequest.ts:22-32`).

No CORS headers are needed for a single-domain deployment. CORS only becomes a
requirement if you later host the React app on a different origin — at which point
you would also need `laravel/sanctum` (see 2.4).

### 2.4 Laravel Sanctum — ❌ NOT INSTALLED (acceptable)

`laravel/sanctum` is **not** in `composer.json` (require block: dompdf, inertia-laravel,
framework, socialite, tinker, ziggy only). Auth is a classic **session guard**
(`config/auth.php:19` `AUTH_GUARD=web`, line 42 `driver => session`), which is
exactly right for an Inertia monolith served from one domain.

Impact: fine for the current React app (it shares the session cookie). Would be a
blocker only if external/mobile clients needed personal-access tokens.

### 2.5 routes/api.php — ❌ DOES NOT EXIST (routes live in web.php)

There is **no `routes/api.php`**. `bootstrap/app.php` registers only
`web: routes/web.php`, `commands: routes/console.php`, and `health: '/up'`.

All ~130 API endpoints are defined in **`routes/web.php` under
`Route::prefix('api')->middleware('web')` starting at line 206**, grouped roughly as:

- **Public**: `GET /api/plots`, `/api/plots/next-available`, `/api/plots/{plot}`,
  `GET /api/burials`, `GET /api/deceased-records`, inquiries
  (`POST /api/inquiries`), inquirer form (`/api/inquirer-*`), reserve
  (`/api/reserve/*`), pathfinding/geometry (`/api/pathfinding/*`, `/api/blocks`,
  `/api/border-nodes`, `/api/path-nodes`, `/api/cemetery-map`, `/api/reference-images`),
  `GET /api/stats/map-usage`.
- **Authed (feature-flag gated)**: `GET /api/dashboard`, `/api/audit`,
  contracts CRUD + burial permit + print/renew/release/finalize
  (`/api/contracts*`), payments (`/api/payments`, `/api/lot-ledger`), burials,
  clients, inquiries, imports (`/api/import/contracts`, `/api/import-batches`),
  assign-plot, lot stacks.
- **RBAC gated** (`role:super_admin` etc.): `/api/users*`, `/api/settings*`,
  `/api/features`, map-editor write routes (`POST/PUT/DELETE /api/plots`,
  `/api/blocks`, `/api/path-connections/sync`, `/api/cemetery-data/export|import`).
- **Profile/notifications**: `GET|PUT /api/profile`, `/api/user-notifications*`,
  `/api/invites*`.
- **Web-only**: `routes/auth.php` (login/register/OAuth) and profile password
  routes (`routes/web.php:387-410`).

Note the middleware names `role:`, `feature:`, `feature_for_role:` alias to app
middleware in `bootstrap/app.php` (lines 44-48) — they abort **404** when a flag row
is explicitly disabled, which is the classic "whole section 404s after deploy"
gotcha (seed `SettingSeeder` once).

### 2.6 public/index.php — ✅ present

`public/index.php` exists (front controller: maintenance check →
`vendor/autoload.php` → `bootstrap/app.php` → `$app->handleRequest()`), and
`public/.htaccess` ships the standard Apache rules:

- `RewriteRule ^ index.php [L]` when the target isn't a real file/dir (front controller).
- Pass-through of `Authorization` and `X-XSRF-Token` headers (critical — Laravel's
  CSRF reads `X-XSRF-TOKEN`, which the frontend sends).
- `Options -MultiViews -Indexes`.

**Document root must point at `public/`** — that is the one Apache-side requirement.

---

## 3. React Frontend Readiness

### 3.1 package.json / build script — ✅

`package.json` at the React root (repo root):

- `"build": "vite build"` (line 6), `"dev": "vite"` (line 7),
  `"typecheck": "tsc --noEmit"` (line 8), lint script on 4 files (line 9).
- Dependencies: `react@^19.1.0`, `react-dom@^19.1.0`, `@inertiajs/react@^2.3.27`,
  `axios@^1.19.0`, `leaflet`/`react-leaflet`, `recharts`, `motion`, `xlsx`, `lucide-react`.

### 3.2 Build tool — **Vite** (not CRA, not Next.js)

`vite.config.js` uses `laravel-vite-plugin` (input `resources/js/app.tsx`),
`@vitejs/plugin-react`, `@tailwindcss/vite`, plus `manualChunks` vendor splitting
(vendor-react / vendor-motion / vendor-leaflet / vendor-recharts / vendor-xlsx).
No `react-scripts`, no `next` anywhere in `package.json` — **no SSR, no API routes,
no Node server process.**

### 3.3 API base URL — ✅ environment-free, relative paths

- **No hardcoded API origin.** Repo-wide search of `resources/js` for
  `axios.create|VITE_|REACT_APP_|localhost|127.0.0.1` returns exactly one hit:
  `resources/js/app.tsx:9` →
  `const appName = import.meta.env.VITE_APP_NAME || 'Himlayan';` (display-only).
- All API calls are **root-relative**: `window.axios.get('/api/settings')`,
  `await window.axios.put(\`/api/blocks/${plot.id}\`, ...)` (`resources/js/Components/...`,
  `resources/js/lib/gisApi.ts:149,166-170`), `fetch(url, ...)` with
  `credentials: 'same-origin'` (`resources/js/lib/jsonRequest.ts:22-32`).
- Consequence: works on any domain, any HTTPS, zero CORS configuration, zero
  build-time secrets. Only build var is `VITE_APP_NAME` (safe to expose).

### 3.4 react-router-dom — ❌ not used → no SPA rewrite rule needed

`react-router` / `react-router-dom` does **not** appear in `package.json` or
`package-lock.json`. Routing is server-side (Inertia + `routes/web.php`), so the
client never owns a deep-link path. **The existing `public/.htaccess` front-controller
rule is already the complete "rewrite rule"** — do NOT add an SPA catch-all that
forwards everything to `index.html`.

### 3.5 Build output directory — `public/build`

- No `build.outDir` in `vite.config.js` → `laravel-vite-plugin` default
  **`public/build`**.
- Confirmed locally: `public/build/manifest.json` + `public/build/assets/` exist.
- **Gitignored** (`.gitignore:19` `/public/build`) — deliberately: CI builds it
  (`ci.yml` "Build", `deploy.yml` "Build frontend assets" → `npm ci && npm run build`)
  and rsync ships the workspace, so `public/build` reaches the server even though
  git never tracks it.

---

## 4. GitHub & CI/CD Readiness

### 4.1 .gitignore — ✅ correct

`./.gitignore` (29 lines) ignores exactly what it should:

| Line | Entry | Verdict |
|---|---|---|
| 3 | `.env` | ✅ secrets excluded (verified: `git check-ignore .env` → `.gitignore:3`) |
| 18 | `/node_modules` | ✅ |
| 19 | `/public/build` | ✅ build output rebuilt in CI |
| 22 | `/public/storage` | ✅ symlink not committed (locally it's a Windows junction → `storage/app/public`) |
| 25 | `/vendor` | ✅ rebuilt in CI |

Nothing important is accidentally ignored: sources, `routes/`, `config/`,
`resources/js/`, `public/index.php`, `public/.htaccess`, `storage/fonts` are all
tracked (`git ls-files public` shows `.htaccess`, `index.php`, `fonts/*.ttf`, …).

### 4.2 .github/workflows/ — ✅ two workflows

- **`.github/workflows/ci.yml`** — on push/PR to `master`: PHP 8.4 Unit+Feature
  (SQLite), a second job against **MySQL 8** (migrate + full suite), then
  Node 22 `npm run lint` → `typecheck` → `build`.
- **`.github/workflows/deploy.yml`** — *"Deploy (Hostinger)"*, on push to
  `main`/`master` + `workflow_dispatch`, concurrency-guarded:
  1. Node 22 → `npm ci && npm run build`
  2. PHP 8.4 → `composer install --no-dev --optimize-autoloader --no-scripts` (cached)
  3. rsync over SSH (**no `--delete`**; excludes `.git/`, `node_modules/`, `tests/`,
     `docs/`, `*.md`, `.env*`, `*.xls`, `*.docx`, and all of `storage/` except
     `storage/fonts/***`)
  4. SSH post-deploy: create `storage/{logs,framework/*,app/public}` →
     `package:discover` → **`migrate --force`** → `config:cache` `route:cache`
     `view:cache` `event:cache` → `storage:link`.

  Required secrets: `HOSTINGER_HOST`, `HOSTINGER_PORT`, `HOSTINGER_USER`,
  `HOSTINGER_PATH`, `HOSTINGER_SSH_KEY`.

> Note: `vendor/` is **not** rsync-excluded, so the CI-built (PHP 8.4) vendor tree
> ships to the server — **the server never runs `composer install`**, which neatly
> sidesteps Composer platform checks on shared hosting.

### 4.3 Deployment scripts — no Procfile / nixpacks / deploy.sh

- `Procfile` — **missing** (not needed).
- `nixpacks.toml` — **missing** (not needed).
- `deploy.sh` — **missing**.
- `deploy/` exists but is **Docker/Render-oriented**: `entrypoint.sh`,
  `nginx.conf`, `php-fpm.conf`, `php-upload.ini`, `supervisord.conf` — used by
  `Dockerfile`/`docker-compose.yml`/`render.yaml` for the *Render* target, **not**
  by the Hostinger pipeline (which is `deploy.yml`).
- Runbooks already in-repo: `docs/HOSTINGER_DEPLOY.md` (one-time server setup,
  secrets, docroot, cron, verify) and `docs/DEPLOY_CHECKLIST.md` (backups, SMTP,
  OAuth, smoke tests).

---

## 5. Known Blockers

Ranked by "will break the deploy" severity.

1. **PHP must be 8.4+, not the hPanel default 8.3 — hard blocker.**
   `composer.lock` pins 16 `symfony/*` packages at v8.1.2 requiring
   `"php": ">=8.4.1"`; root `composer.json:9` is `"php": "^8.3"`. CI already uses
   8.4 (`ci.yml:17`, `deploy.yml`). Hostinger no longer offers 8.1 and defaults new
   sites to 8.3 → selecting 8.3 yields Symfony 8 code running on an unsupported
   runtime (fatal errors / failed platform check if Composer ever runs on-server).
   **Action:** hPanel → Websites → PHP Configuration → **8.4** (8.5 also OK), then
   confirm `php -v` over SSH matches the binary your cron entries use.

2. **Document root must be `.../public` — hard blocker.**
   Apache must serve `public/index.php` + `public/.htaccess`, never the app root.
   Shared hosting usually exposes `~/public_html`; `docs/HOSTINGER_DEPLOY.md` §6
   documents the symlink (`ln -s ~/app/public ~/public_html`) or hPanel docroot
   change. Wrong docroot = directory listing / 403 / every route 404.

3. **Server-side `.env` must exist BEFORE the first deploy — hard blocker.**
   The pipeline excludes `.env*`, so `migrate --force` fails on missing `DB_*`.
   Copy `.env.hostinger.example` → `~/app/.env`, fill `APP_KEY`, `DB_*`
   (`DB_CONNECTION=mysql`, `DB_HOST=localhost` — **Hostinger shared has no
   PostgreSQL**, while `.env.example:25` defaults to `pgsql`), `APP_URL=https://yourdomain.tld`,
   `APP_DEBUG=false`, `SESSION_SECURE_COOKIE=true`, `MAIL_*`
   (`smtp.hostinger.com:465`), `GOOGLE_*`.

4. **Two cron entries required (persistent-process substitute).**
   - Scheduler: 4 daily commands in `routes/console.php:5-8`
     (`reminders:burial`, `reminders:installment`, `reminders:renewal`,
     `reminders:contract-term`) → `* * * * * php .../artisan schedule:run`.
   - Queue: 5 notifications implement `ShouldQueue`
     (`app/Notifications/BurialScheduled|ContractApproved|ContractReleased|InstallmentReminder|PaymentReceived.php:12`)
     with `QUEUE_CONNECTION=database` → `* * * * * php .../artisan queue:work --stop-when-empty --max-time=50`.
   Without them: **no reminder emails ever send, and queued mail piles up silently**
   in the `jobs` table (migration `0001_01_01_000002_create_jobs_table.php` exists).
   Both commands are documented in `docs/DEPLOY_CHECKLIST.md:77-89`.

5. **`php artisan storage:link` required for uploads.**
   `ProfileController.php:53-57` and `Api/ReferenceImageController.php:54,141` store
   to the `public` disk; `public/storage` is gitignored (`.gitignore:22`) and is
   only a local Windows junction. The deploy workflow runs
   `(php artisan storage:link || true)` — **verify the symlink exists** after the
   first deploy or uploaded images/avatars 404.

6. **First-run data/bootstrapping (else the app looks "broken").**
   `migrate --force` creates schema only. Also needed once (SSH, in app root):
   `php artisan db:seed --class=SettingSeeder --force` (feature flags — missing
   rows default to enabled but are not toggleable), `php artisan admin:create`
   (first super_admin; seeded default admin creds were removed), `php artisan
   mail:test you@yourdomain.tld`. Google OAuth callback must be re-registered as
   `https://yourdomain.tld/auth/google/callback`.

7. **No Node.js server code — do NOT deploy into a "Node.js Web App" slot.**
   No `express`, `next`, SSR, or custom server in `package.json`; Node 22 is used
   only at **build time** in CI. The app is pure PHP+Apache. Using one of the 5
   Node app slots for this project would be wrong (Laravel would still need PHP);
   deploy it as a normal PHP site pointing at `public/`.

8. **Hardcoded `localhost` — non-issue in code, one in local env only.**
   Repo-wide scan of `app/ config/ routes/ resources/ bootstrap/` shows `localhost`
   **only** as `env()` defaults (`config/app.php:55`, `config/database.php:50,70,90,105`,
   `config/mail.php:44`, `config/queue.php:49`) — all overridden by `.env`. The only
   live hardcoded URL is local-only: `./.env` has `APP_URL=http://127.0.0.1:8000`
   (and `.env.example:5` `http://localhost`), neither of which ships (rsync excludes `.env*`).

9. **Missing `.htaccess` for React Router — NOT an issue.** No client-side router
   exists (§3.4); `public/.htaccess` already has the Laravel front-controller
   rewrite. Adding an SPA fallback would actively break nothing but is unnecessary.

10. **Persistent-process dependencies — only the DB-backed queue/scheduler** (item 4).
    No Redis, no websockets, no long-running Node process, no Horizon/Telescope
    (absent from `composer.json`). Redis/Memcached config exists but is unused —
    `.env.hostinger.example` correctly uses `CACHE_STORE=database`.

11. **Minor / hygiene (non-blocking):**
    - `docs/HOSTINGER_DEPLOY.md:10` says `CACHE_STORE=file` while
      `.env.hostinger.example:54` sets `CACHE_STORE=database` — doc/asset mismatch; the
      example file is the source of truth.
    - `bootstrap/app.php:21` calls `env('APP_ENV') === 'testing'` outside config →
      evaluates to `null` once `config:cache` runs (benign: it only disables CSRF in tests).
    - Working tree is dirty (8 modified/new files: `ProfileController.php`,
      `AdminLayout.tsx`, `RccLayout.tsx`, `Navbar.tsx`, `PasswordPinModal.tsx`,
      `HimlayanApiTest.php`, `PasswordChangeSection.tsx`, `PinInput.tsx`) — **only
      pushed code deploys**; run `npm run typecheck && npm run lint` first (AGENTS.md rule).
    - Upload limits: `deploy/php-upload.ini` is Docker-only; shared hosting uses
      hPanel's PHP settings — check `upload_max_filesize`/`post_max_size` before
      bulk XLSX imports (`/api/import/contracts`).

---

## 6. Verdict

| Area | Status | Action Needed |
|------|--------|---------------|
| Laravel | ⚠️ | Select **PHP 8.4** in hPanel (lockfile needs ≥8.4.1); create server `.env` from `.env.hostinger.example` (`DB_CONNECTION=mysql`); point docroot at `public/`; run `SettingSeeder` + `admin:create` once. |
| React | ✅ | Nothing — Vite build runs in CI, all API calls are relative, no react-router so no SPA rewrite needed; assets ship to `public/build`. |
| GitHub | ⚠️ | `ci.yml` + `deploy.yml` exist and are correct; add the 5 `HOSTINGER_*` secrets and push the dirty working tree (typecheck + lint first). |
| Hostinger Compatibility | ⚠️ | Fully compatible **as a PHP site** (not a Node app slot): needs PHP 8.4, docroot→`public/`, `.env` pre-created, SSL, and 2 cron entries (`schedule:run` + `queue:work`). |

### Next steps, priority order

1. **hPanel: set PHP 8.4** (Websites → PHP Configuration; 8.4/8.5 only — 8.1 is
   unavailable and 8.3 breaks the Symfony 8.1 lockfile), enable `pdo_mysql`, `gd`,
   `curl`, `fileinfo`, `mbstring`, `fileinfo`; verify with `php -v` over SSH.
2. **Prepare the server before the first push**: create `~/app/.env` from
   `.env.hostinger.example` (real `APP_KEY`, MySQL creds, `APP_URL`,
   `SESSION_SECURE_COOKIE=true`), generate the deploy SSH key, and add the five
   `HOSTINGER_*` GitHub Actions secrets.
3. **Point the domain at `public/`** (hPanel docroot or `ln -s ~/app/public ~/public_html`),
   issue Let's Encrypt SSL, then run `git push` and confirm a green
   *Deploy (Hostinger)* run (`curl -o /dev/null -w "%{http_code}" https://domain/up` → 200).
4. **Add the two every-minute cron jobs** (`artisan schedule:run` and
   `artisan queue:work --stop-when-empty --max-time=50`, absolute PHP + project
   paths per `docs/DEPLOY_CHECKLIST.md:83-84`) — otherwise reminders/notifications never send.
5. **First-run + smoke test**: `SettingSeeder` → `admin:create` → `mail:test`;
   verify `storage:link`, log in, and walk `docs/DEPLOY_CHECKLIST.md` steps 8–17
   (uploads, contract PDF, feature-flag toggles, Google OAuth callback URL).
