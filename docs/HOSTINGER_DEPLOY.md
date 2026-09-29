# Deploying to Hostinger (shared hosting)

One-time server setup, then **every later deploy is just `git push`**.
Companion runbook: [`DEPLOY_CHECKLIST.md`](DEPLOY_CHECKLIST.md) (backups, SMTP,
Google OAuth, audit, smoke tests) — do its steps 1–4 before go-live.

Target environment: Hostinger shared hosting — Apache, **PHP 8.4**, MySQL,
SSH, cron. No Docker, no Postgres, no Redis, no persistent workers.
`.env.hostinger.example` already matches it (`DB_CONNECTION=mysql`,
`SESSION_DRIVER=database`, `CACHE_STORE=file`, `QUEUE_CONNECTION=database`,
`MAIL_MAILER=smtp` → `smtp.hostinger.com:465`).

## How a deploy works

Workflow: `.github/workflows/deploy.yml`, triggered on a push to `main` /
`master` or manually (Actions → *Deploy (Hostinger)* → **Run workflow**).

1. `npm ci && npm run build` (Node 22) — builds `public/build`.
2. `composer install --no-dev --optimize-autoloader` (PHP 8.4, cached).
3. `rsync` the repo to `HOSTINGER_PATH` — **no `--delete`**, so nothing on the
   server can be wiped: `.env*` is excluded and everything under `storage/`
   stays server-owned (only the repo-tracked `storage/fonts` dompdf assets are
   shipped). `tests/`, `docs/`, `*.md`, `*.xls`, `*.docx`, `.git/`,
   `node_modules/` are skipped too.
4. Over SSH: `storage` runtime dirs → `package:discover` → **`migrate
   --force`** → `config:cache` / `route:cache` / `view:cache` / `event:cache`
   → `storage:link`.

There is no automated rollback: to undo a deploy, `git revert` the commit and
push (the pipeline re-ships and migrates back only if a down() exists —
prefer fixing forward).

## One-time setup

### 1. hPanel prerequisites

- **PHP 8.4** selected for the domain (Websites → Manage → PHP Configuration);
  keep `pdo_mysql`, `mbstring`, `openssl`, `xml`, `ctype`, `json`, `curl`,
  `gd`, `fileinfo`, `tokenizer` enabled (defaults, but verify).
- **MySQL database** (Databases → Management): note database name, user,
  password — `DB_HOST` is `localhost` on Hostinger.
- **SSH access** enabled (hPanel shows host, **port** and username — you need
  all three for the secrets).

### 2. App directory + `.env` (before the first deploy!)

The pipeline excludes `.env*`, so create it once by hand — if it is missing on
the first run, `migrate --force` has no `DB_*` and the job fails:

```bash
ssh USER@HOST -p PORT 'mkdir -p ~/app'
scp .env.hostinger.example USER@HOST:~/app/.env          # from your local clone
php artisan key:generate --show                          # local clone → copy output
ssh USER@HOST -p PORT 'nano ~/app/.env'                  # paste APP_KEY, set DB_*, APP_URL, MAIL_*, SANCTUM_STATEFUL_DOMAINS, GOOGLE_*, LEGACY_SSO_CUTOFF_DATE
```

Never edit `.env` by deploying it — edit it on the server, then re-run the
workflow (its `config:cache` step picks changes up) or run
`php artisan config:cache` over SSH.

### 3. GitHub secrets

Repository → Settings → Secrets and variables → **Actions**:

| Secret | Value |
|---|---|
| `HOSTINGER_HOST` | SSH host from hPanel (e.g. `ssh.hostinger.com`) |
| `HOSTINGER_PORT` | SSH port from hPanel |
| `HOSTINGER_USER` | SSH/cPanel username |
| `HOSTINGER_PATH` | absolute app root, e.g. `/home/USER/app` (contains `artisan`) |
| `HOSTINGER_SSH_KEY` | **private** key, OpenSSH format with real newlines |

```bash
ssh-keygen -t ed25519 -f ~/.ssh/hostinger_deploy -C "github-deploy"
# append the .pub line to authorized_keys on the server (SSH, or hPanel),
# then paste the private key file contents into the secret
```

### 4. First push

Push to `master`/`main` (or run the workflow manually). A green run means the
app is live except for the steps below.

### 5. First-run commands (SSH, in `HOSTINGER_PATH`)

```bash
php artisan db:seed --class=SettingSeeder --force   # feature flags — ONCE after migrate (checklist 5b); missing rows already default to enabled, this just makes them toggleable
php artisan auth:audit-legacy-users                 # review flagged rows manually (checklist 6)
php artisan admin:create                            # first super_admin — everyone else is invited from /admin/users (checklist 7)
php artisan mail:test you@yourdomain.tld            # SMTP must actually deliver (checklist 3)
```

### 6. Point the domain at `public/`

Apache must serve `HOSTINGER_PATH/public`, never the app root:

- Preferred: set the domain's document root to `HOSTINGER_PATH/public` if your
  hPanel exposes it.
- Otherwise (typical shared layout): replace the domain's current web dir with
  a symlink — locate it first (usually `~/public_html` or
  `~/domains/<domain>/public_html` in File Manager):

  ```bash
  mv ~/public_html ~/public_html.bak
  ln -s ~/app/public ~/public_html
  ```

Then enable **HTTPS** (hPanel → SSL → Let's Encrypt) and confirm
`SESSION_SECURE_COOKIE=true` in `.env`.

### 7. Cron — two entries, every minute

Exactly as in `DEPLOY_CHECKLIST.md` step 12 (`schedule:run` +
`queue:work --stop-when-empty --max-time=50`, both with absolute PHP and
project paths).

### 8. Verify

`curl -s -o /dev/null -w "%{http_code}" https://yourdomain.tld/up` → `200`,
log in as the new admin, then walk checklist steps 8–17.

## Steady state

| You want to… | Do |
|---|---|
| Ship code | `git push` (green *Deploy (Hostinger)* run = live, migrations included) |
| Change `.env` | Edit on server → re-run workflow or `php artisan config:cache` over SSH |
| Add users | `/admin/users` invites — never share the bootstrap admin password |
| Add a second server | No — one deploy target; staging = the `express-legacy`/local stack |

## Troubleshooting

- **Deploy job red at *Post-deploy artisan steps***: SSH in and run the failing
  command directly — almost always `.env` (missing/DB creds) or `php -v` not
  being ≥ 8.3 in the SSH PATH (fix: prefix the command with the binary from
  `which php` that matches hPanel's PHP version).
- **"Vite manifest not found"** on every page: `public/build` is gitignored —
  the `npm run build` step must have succeeded (check the Actions log).
- **404 across whole sections**: a `feature:` flag was explicitly disabled in Settings — check the `settings` rows (`feature.*`, `tool.*`, `role.*`); missing rows default to *enabled* (checklist 5b seeds explicit rows).
- **Mail silently missing**: `MAIL_MAILER=log` or bad SMTP — `php artisan
  mail:test`; never re-enable `log` in production.
