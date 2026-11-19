# Account Creation & Authentication Security Audit

_Generated: 25 September 2026_
_System: himlayan-cemetery-management_
_Auditor: OpenCode AI_

> **⚠️ Status update — 26 September 2026.** This report is retained as the
> original audit record, but **Paths 1 and 2 below no longer exist**: public
> `/register` and Google SSO auto-provisioning were removed in the invite-only
> auth hardening, and several other findings are fixed. Do not act on the
> "OPEN"/"CRITICAL" labels below without checking the
> [Resolution Status](#-resolution-status-updated-26-september-2026) table first.
> Post-remediation posture: **8.5/10** (score tracked in `DEPLOYMENT_READINESS.md`).
> Operational security reference: [`SECURITY.md`](SECURITY.md).

## 🎯 Executive Summary

Accounts in this system are created through **four live paths**: a public `/register`
password sign-up, the newly added Google OAuth callback that auto-provisions users, the
super-admin panel (`POST /api/users`), and the seeders (which ship the published password
`Admin@123` for `admin@himlayan.gov.ph` plus two staff accounts). The two **self-service
paths assign no role explicitly, so new users inherit the database default of `cemetery_admin`** —
and with the seeded feature flags, `cemetery_admin` unlocks the entire operational surface (clients,
contracts, payments, burials, inquiries, map editing, and even the audit log). The single
biggest risk today is that **any person on Earth with a Gmail account — or even no Google
account at all, via `/register` — can grant themselves a fully active `cemetery_admin` account with
no allowlist, no approval, and no enforced email verification.** A secondary existential
risk sits in `deploy/entrypoint.sh:94`, which runs `migrate:fresh` (database wipe) plus a
reseed of the known admin password on every container start.

> **Current runtime note:** the Google button is hidden right now only because
> `GOOGLE_CLIENT_ID` is empty in `.env` — that is an accidental control, not a security
> design. One `GOOGLE_CLIENT_ID` paste re-opens Path 2 for the whole world.

## 🔑 How Accounts Are Created Today

### Path 1: Public Password Registration — **OPEN**

- **Routes:** `GET /register`, `POST /register` — `routes/auth.php:16-19`, inside the
  `guest` middleware group. **No feature flag, no rate limit, no CAPTCHA, no allowlist.**
- **Controller:** `app/Http/Controllers/Auth/RegisteredUserController.php`
  - validation at **:34-38** — `name`, `email` (unique, lowercased), `password` (confirmed,
    `Rules\Password::defaults()` → min 8)
  - `User::create(...)` at **:40-44** — sends only `name`, `email`, `password`
  - `event(new Registered($user))` at **:46** — **no listener exists**, so no
    verification email, no welcome mail, no notification is ever dispatched
  - `Auth::login($user)` at **:48** — logged in immediately, then redirected to the
    role-aware `/dashboard`
- **Conditions to trigger:** any unauthenticated visitor with a valid email format.
- **Default role:** **`cemetery_admin`** — no `role` value is passed, so the column default applies
  (`database/migrations/0001_01_01_000000_create_users_table.php:16`
  → `enum('role', ['super_admin','cemetery_admin','engineer'])->default('cemetery_admin')`).
- **`is_active`:** column default `true` (same migration, :17) → **active instantly**.
- **Email verification:** **NO (not enforced).** See weakness #3 — the `verified`
  middleware is a no-op for this model.
- **Discovery:** not linked from the login page or public nav (only `Register.tsx:20`
  links to itself), but the URL is public and trivially guessable.

### Path 2: Google OAuth Sign-In — **AUTO-PROVISIONING**

- **Routes:** `GET /auth/google` (`routes/auth.php:32`), `GET /auth/google/callback`
  (`routes/auth.php:34-35`) — both `guest` middleware, **no throttle**.
- **Controller:** `app/Http/Controllers/Auth/GoogleAuthController.php`
  - `callback()` at **:44** — validates OAuth `state` (Socialite session check), handles
    `?error=` (cancel), rejects suspended accounts at **:87**
  - `resolveUser()` at **:112** — lookup order: `social_accounts.provider_id` →
    `users.email` (case-insensitive, links existing account) → **provision new user**
  - `provisionUser()` at **:157-180** — creates the `users` row **with no password** and
    a `social_accounts` row; fires `Registered` (again, no listener)
  - `email_verified_at` set at **:165** only if Google's `email_verified` claim is true;
    back-fills existing users at **:94-96**
- **Conditions:** a Google account with any email address (Gmail, Google Workspace,
  school accounts — all pass). **No domain check, no invitation, no admin approval, no
  provisioned-account audit log entry.**
- **Default role:** **`cemetery_admin`** (same column default; the in-memory model is refreshed at
  :170 so the default is picked up).
- **Email verification:** auto-set when Google asserts `email_verified=true`
  (effectively always for Google accounts) — but again not enforced anywhere.
- **Suspended users:** blocked at `GoogleAuthController.php:87` ✓.

### Path 3: Super-Admin Panel Creation — **CONTROLLED (with a password footgun)**

- **Routes:** `POST /api/users`, `PUT`, `DELETE`, `POST .../suspend`, `.../reactivate`
  — `routes/web.php:221-228`, all gated `role:super_admin` inside the `auth` group.
- **Controller:** `app/Http/Controllers/Api/UserController.php`
  - `store()` at **:39-68** — role validated `in:super_admin,cemetery_admin,engineer` (:46),
    password optional
  - **:57 — `'password' => Hash::make($data['password'] ?? 'Admin@123')`** → an admin
    who leaves the password blank creates an account with the well-known demo password
  - `is_active` defaults `true` (:62)
  - Audit: `CREATE_USER`/`UPDATE_USER`/`DELETE_USER` logged (:65, :119, :138),
    `SUSPEND_USER` logged as **high** risk (:168) ✓
- **Guardrails present:** cannot delete yourself (:132), cannot suspend yourself (:157),
  cannot suspend a `super_admin` (:161).
- **Email verification:** not required (admin-created accounts are trusted).

### Path 4: Seeders — **KNOWN CREDENTIALS**

- `database/seeders/UserSeeder.php:14-32` — three accounts via `updateOrCreate`:
  | ID | Email | Role | Password | Verified |
  |----|-------|------|----------|----------|
  | `usr-1` | `admin@himlayan.gov.ph` | `super_admin` | `Admin@123` (:25) | yes (:32) |
  | … | `jameson@example.com` | `engineer` | `Admin@123` | no |
  | … | `jose@example.com` | `cemetery_admin` | `Admin@123` | no |
- `database/seeders/DatabaseSeeder.php:16-22` calls `UserSeeder` first, then
  `SettingSeeder` (which turns **on every `role.cemetery_admin.*` module** — see Roles section).
- **Deployment multiplier:** `deploy/entrypoint.sh:94` runs
  `php artisan migrate:fresh --force` on **every container start**, and **:97
  unconditionally reseeds `UserSeeder`** — a restart = full wipe + fresh `Admin@123`
  admin account.

### Path 5: Artisan / Tinker / Direct SQL — **OPERATIONAL, UNGUARDED**

- Console commands only **read** users (notification recipients, e.g.
  `app/Console/Commands/SendInstallmentReminders.php:26`) — **no command creates users**.
- `php artisan tinker`, manual SQL, or phpMyAdmin on Hostinger can create/modify users
  with no logging, no approval, and no trace outside the DB. Normal but worth noting:
  this bypasses every application control above.

### Not an account-creation path (verified)

- ~~`Api/InviteController` + `cemetery_collaborators`~~ — **removed.** The cemetery
  collaboration invite system is gone; it bound an **already authenticated** user to
  a cemetery record and never inserted into `users`.

## 👥 Roles & Permissions

The role enum has exactly **three** values (`super_admin`, `cemetery_admin`, `engineer`) — there is
no generic `admin` or `staff` role despite older docs mentioning them.

| Role | How Assigned | What They Can Access |
|------|--------------|----------------------|
| `super_admin` | Seeder (`usr-1`); admin panel (`in:super_admin,cemetery_admin,engineer`) | Everything. Bypasses all feature flags (`FeatureService::roleCan()` at `app/Services/FeatureService.php:147-149`). `/admin/*` pages: users CRUD, settings, feature control panel, audit log (`routes/web.php:113-126`); API: `/api/users*`, `/api/settings*`, `/api/features*` (`routes/web.php:221-238`) |
| `cemetery_admin` | **DB default for every self-created account**; admin panel | `/cemetery-admin/*` pages (`routes/web.php:129-161`) + API gated by `feature_for_role:*`. **All `role.cemetery_admin.*` flags default ON** (`SettingSeeder`): `audit`, `burials`, `contracts`, `dashboard`, `inquiries`, `map`, `map_editor`, `ordinance`, `pathways`, `payments`, `plots`, `records`, `reports` → can create/modify clients, contracts, payments, burials, inquiries, **edit the cemetery map**, and **read the audit log** (`GET /api/audit`, `routes/web.php:218`) |
| `engineer` | Admin panel | `/engineer/*` workspace (`routes/web.php:164-168`, `role:engineer,silent`) — GIS map editing tools |

- **Enforcement:** `app/Http/Middleware/EnsureUserRole.php:18-45` — server-side;
  mismatch → **403 + `ACCESS_DENIED` high-risk activity log entry** (:29). A second
  layer, `EnsureFeatureForRole`, gates each API module and also logs denials.
- **A brand-new Google (or `/register`) user lands as `cemetery_admin`** → after login is redirected
  to `/cemetery-admin/dashboard` and can immediately use every `role.cemetery_admin.*` module listed above.
  They **cannot** reach `/admin/*` or user management (`role:super_admin` at
  `routes/web.php:113`).
- **Roles are never auto-assigned above `cemetery_admin`** on any self-service path, and
  `ProfileController::update` (`app/Http/Controllers/Api/ProfileController.php:33-46`)
  validates a field allowlist that **does not include `role`** → no self-privilege
  escalation via profile updates.

## 🛡️ Authentication Guards

- **`is_active` boolean** (`0001_..._create_users_table.php:17`, default `true`; only an
  explicit `false` suspends — legacy `NULL` = active).
  Checked in **three places**:
  1. Password login — `app/Http/Requests/Auth/LoginRequest.php:57-63` (attempt allowed,
     then immediately logged out + friendly error);
  2. Google login — `GoogleAuthController.php:87` (refuses to create a session);
  3. **Every request** — `EnsureUserIsActive` appended to the whole `web` stack
     (`bootstrap/app.php:17`): logs out open sessions, invalidates them, redirects to
     `/login` with the suspension message.
- **Suspend flow:** admin panel only (`UserController::suspend/reactivate:149-188`),
  cannot suspend self or `super_admin`, writes a **high-risk** log entry. Reactivation is
  immediate. *Gap: suspend does not revoke the current session instantly — it is caught
  on the victim's next request.*
- **IP restriction:** none. **Domain restriction:** none. **Device restriction:** none.
  `trustProxies(at: '*')` (`bootstrap/app.php:25`) means `$request->ip()` honours a
  client-supplied `X-Forwarded-For` — see weakness #8.

## ✅ What's Already Secure

- **Server-side RBAC** with dual layers (`role:` + `feature_for_role:`), denials logged
  as high-risk events (`EnsureUserRole.php:29`, `EnsureFeatureForRole.php:17`).
- **Password brute-force throttling:** 5 attempts per `email|ip`, lockout with cool-down
  (`LoginRequest.php:75-89`); password-reset link throttled 60 s/email
  (`config/auth.php:100`); email-verification routes `signed` + `throttle:6,1`
  (`routes/auth.php:49-52`).
- **Session fixation protected:** Laravel's `SessionGuard` migrates the session ID on
  every login, plus explicit `session()->regenerate()` in
  `AuthenticatedSessionController.php:34` and `GoogleAuthController.php:101`.
- **CSRF on all `web` + `/api` mutations** (framework `VerifyCsrfToken`; the testing-only
  bypass at `bootstrap/app.php:21-23` uses `env()` and therefore becomes inert — in the
  secure direction — once config is cached).
- **OAuth `state` parameter enforced** (Socialite session state, `InvalidStateException`
  handled) → no CSRF login-forgery on the callback.
- **No self-service privilege escalation:** `role` never mass-assignable from profile;
  admin API validates `in:super_admin,cemetery_admin,engineer`; suspension cannot target
  `super_admin` or yourself.
- **Credential hygiene basics:** `password`/`remember_token` hidden from JSON via
  `#[Hidden]` (`User.php:15`), bcrypt via `hashed` cast, `BCRYPT_ROUNDS=12`,
  `.env` gitignored and no secrets committed.
- **Admin user CRUD fully audited** (`CREATE/UPDATE/DELETE/SUSPEND/REACTIVATE_USER`
  with actor context, `UserController.php:65-185`).
- **Suspended Google users blocked** (`GoogleAuthController.php:87`) — parity with the
  password path.

## 🚨 Security Weaknesses

| # | Weakness | Severity | Exploit Scenario | Business Impact |
|---|----------|----------|------------------|-----------------|
| 1 | **Open Google SSO auto-provisioning** — any Google account becomes an active `cemetery_admin` user (`GoogleAuthController.php:157`) | **CRITICAL** | Attacker clicks "Sign in with Google" with `attacker@gmail.com` → instantly `cemetery_admin` | Full Cemetery Admin surface: client/contract/payment/burial PII, create & mutate financial records, edit the cemetery map, read audit logs |
| 2 | **Public `/register` is open** and grants the same `cemetery_admin` powers with zero friction (`routes/auth.php:16-19`) | **CRITICAL** | `POST /register` with any email + 8-char password → logged straight into `/cemetery-admin/dashboard` | Same as #1, no Google account needed; also scriptable for bulk account/DB pollution |
| 3 | **Email verification is never enforced** — `App\Models\User` does **not** implement `MustVerifyEmail` (interface commented out at `User.php:5`), so the `verified` middleware on every guarded route passes unconditionally (`EnsureEmailIsVerified` only blocks `MustVerifyEmail` instances) | **HIGH** | Register/SSO with someone else's address (e.g. `director@himlayan.gov.ph`); the UI then displays an official-looking email in dashboards/audit rows | Impersonation inside the system, poisoned audit trails, false attribution of actions |
| 4 | **Known default passwords** — seeder ships `Admin@123` (`UserSeeder.php:25`, published in README/DEPLOYMENT docs) and admin-created blank passwords silently default to `Admin@123` (`UserController.php:57`) | **HIGH** | If prod credentials were never rotated: log in as `admin@himlayan.gov.ph` → full `super_admin` (users, settings, feature flags) | Total system compromise; per DEPLOYMENT_READINESS, rotation is unverified |
| 5 | **`deploy/entrypoint.sh:94` runs `migrate:fresh --force` on every container start** + unconditional `UserSeeder` at **:97** | **HIGH** | Any container/VPS restart wipes production data and reinstalls the known-password admin | Catastrophic data loss **and** re-exposure of default credentials — this is a data-integrity issue with an account-security payoff |
| 6 | **No email-domain allowlist** on either self-service path (no `@himlayan.gov.ph` / Workspace check) | **HIGH** | Any external domain (`@gmail.com`, disposable-mail providers) provisions accounts | Unauthorized third parties inside a government cemetery-management system |
| 7 | **No approval / invite workflow** — accounts are `is_active=true` the moment they are created (migration `:17`) | **HIGH** | There is no moment at which an admin could notice and reject a new account | No human gate before unauthorized access; GDPR/privacy exposure of client PII |
| 8 | **Spoofable client IP weakens lockouts** — `trustProxies(at: '*')` (`bootstrap/app.php:25`) with no actual proxy lets a client set `X-Forwarded-For`; the 5-attempt throttle key is `email|ip` (`LoginRequest.php:96`) | **MEDIUM** | Rotate `X-Forwarded-For` per request to get unlimited password guesses against one account | Targeted brute-force of weak staff passwords; forged IPs in any log that records `$request->ip()` |
| 9 | **No MFA anywhere** — not for `super_admin`, not for anyone | **MEDIUM** | Phished or guessed password = full session; no second factor on user/setting/feature-flag management | A single credential loss yields admin control |
| 10 | **Auth events are invisible to the audit log** — no `ActivityLog::record` for login success, login failure, logout, registration, or Google provisioning (verified: zero matches in `LoginRequest`, `AuthenticatedSessionController`, `GoogleAuthController`) | **MEDIUM** | After an incident you cannot answer "who logged in, when, from where, or which account was created by SSO" | Failed incident response / forensics; only admin CRUD and RBAC denials are traced |
| 11 | **Unthrottled self-service endpoints** — no rate limit/CAPTCHA on `POST /register` or `/auth/google/callback` | **MEDIUM** | Script tens of thousands of registrations → DB bloat, activity-log flooding (log is capped at 500 rows, see #14) | Availability + evidence destruction |
| 12 | **Self-service email change with no re-verification** (`ProfileController.php:37-58` accepts any unique email) | **MEDIUM** | Authenticated user rebinds their address to an attacker-controlled mailbox, then uses password reset; also masks their identity in audit descriptions keyed on email | Persistent post-compromise access; misattribution in logs |
| 13 | **No IP / device / geo restriction on the admin panel**, and no MFA+IP combo | **MEDIUM** | Stolen super-admin session from any country/device reaches `/admin/users`, `/admin/settings` | Full administrative takeover is only gated by one password |
| 14 | **Audit log self-destructs at 500 rows** (`ActivityLog::MAX_RECORDS`, `ActivityLog.php:36,63-69`) | **LOW** | Generate 500 events (easy via #1/#11) to push out the evidence of earlier actions | Short forensic window; non-compliant as an audit trail for gov data |
| 15 | **Session hardening gaps** — `SESSION_SECURE_COOKIE` never set, `SESSION_ENCRYPT=false` | **LOW** | Cookie can travel over plain HTTP on a misconfigured host | Session hijack over unencrypted transport |
| 16 | **Unauthenticated PII endpoints** — `/api/deceased-records`, `/api/burials`, `/api/plots*` are public (`routes/web.php:184-190`) | **LOW / by design** | Scrape deceased-records and burial data without any account | Privacy exposure of names/dates — evaluate against the Data Privacy Act; not account creation, but it lowers the value of having accounts at all |
| 17 | Google-only accounts cannot set a password via profile (`ProfileController.php:46` requires `current_password`) | **INFO** | Availability quirk, not a vulnerability | User lockout from password flows unless an admin resets it |

## ✅ Resolution Status (updated 26 September 2026)

Status of every finding after the invite-only auth hardening (Steps 1–10). "Verified"
means the cited code was re-read on 26 September 2026.

| # | Severity | Status | Evidence / notes |
|---|----------|--------|------------------|
| 1 | CRITICAL | ✅ **RESOLVED** | Google sign-in is authentication only: `GoogleAuthController::resolveExistingUser()` (`app/Http/Controllers/Auth/GoogleAuthController.php:345-416`) never creates a user; unknown emails are rejected with `SSO_REJECTED_UNAUTHORIZED` (`:368-375`). Covered by `tests/Feature/Auth/GoogleAuthenticationTest.php` (`test_google_callback_rejects_unknown_email_creates_no_user`). |
| 2 | CRITICAL | ✅ **RESOLVED** | `/register` removed — see the note at `routes/auth.php:15-17`; no `Register.tsx` exists; `tests/Feature/Auth/RegistrationTest.php` updated to assert the routes are gone. |
| 3 | HIGH | ⚠️ **OPEN** | `User` still does not implement `MustVerifyEmail` (`app/Models/User.php:5` is commented out) — the `verified` middleware passes unconditionally. Not enforced at login. |
| 4 | HIGH | ✅ **RESOLVED** | `UserController::store()` hardcodes `'password' => null` (`:69`) and `update()` rejects any password payload ("Password changes must be done by the user in their profile.", `:129-133`). `UserSeeder` self-gates to an empty database and requires an explicit password (`database/seeders/UserSeeder.php:17-23, resolvePassword()`); in production the entrypoint demands `SEED_USER_PASSWORD` (`deploy/entrypoint.sh:63,113-116`). Passwords are only written via invite redemption, profile change, or forgot-password reset. |
| 5 | HIGH | ✅ **RESOLVED** | `deploy/entrypoint.sh:109-111` runs `php artisan migrate --force` with an explicit "NEVER `migrate:fresh` here" comment; seeding is empty-DB-only (`:113-116`). *(The original report's claim that the file still wipes the DB is now false.)* |
| 6 | HIGH | ✅ **RESOLVED (by model change)** | No `@himlayan.gov.ph` domain allowlist was added, but the exploit — arbitrary external domains provisioning accounts — is dead: accounts exist only when a super admin creates them (`POST /api/users`, `role:super_admin`, `routes/web.php:253`). An external address can appear only if an admin adds it. |
| 7 | HIGH | ✅ **RESOLVED** | Full invite workflow: admin pre-authorizes (`USER_PRE_AUTHORIZED`) → emailed `/invite/{token}` (24 h, 1 h for super admins; single use; hard lock after 5 failed attempts — `UserInviteController::MAX_ATTEMPTS`, `:25`) → user sets their own password (`PASSWORD_SET_FROM_INVITE`). |
| 8 | MEDIUM | ⚠️ **PARTIAL** | `bootstrap/app.php` no longer hardcodes `trustProxies('*')`. Proxy trust is config-driven: `TRUSTED_PROXIES` env → `config/app.php:69` → `AppServiceProvider::configureTrustedProxies()` (`:45-56`). Render deliberately sets `TRUSTED_PROXIES="*"`. Spoofable-IP lockouts return only if someone sets the value carelessly on a non-proxy host. |
| 9 | MEDIUM | ⚠️ **OPEN** | No MFA at login. The email confirmation PIN (`UserPasswordController`, 6-digit / 10-min, all users) guards password *changes* only — see `SECURITY.md` §4. |
| 10 | MEDIUM | ✅ **RESOLVED** | Auth events are logged: `LOGIN_SUCCESS`/`LOGIN_FAILED` (`LoginRequest.php:55,73,99,129`), `LOGOUT` (`AuthenticatedSessionController.php:59`), `GOOGLE_LOGIN_SUCCESS`, `GOOGLE_LOGIN_REJECTED`, `SSO_REJECTED_UNAUTHORIZED`, `GOOGLE_LOGIN_INACTIVE_USER`, `GOOGLE_ACCOUNT_LINKED/UNLINKED` (`GoogleAuthController.php`), plus `USER_PRE_AUTHORIZED`, `PASSWORD_*`, `ACCOUNT_SECURED`, `ACCOUNT_SUSPENDED/DELETED/…`. |
| 11 | MEDIUM | ✅ **RESOLVED** | The unthrottled `/register` endpoint no longer exists, and every Google route carries `throttle:google-auth` (10/min/IP); login 5/min/email+IP; password-reset 5/min/email+IP (`app/Providers/AppServiceProvider.php:66-87`, `routes/auth.php`, `routes/web.php:392-396`). |
| 12 | MEDIUM | ⚠️ **PARTIAL** | `ProfileController::update` clears `email_verified_at` when the email changes (`:67-68`), but because finding #3 (no `MustVerifyEmail`) is open, re-verification is never *enforced*. |
| 13 | MEDIUM | ⚠️ **OPEN** | No IP allowlist / geo restriction on `/admin/*`. |
| 14 | LOW | ✅ **RESOLVED** | The 500-row cap is gone: `ActivityLog::MAX_RECORDS` no longer exists; entries are "kept permanently — security evidence must never be silently pruned" (`app/Models/ActivityLog.php` docblock on `record()`). |
| 15 | LOW | ⚠️ **PARTIAL** | `SESSION_SECURE_COOKIE` is now **documented** in `.env.example` (commented example + HTTPS note) but not enabled by default — production must set `SESSION_SECURE_COOKIE=true` (see `docs/DEPLOY_CHECKLIST.md`). |
| 16 | LOW / by design | ⚠️ **OPEN (by design)** | Public map/lot/burial reads remain unauthenticated — a product decision, flagged for Data Privacy Act review. |
| 17 | INFO | ✅ **RESOLVED** | Google-only users can set a password from `/profile → Sign-In Methods → Set a password` (no current-password required when none exists): `resources/js/Pages/Profile/Partials/UpdatePasswordForm.tsx` (`hasPassword` prop), `SignInMethods.tsx`. |

**Summary:** 10 of 17 resolved, 3 partial, 4 open (of which #16 is by design).
Remaining material gaps: **#3 (email verification not enforced)**, **#9 (no login MFA)**,
**#13 (no admin IP allowlist)**.

## 🔒 Recommended Hardening Options

### Tier 1 — Minimum Viable Lockdown (≈ half a day)

1. **Google Workspace domain restriction** — in `GoogleAuthController::resolveUser()`
   (~:129), reject emails not ending in `@himlayan.gov.ph` (config-driven list).
   *Protects against:* #1, #6. *Effort:* **Low**. *Trade-offs:* staff with personal
   Gmail must use their gov address; error message tells them which domain is allowed.
2. **Close or flag-gate `/register`** — remove `routes/auth.php:16-19` or wrap in a
   `feature:self_registration` flag defaulting to off. *Protects against:* #2, #11.
   *Effort:* **Low**. *Trade-offs:* new users are then created only by an admin (fine —
   the admin panel already exists).
3. **Fix the `Admin@123` footgun** — make `password` required in
   `UserController::store()` (:47, :57) and force-rotate all seeded passwords on first
   production login. *Protects against:* #4. *Effort:* **Low**. *Trade-offs:* admin must
   type a password when creating users.
4. **Stop the wipe** — `deploy/entrypoint.sh:94` → `migrate --force`, and wrap :97 in an
   empty-DB guard. *Protects against:* #5. *Effort:* **Low**. *Trade-offs:* none.

### Tier 2 — Recommended (≈ 1–2 days)

1. **Domain allowlist for BOTH paths** + **admin approval**: provision Google users with
   `is_active = false` (`GoogleAuthController::provisionUser():157`) and surface a
   pending-requests queue in `Admin/UsersPage`; reuse the existing
   `UserController::reactivate` (:174) as the approve action. *Protects against:* #1, #6,
   #7. *Effort:* **Medium**. *Trade-offs:* first sign-in needs admin click-through.
2. **Enforce email verification** — uncomment `MustVerifyEmail` on `User.php:5`, add a
   `Registered` event listener that sends the verification notice, and decide policy for
   the unverified backlog. *Protects against:* #3. *Effort:* **Medium**. *Trade-offs:*
   every existing account must verify once; breaks tests that assume instant access.
3. **Audit every auth event** — `ActivityLog::record('LOGIN_SUCCESS'/'LOGIN_FAILED'/
   'ACCOUNT_CREATED'/'SSO_PROVISIONED', ...)` in `LoginRequest::authenticate()`,
   `AuthenticatedSessionController`, and `GoogleAuthController::callback()`.
   *Protects against:* #10. *Effort:* **Low**. *Trade-offs:* log volume (raise the 500
   cap in `ActivityLog.php:36`).
4. **Fix proxy trust** — `bootstrap/app.php:25` → trust only the real proxy IPs (or
   unset on shared hosting). *Protects against:* #8. *Effort:* **Low**. *Trade-offs:*
   must be re-tuned per environment.
5. **Throttle self-service routes** — `throttle:6,1` on `POST /register`, and CAPTCHA if
   registration stays open. *Protects against:* #11. *Effort:* **Low**.

### Tier 3 — Enterprise-Grade (≈ 1–2 weeks)

1. **Google Workspace-only SSO** (disable public Gmail): domain check + Google Admin
   console `hd` claim validation; optionally restrict the OAuth consent screen to the
   Workspace org. *Protects against:* #1, #6 at the identity-provider layer.
   *Effort:* **Medium**. *Trade-offs:* consultants/vendors need invited Workspace
   accounts or a separate break-glass path.
2. **MFA for `super_admin`** (TOTP via Fortify/2FA package, or Google Workspace
   step-up). *Protects against:* #9, #13. *Effort:* **Medium–High**. *Trade-offs:*
   enrolment friction; need backup codes.
3. **Invite-only provisioning** — signed, expiring invite links issuing accounts
   with a pre-set role (the `user_invites` flow already does this). *Protects against:* #7.
   *Effort:* **Medium**.
4. **Audit-log shipping** — export `activity_logs` off-box (DB + file/SIEM) and remove
   the 500-row cap. *Protects against:* #14. *Effort:* **Medium**.

### Tier 4 — Defense in Depth (ongoing)

1. **IP allowlist for `/admin/*`** (middleware + allowlisted CIDRs) — *Effort:* Low;
   trade-off: VPN needed for remote admins.
2. **Device/session management** — force logout-all on password change/role change,
   immediate session revocation on suspend (today it waits for the next request),
   `SESSION_SECURE_COOKIE=true`, `SESSION_ENCRYPT=true` — *Effort:* Low.
3. **Anomaly alerts** — notify on N failed logins, new SSO provisioning, or role change
   (wire into the existing `UserNotification` mechanism) — *Effort:* Medium.
4. **Penetration pass + dependency audit** — `composer audit` currently reports 10
   advisories against 1 package (from the Socialite install output) — review and upgrade.
   *Effort:* Low.

## 📋 Proposed Roadmap

1. **Patch `deploy/entrypoint.sh:94-97`** — `migrate --force` + seed-on-empty-only
   (stops wipes and reseeding `Admin@123`).
2. **Kill the default-password backdoors** — `UserController.php:47,57` require a
   password; rotate `UserSeeder.php:25` credentials in every environment.
3. **Restrict Google SSO to an allowlisted domain** —
   `GoogleAuthController.php:resolveUser():112` + new `GOOGLE_ALLOWED_DOMAINS` in
   `config/services.php`/`.env.example`.
4. **Make new SSO users pending** — `GoogleAuthController.php:provisionUser():157`
   (`is_active = false`) + approval UI in `resources/js/Pages/Admin/UsersPage.tsx`
   backed by `UserController::reactivate`.
5. **Close or flag-gate `/register`** — `routes/auth.php:16-19` (feature flag default
   off) or delete.
6. **Enforce email verification** — `app/Models/User.php:5` (uncomment `MustVerifyEmail`)
   + a `Registered` listener in `app/Providers/`.
7. **Log auth events** — `LoginRequest.php:41-66`,
   `AuthenticatedSessionController.php:30-47`, `GoogleAuthController.php:44-104`;
   raise `ActivityLog::MAX_RECORDS` (`app/Models/ActivityLog.php:36`).
8. **Repair proxy trust** — `bootstrap/app.php:25`.
9. **Throttle** `POST /register` and `/auth/google` — `routes/auth.php`.
10. **MFA for `super_admin`** + session revocation on suspend —
    `EnsureUserIsActive.php` / `UserController::suspend`.
11. **Remove the 500-row audit cap / export off-box** — `app/Models/ActivityLog.php`.
12. **Harden session env** — `SESSION_SECURE_COOKIE=true`, `SESSION_ENCRYPT=true` in
    `.env.example` + deployment docs.

## ❓ Questions For The Owner

1. **Should ANY Gmail account be able to sign up, or only `@himlayan.gov.ph` (and
   sub-domains)?** Do any partner agencies (municipality, funeral homes) need accounts?
2. **Should new accounts require admin approval before activation**, or is an
   allowlisted domain alone sufficient?
3. **Should roles ever be auto-assigned?** Today every self-service account silently
   becomes `cemetery_admin` with full contracts/payments/map powers — should self-service users get
   a new read-only role instead?
4. **Is public password registration still desired at all**, or should `/register` be
   removed and accounts be admin-created/invite-only?
5. **Were the seeded credentials (`Admin@123`, `jameson@`, `jose@`) ever rotated in
   production?** If unsure, treat #4 as confirmed-incident and rotate now.
6. **Is `deploy/entrypoint.sh` used for the production deploy?** If yes, #5 (database
   wipe on restart) must be fixed before anything else.
7. **Any regulatory/compliance requirements?** — the Data Privacy Act (RA 10173) and
   government records rules likely apply to client/deceased PII; would a 1-year audit
   trail (vs. today's 500 events) be required?
8. **MFA appetite for admins** — is TOTP acceptable to the super-admin users, or should
   it be Google Workspace enforcement instead?
