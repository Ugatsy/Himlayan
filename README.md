# Himlayan Cemetery Management System

Cemetery management platform for Himlayan Memorial Park, Solano, Nueva Vizcaya. A **Laravel 13 + Inertia + React** application covering public memorial maps, online inquiries, burial permits, pre-need plans, columbary, and a full role-based admin console.

## Features

- **Interactive Memorial Map** — Leaflet GIS map with A* pathfinding navigation across the cemetery's path-node graph
- **Public Portals** — Lot catalog, memorial map, inquiry submission, pre-need plans, columbarium and reservation flows
- **Admin Console** — Role-based (super admin / RCC / engineer / staff)
  - Plots, contracts & installment payments, burial scheduling & permits
  - Pre-need plans, columbary niches, client feedback & notifications
  - Users, settings, audit logs, reports, map/pathway editors
- **Engineer Workspace** — GIS map editor: drag-and-drop plot placement, border polygon editing, entrance/path/boundary tools, undo/redo
- **A\* Pathfinding** — turn-by-turn navigation across the cemetery path network
- **Burial Permits** — procedure workflow with PDF export (barryvdh/laravel-dompdf)
- **Google SSO** — optional "Sign in with Google" (laravel/socialite) linked to the same `users` table by email; email+password login stays as the fallback
- **Gemini AI** — visitor concierge chat + image analysis for documents/headstones
- **Automations** — scheduled reminders for burials and installment payments

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Backend | Laravel 13 (PHP 8.3), Sanctum, Eloquent, scheduler |
| Frontend | Inertia + React 19, TypeScript (strict), Tailwind v4 |
| GIS | Leaflet, react-leaflet, Leaflet Draw |
| Docs | barryvdh/laravel-dompdf |
| AI | Google Gemini (chat + image analysis) |

## Getting Started

### Prerequisites
- PHP 8.3+, Composer
- Node.js 22+, npm

### Installation

```bash
git clone https://github.com/Aeshi-Nero/himlayan-cemetery-management.git
cd himlayan-cemetery-management
composer install
cp .env.example .env
php artisan key:generate
php artisan migrate --seed   # seeds feature flags (SettingSeeder) only
php artisan admin:create     # create the first super_admin account
npm install
npm run build
```

Or run the convenience script: `composer run setup`

### Development
```bash
composer run dev   # server + queue + logs + Vite concurrently
```

## Environment Variables

| Variable | Description |
|----------|-------------|
| `APP_KEY` | Laravel app key (from `php artisan key:generate`) |
| `APP_URL` | Application base URL |
| `DB_CONNECTION` / `DB_HOST` / `DB_DATABASE` / `DB_USERNAME` / `DB_PASSWORD` | Database |
| `GEMINI_API_KEY` | Google Gemini API key for AI concierge |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth credentials for SSO (leave empty to hide the button) |
| `GOOGLE_REDIRECT_URI` | Absolute OAuth callback URL, e.g. `https://yourdomain.tld/auth/google/callback` |
| `SANCTUM_STATEFUL_DOMAINS` | Domains for SPA-session auth |
| `MAIL_*` | Outbound mail — **production requires real SMTP** (`MAIL_MAILER=smtp` + host/credentials). Invite links, password-change confirmation PINs, password-change notifications, and reminders all depend on it; with the `log` mailer they are written to the log instead of delivered |
| `LEGACY_SSO_CUTOFF_DATE` | Heuristic cutoff for the legacy-SSO audit flag (default `2026-09-20` if unset). Accounts created after this date with an unmarked Google link and no authorizer are listed by `php artisan auth:audit-legacy-users` |

### Google SSO (optional)

"Sign in with Google" is an **additional** auth method — password login, RBAC, email verification, and account suspension behave exactly the same for both.

