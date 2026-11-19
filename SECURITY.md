# Security — Authentication & Account Model

_Reference for future maintainers. Original findings and their evidence live in
`ACCOUNT_SECURITY_AUDIT.md`; deploy-time controls live in `docs/DEPLOY_CHECKLIST.md`.
All file/line references verified against the codebase on 26 September 2026._

---

## 1. Why auto-provisioning was removed

The original Google OAuth integration **auto-provisioned** any Google account as an
active `cemetery_admin` user on first sign-in, and a public `POST /register` granted the same
powers. Both are documented as CRITICAL findings #1 and #2 in
`ACCOUNT_SECURITY_AUDIT.md` — any person with a Gmail address could grant themselves
the full Cemetery Admin surface (client/contract/payment/burial PII, financial records, audit logs).

Both paths are gone:

- **Google sign-in is authentication only, never registration.**
  `GoogleAuthController::resolveExistingUser()` (`app/Http/Controllers/Auth/GoogleAuthController.php:345-416`)
  looks up an **existing** user by Google identity or verified email. No match →
  rejection with `SSO_REJECTED_UNAUTHORIZED` (logged `medium` risk, `:368-375`),
  never a created row. The code comment at `:366` marks the removed block.
- **Public self-registration is removed.** `routes/auth.php:15-17` carries the
  explicit note; there is no `/register` route and no `Register.tsx` page.

Google email matching is trustworthy only because the controller requires Google's
`email_verified` claim (`GoogleAuthController.php:126-139`) — an unverified Google
identity is rejected.

## 2. How the pre-authorized account model works

Every account is created by a **super admin** before it can be used:

1. **Admin creates the user** — `POST /api/users` (`UserController::store`,
   `routes/web.php:253`, `role:super_admin`). The request carries an
   `auth_method` of `google`, `password`, or `both` and **never a password**
   (`UserController.php:69`: `'password' => null`). The row starts with
   `is_active = true` only through this controlled path, and `password` users get
   `must_set_password = true` (`UserController.php:76`).
2. **Password users receive an invite link** — `POST /api/users/{user}/send-invite`
   (`UserController.php:251-271`) emails `/invite/{token}`; token expires in **24 h**
   (1 h for super-admin invites, `UserController.php:320`). The invite is single-use,
   and **5 failed token attempts lock it permanently**
   (`UserInviteController::MAX_ATTEMPTS = 5`, `app/Http/Controllers/Auth/UserInviteController.php:25`,
   `INVITE_LOCKED` logged `high`).
   Redeeming it sets the password, clears `must_set_password`, stamps
   `password_changed_at` (`UserInviteController.php:84-90`) and logs
   `PASSWORD_SET_FROM_INVITE` (`:99`).
3. **Google-only users need no invite** — the admin pre-authorizes the email; the
   person then signs in with Google and the email match lands on the pre-created row.
   First sign-in records a `social_accounts` row with `google_self_linked = false`
   (`GoogleAuthController.php:393-408`).

RBAC is enforced server-side by the `role:` middleware
(`app/Http/Middleware/EnsureUserRole.php`), and suspended accounts are logged out on
their next request by `EnsureUserIsActive`
(`app/Http/Middleware/EnsureUserIsActive.php:21-31`).

## 3. Why an admin can never set a user's password

`UserController::update()` rejects any payload containing `password` with
**"Password changes must be done by the user in their profile."** (`UserController.php:129-133`),
and `store()` hardcodes `'password' => null` (`:69`). Rationale:

- A shared/known-by-admin password destroys accountability — the audit trail cannot
  distinguish the admin from the user.