1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials) create an **OAuth 2.0 Client ID** (Web application) with authoriser domain matching your `APP_URL`.
2. Add the exact redirect URI `https://yourdomain.tld/auth/google/callback` (must equal `GOOGLE_REDIRECT_URI`).
3. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` in `.env`, then `php artisan config:cache`.
4. Run `php artisan migrate` — creates `social_accounts` and makes `users.password` nullable.

Behaviour:

- An existing user who signs in with Google is **linked by email** (one `social_accounts` row), never duplicated — the password keeps working.
- **Google sign-in is authentication only, never registration.** The Google email must match a user a super admin already created at `/admin/users`; otherwise sign-in is refused with "Your email isn't authorized to use this system…" and audited as `SSO_REJECTED_UNAUTHORIZED`.
- Users created with auth method **Google** have no password; users with a password can link Google from `/profile → Sign-In Methods` (the Google email must match the account email).
- Sign-in is refused when the Google email is already linked to a *different* Google account, when the OAuth state is stale/invalid, when consent is cancelled, when Google hasn't verified the email, or when the account is suspended.
- With `GOOGLE_CLIENT_ID` empty the button is hidden and nothing else changes.

## User Onboarding

There is **no public registration** — every account is created by a super admin at
`/admin/users`, with one of three auth methods:

| # | Method | Admin action | What the user does |
|---|--------|--------------|--------------------|
| 1 | **Google SSO only** | Create user with auth method **Google** (no invite email is sent) | Opens `/login` → **Sign in with Google**; email must match the address the admin entered |
| 2 | **Invite link (password)** | Create user with auth method **Password** — an invite email is sent automatically (or use **Resend Invite**) | Opens the emailed `/invite/{token}` link and sets their own password, then signs in with email + password |
| 3 | **Both** | Create user with auth method **Both** — invite email sent; they can also use Google | Sets a password via the invite link and/or signs in with Google; may link Google later from `/profile` |

Notes:

- Admins can **never set a user's password** — passwords are chosen by the user
  (invite link, profile, or forgot-password).
- Invite links expire: **24 hours** (1 hour for super-admin invites), single use,
  and lock after 5 failed attempts. A locked/used/expired invite shows the
  "Set Password" page in an invalid state — the admin can revoke and resend.
- Google-only users can set a password later from
  `/profile → Sign-In Methods → Set a password`.

### Admin UI workflow (Add Staff Account)

1. Open **`/admin/users`** (super admin only).
2. Click **Add Staff Account**.
3. Enter name, email, role (and phone/title as needed).
4. Choose the **Authentication Method**: *Google only* / *Password (invite link)* / *Both*.
5. Save.
6. If **Password** or **Both** → the user gets an invite email → they set their own password
   (toast confirms "Invite sent to {email}"; if mail fails, use **Resend invite** on the user row).
7. If **Google** → no email is sent; the user signs in with Google (their Google email must match
   the address you entered).

The user list shows an **Auth** badge (Google / Password / Both) and a **Status** badge
(*Pending first login* until they first sign in, then *Active*, or *Suspended*), plus per-row
**Resend invite** (passwordless accounts) and **Revoke invites** (while an unused invite is valid).

### Password Management

All password changes go through `/profile` and follow the same rules:

| Flow | Who | Steps |
|---|---|---|
| **Change an existing password** | Every user with a password | Enter current + new password → `202` → **6-digit PIN emailed** (shows requester IP + device) → confirm within **10 minutes** → new password applied, all other sessions logged out, `PasswordChangedNotification` sent |
| **First-time set** (Google-only user, or invite redeemed) | Accounts with no password yet | Set a new password → applied immediately, no PIN (there is no existing credential to protect) |
| **Forgot password** | Anyone at `/forgot-password` | Emailed reset link (5 min, single use, 5/min per email+IP) → set new password |

Rate limits: **5 change requests / 10 min** and **10 PIN attempts / 10 min** per user —
a 10th wrong PIN locks the confirmation until the window resets. A pending change
stores the new hash in `pending_password_changes`, never on `users.password`, until
the PIN verifies. Mail not arriving? Check spam first; retrying issues a fresh PIN
and discards the old pending change. See [`SECURITY.md`](SECURITY.md) §4.

## First Accounts

No accounts are seeded. Create the first super admin:

```bash
php artisan admin:create
```

Everyone else is invited from `/admin/users` (see checklist step 7 below).

## Key Routes

- Public: `/`, `/lots`, `/map`, `/inquiry`, `/plans`, `/columbarium`, `/reserve`
- Auth: `/login` (+ password flows) and Google SSO `/auth/google` → `/auth/google/callback`
- Admin: `/admin/dashboard` (+ many others), gated by role
- Engineer: `/engineer/workspace`

## API

REST-style JSON under `/api`. See `routes/web.php`. RBAC enforced server-side via `role:` middleware:

- Public reads — plots, burials, pathfinding, ceremony-map, public inquiries
- Admin (auth) — contracts, payments, burials, permits, plans, niches, clients, feedback, notifications, audit, dashboard
- Super admin only — users, settings

## Deploying to Production

Full checkbox runbook: [`docs/DEPLOY_CHECKLIST.md`](docs/DEPLOY_CHECKLIST.md).
Hostinger shared hosting (SSH + MySQL + cron, CI deploy on push):
[`docs/HOSTINGER_DEPLOY.md`](docs/HOSTINGER_DEPLOY.md).
Summary checklist:

1. [ ] Backup the production database (the auth backfill migration writes to user rows).
2. [ ] Set env vars: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `LEGACY_SSO_CUTOFF_DATE`, `MAIL_*` (real SMTP), `SESSION_SECURE_COOKIE=true`.
3. [ ] Configure SMTP and send a test email to yourself — invites, PINs, and notifications depend on it.
4. [ ] Add the production redirect URI `https://yourdomain.tld/auth/google/callback` to the Google Cloud Console OAuth client (must match `GOOGLE_REDIRECT_URI` exactly).
5. [ ] `php artisan migrate --force` — runs all migrations (including the six 2026-09-26 auth migrations; the backfill is idempotent and logs counts to `storage/logs/laravel.log`).
6. [ ] `php artisan auth:audit-legacy-users` — review flagged accounts **manually**; do **not** pass `--suspend` until every row is verified.
7. [ ] Create the first admin with `php artisan admin:create`, then verify an admin can log in (Google and/or password).
8. [ ] Smoke-test the flows: invite (create test user → email → set password → log in), Google link from `/profile`, password change with PIN (any user), Secure Account.
9. [ ] Cron (absolute paths, every minute): `artisan schedule:run` + `artisan queue:work --stop-when-empty --max-time=50`.
10. [ ] HTTPS enabled; re-run `php artisan config:cache && php artisan route:cache && php artisan view:cache` after any `.env` change.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| **"Your email isn't authorized to use this system."** on Google sign-in | No user row exists for that Google email — the system never auto-creates accounts | Admin adds the user first at `/admin/users` (auth method **Google**), then retry |
| **User can't sign in with Google** (button missing or rejects) | `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` empty, or redirect URI mismatch, or suspended account | Check `.env` + `php artisan config:cache`; verify the redirect URI in Google Console matches `GOOGLE_REDIRECT_URI` exactly; check `/admin/audit` for `GOOGLE_LOGIN_REJECTED` reasons |
| **Invite email didn't arrive** | `MAIL_*` still on the `log` mailer, wrong SMTP credentials, or address typo | Check `MAIL_*` config and the mail log; in `/admin/users` use **Resend Invite** (revokes the old token and issues a fresh 24 h link) |
| **Forgot-password email never arrives** | `MAIL_MAILER` is set to `log` (local dev default) or SMTP misconfigured | Run `php artisan mail:test your@email.com`; if mailer is `log` the email is in `storage/logs/laravel.log` — set `MAIL_MAILER=smtp` in `.env` and `php artisan config:clear` |
| **"PIN didn't arrive"** on a password change | Mail not delivering, or the 10-minute PIN expired | Check the spam folder first; retry the password change — a new PIN is issued and the old pending change is discarded |
| **Invite page says invalid/expired/locked** | Token used, older than its expiry (24 h / 1 h), or 5 failed attempts | Admin: **Revoke Invites** then **Resend Invite** for that user |

## Notes

- A single Express/TypeScript precursor existed; it is preserved on the `express-legacy` git tag.
- Run scheduled jobs (`SendBurialReminders`, `SendInstallmentReminders`) via `php artisan schedule:work`.