- It removes the historical `Admin@123` default-password footgun (finding #4) at the
  API level: there is no server path that can write a chosen password on someone
  else's behalf.
- Passwords are only ever set by: the account owner (profile), the invitee
  (invite link), or the account owner (forgot-password reset).

If a user has forgotten their password, the admin's tools are **Resend Invite**
(`sendInvite` — refuses if the user already has one, `UserController.php:262-264`),
**Revoke Invites** (`UserController.php:292`), or the user's own
`/forgot-password` flow.

> **Email delivery is critical** — with `MAIL_MAILER=log` (the local default)
> the reset link is written to `storage/logs/laravel.log` and never delivered.
> Production must use a real transactional provider (Resend, Mailgun, Postmark,
> or SMTP). Test at any time with `php artisan mail:test you@example.com`.

## 4. Why password changes require an email PIN (all users)

Any active password **change** — for every user, not just super admins — is a
two-step flow (`app/Http/Controllers/Api/UserPasswordController.php`). A stolen
session cookie alone can no longer change a password without mailbox access:

1. `PATCH /profile/password` validates the current password, then **stores the
   new password hash in `pending_password_changes`** instead of applying it,
   emails a **6-digit PIN** (`:47`), expires it in **10 minutes** (`:54`), logs
   `PASSWORD_CHANGE_PENDING` (`:64`) and returns `202 {requires_confirmation:true}`.
2. `POST /profile/password/confirm` requires `digits:6` (`:113`); expired
   (`:128-131`) and invalid (`:134-135`) PINs return 422. On success it applies
   the password, stamps `password_changed_at`, deletes the pending row,
   **logs out every other session** (`:145-149`), logs `PASSWORD_CHANGED_CONFIRMED`
   (`:156`) and emails a `PasswordChangedNotification` containing a signed
   "Secure Account" link.

Exceptions and guards:

- **First-time set skips the PIN** — an account with no password yet
  (Google-only user, or a pre-authorized user who never set one) applies
  immediately and returns `200 {"message": "Password set."}`. Rationale: the
  caller is already authenticated and there is no existing credential to steal.
- The PIN email shows **"Requested from {IP} on {device/browser}"** so users
  can spot suspicious activity.
- The PIN gives a second factor — **control of the account's mailbox** — on
  password changes. It is confirmation, **not** MFA at login (see open finding
  #9 in `ACCOUNT_SECURITY_AUDIT.md`).

Forgot-password resets are a separate flow (`NewPasswordController`) and are
**not** PIN-gated — they are already authorized by the emailed reset link.

## 5. Running the legacy-user audit

The auth-method backfill command (`php artisan auth:backfill-auth-method`, extracted from the former
`database/migrations/2026_09_26_000005_backfill_auth_method_for_existing_users.php` data migration,
removed in the migration consolidation)
classified every pre-existing user and flagged heuristic leftovers as
`is_legacy_sso = true`: a Google link + no `authorized_by_user_id` + created after
`LEGACY_SSO_CUTOFF_DATE` (`config/auth.php` → `legacy_sso_cutoff_date`, env
`LEGACY_SSO_CUTOFF_DATE`, default `2026-09-20`). Rows created by the profile page's
self-service link flow are marked `social_accounts.google_self_linked = true`
(migration `2026_10_01_000031_create_social_accounts_table.php`) and are **never** flagged. The command is idempotent
and chunked — safe to re-run.

```bash
# Read-only listing: email, created_at, last_login_at, Self-Linked
php artisan auth:audit-legacy-users

# Suspend every listed account (is_active = false) — destructive, see below
php artisan auth:audit-legacy-users --suspend
```

Rules:

- The command **modifies nothing** unless `--suspend` is passed
  (`app/Console/Commands/AuditLegacyUsers.php`).
- **Do not run `--suspend` until every flagged row has been manually verified.**
  The flag is a heuristic; false positives are possible (one already occurred during
  testing and was cleared).
- Command results (classification counts) are written to
  `storage/logs/laravel.log` as `[auth-method-backfill] …`.

## 6. If you suspect a compromised account

1. **In the UI (preferred):** sign in as that user → `/profile` → **Secure Account**.
   `POST /profile/secure` (`SecureAccountController::secure`) revokes **all other
   sessions**, sets `must_set_password = true`, emails a signed 24-hour reset link,
   logs `ACCOUNT_SECURED` (**high**) and redirects to `/login`.
2. **From the victim's email:** the `PasswordChangedNotification` carries a signed
   `GET /secure-account/{user}` link (guest-accessible; signature is the
   authorization, `routes/web.php` `->middleware('signed')`). A guest hit revokes
   **every** session for that user.
3. **Emergency (tinker/DB):**

   ```php
   $u = App\Models\User::where('email', 'victim@himlayan.gov.ph')->first();
   DB::table('sessions')->where('user_id', $u->id)->delete();  // kill sessions now
   $u->forceFill(['is_active' => false])->save();              // then suspend
   ```

   Suspension alone logs the account out on its **next request**
   (`EnsureUserIsActive`), so delete the session rows first if the attacker is
   currently online. Both actions should be corroborated in `/admin/audit`
   (`ACCOUNT_SUSPENDED` is logged `high`).

## 7. Rate-limiting policy

Named limiters are defined in `AppServiceProvider::configureRateLimiting()`
(`app/Providers/AppServiceProvider.php:66-87`) and attached in the route files:

| Limiter | Limit | Key | Applied at |
|---|---|---|---|
| `login` | 5 / min | `email\|IP` | `POST /login` (`routes/auth.php:22`) |
| `google-auth` | 10 / min | IP | `GET /auth/google`, `/auth/google/callback` (`routes/auth.php:25,29`) and `/auth/google/link`, `/auth/google/link/callback`, `DELETE /auth/google/unlink` (`routes/web.php:392,394,396`) |
| `password-reset` | 5 / min | `email\|IP` | `POST /forgot-password`, `POST /reset-password` (`routes/auth.php:36,43`) |
| `password-change` | 5 / 10 min | user ID | `PATCH /profile/password` (`routes/web.php`) |
| `password-change-confirm` | 10 / 10 min | user ID | `POST /profile/password/confirm` (`routes/web.php`) |
| (verification) | 6 / min | IP | `GET /verify-email/{id}/{hash}`, `POST /email/verification-notification` (`routes/auth.php:55,59`) |

Additional controls:

- **App-level lockout:** 5 failed password attempts trigger a lockout window
  (`LoginRequest.php:115-141`, default 60 s decay), logged once per window as
  `LOGIN_FAILED` **high**.
- **PIN brute-force guard:** `password-change-confirm` allows 10 attempts /
  10 min per user — a 6-digit PIN has 1,000,000 combinations, so 10 tries per
  window is safe. The `password-change` limiter (5 / 10 min) caps how often a
  PIN email can be requested.
- **Invite redemption** has no IP throttle — it is protected by 64-char token
  entropy, single use, 24 h/1 h expiry, and the 5-attempt hard lock.
- `POST /invite/{token}` (set-password step) runs under the `guest` group only.

## 8. Password policy

`Rules\Password::defaults()` is used on every password-write path:

| Path | File |
|---|---|
| Profile change / set | `UserPasswordController.php:33` (also `different:current_password`) |
| Forgot-password reset | `NewPasswordController.php:40` |
| Breeze `PUT /password` | `PasswordController.php:20` |
| Invite redemption | `UserInviteController.php:65` |

No app-level `Password::defaults()` callback is registered anywhere, so the Laravel
framework default applies: **minimum 8 characters** (`Illuminate\Validation\Rules\Password::default()`
→ `static::min(8)`), plus `confirmed` on every path. If the cemetery ever needs a
stronger policy, register a `Password::defaults(fn () => …)` callback in a service
provider — that single hook covers all four paths.

## 9. Session policy

- `SESSION_DRIVER=database` (`.env.example`), sessions in the `sessions` table —
  which is what makes bulk revocation a single `DELETE`.
- `SESSION_ENCRYPT=false` (`.env.example` default). `SESSION_SECURE_COOKIE=true`
  is **documented but commented out** in `.env.example` — set it explicitly in
  production behind HTTPS.
- `SANCTUM_STATEFUL_DOMAINS` must list the production domain.

| Event | Effect on sessions | Source |
|---|---|---|
| Regular password change (non–super admin) | **None** — other sessions keep working | `UserPasswordController::update` (no revocation) |
| Regular password change (PIN confirmed — all users) | All **except the current** session | `UserPasswordController::confirm` (`:145-149`) |
| Account secured (authenticated button) | All **except the current** session | `SecureAccountController.php:42-46` |
| Account secured (email link, guest) | **All** sessions | `SecureAccountController.php:39-40` |
| Account suspended | Logged out on the **next request** (not instantly) | `EnsureUserIsActive.php:21-31` |
| Account deleted | Revoked immediately, then row deleted | `UserController::destroy` (`revokeSessions`) |
| Forgot-password reset | **None** (only `remember_token` rotated) | `NewPasswordController::store` |

## 10. Known gaps (be honest — do not assume these are fixed)

- **Email verification is not enforced at login.** `User` does not implement
  `MustVerifyEmail` (`app/Models/User.php:5` is commented out), so the `verified`
  middleware passes unconditionally. (Finding #3.)
- **No MFA on login.** The email PIN (§4) guards password *changes* only.
  (Finding #9.)
- **No IP allowlist on `/admin/*`.** (Finding #13.)
- **Proxy trust is configuration-driven, not locked down in code.**
  `TRUSTED_PROXIES` env → `config/app.php:69` → `AppServiceProvider::configureTrustedProxies()`.
  Render sets `TRUSTED_PROXIES="*"` (fine — only Render's proxy reaches the
  container); a misconfigured value would re-open spoofable-IP lockouts. (Finding #8.)
