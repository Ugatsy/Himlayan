# Email & SMTP — How Every Email Is Sent (and How It Fails)

> **Purpose:** single reference for every outbound email in this system — the
> exact call chain, where each step can fail, where the evidence lands
> (`email_logs` + `activity_logs` + `laravel.log`), and what is still open.
>
> **Core invariant:** the system never tells a user an email was sent when the
> send failed. Transport failures are converted into a friendly, generic error
> (or an honest `mailed=false`) and are always recorded in `email_logs`.
>
> **Current live status (verified 2026-09-27):** ✅ **working end-to-end**
> `.env` = `MAIL_MAILER=smtp`, `smtp.gmail.com:587`, `MAIL_USERNAME` =
> `MAIL_FROM_ADDRESS` = `solanohimlayan@gmail.com`,
> `MAIL_FROM_NAME="Himlayan Cemetery Management"`, valid 16-char Gmail App
> Password.
> - `php artisan mail:test msonstudy@gmail.com` →
>   `✅ Test email sent successfully via smtp` (exit 0, `email_logs.status=sent`).
> - Forgot-password E2E: HTTP 302 + `password_reset_tokens` row +
>   `email_logs` `PASSWORD_RESET`/`sent`; **actual transport headers
>   `To: msonstudy@gmail.com` / `From: solanohimlayan@gmail.com`** — the SMTP
>   account is sender-only, the recipient is always the submitted address
>   (0 rows ever to the sender), and the flow is synchronous (no worker).
> - Full suite: `artisan test` → **360/360**.
>
> **Related plan:** [`docs/RENEWAL_EMAIL_PLAN.md`](RENEWAL_EMAIL_PLAN.md) —
> current state + design for emailing clients about **renewal contracts**
> (lease renewal & contract-term expiration); SMTP is already verified there,
> the reminder commands just need wiring to this stack.

---

## 1. The mail stack — 4 layers

```
.env (MAIL_*)                 Layer 1: raw values, re-read every request
   ↓  env()
config/mail.php                Layer 2: 'default' => env('MAIL_MAILER') (line 17)
   ↓  config()
Illuminate\Mail\MailManager    Layer 3: builds the transport (smtp/log/array/…)
   ↓
Transport (SMTP connection)    Layer 4: actually speaks to the server
```

| Layer | Key facts | Reference |
|---|---|---|
| Driver switch | `'default' => env('MAIL_MAILER', 'log')` | `config/mail.php:17` |
| SMTP host/port/user/pass | `env('MAIL_HOST')`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD` | `config/mail.php:44-47` |
| Encryption | **`MAIL_SCHEME` only — there is NO `MAIL_ENCRYPTION` key in this app.** TLS is auto-derived: port 465 → implicit SSL (`smtps`), anything else → STARTTLS (`smtp`) | `config/mail.php:42`, `vendor/.../Mail/MailManager.php:196-199` |
| From | `env('MAIL_FROM_ADDRESS')`, `MAIL_FROM_NAME` — dev `.env` sets `MAIL_FROM_NAME="Himlayan Cemetery Management"` | `config/mail.php:114-115` |
| Config cache | `bootstrap/cache/config.php` absent → **no cache; `.env` edits apply immediately** | — |
| Queue | `QUEUE_CONNECTION=database` — only the 5 client notifications in §7 are queued | `.env`, `config/queue.php:16` |
| Test override | `phpunit.xml:30` forces `MAIL_MAILER=array`; `phpunit.xml:31` forces `QUEUE_CONNECTION=sync` | `phpunit.xml:30-31` |

### Mailers and what they mean

| `MAIL_MAILER` | Behavior | Delivery? |
|---|---|---|
| `log` | Full rendered email (headers + HTML) appended to `storage/logs/laravel.log` | ❌ never leaves the machine |
| `array` | Held in memory for the request, discarded (tests only) | ❌ |
| `smtp` | Real SMTP connection to `MAIL_HOST:MAIL_PORT` with `MAIL_USERNAME`/`MAIL_PASSWORD` | ✅ if credentials valid |

### Expected dev `.env` mail block (Gmail)

```env
MAIL_MAILER=smtp
MAIL_HOST=smtp.gmail.com
MAIL_PORT=587
MAIL_USERNAME=solanohimlayan@gmail.com
MAIL_PASSWORD=<16-char Gmail App Password for solanohimlayan — never commit this>
MAIL_FROM_ADDRESS="solanohimlayan@gmail.com"
MAIL_FROM_NAME="Himlayan Cemetery Management"
# MAIL_SCHEME unset → STARTTLS auto on 587
# Gmail requires MAIL_FROM_ADDRESS to match the authenticated MAIL_USERNAME.
```

---

## 2. Delivery observability — the architecture

### 2.1 `email_logs` — one row per delivery attempt

Migration `database/migrations/2026_10_01_000034_create_email_logs_table.php`,
model `app/Models/EmailLog.php`.

| Column | Meaning |
|---|---|
| `id` | `eml-` + ULID (`$keyType = 'string'`, `$incrementing = false`) |
| `recipient` | destination address (as given) |
| `email_type` | `PASSWORD_RESET`, `PASSWORD_CHANGE_PIN`, `PASSWORD_CHANGED`, `USER_INVITE`, `PAYMENT_RECEIVED`, `CONTRACT_APPROVED`, `CONTRACT_RELEASED`, `BURIAL_SCHEDULED`, `INSTALLMENT_REMINDER`, `LEASE_RENEWAL`, `MAIL_TEST` (`EmailLog::TYPE_*`) |
| `subject` | best-effort subject (`EmailLog::subjectFor()` never throws) |
| `status` | `sent` \| `failed` (plus `sending`/`queued` reserved) |
| `error_code` | safe category from `EmailLog::classify()`: `smtp_auth_failed`, `invalid_recipient`, `smtp_connection_failed`, `smtp_timeout`, `mail_transport_error` |
| `error_message` | `EmailLog::scrub()` — removes the configured `MAIL_PASSWORD` if it ever appears, capped at 480 chars |
| `related_type`/`related_id` | the business record (User, Contract, …) when known |
| `attempts`, `sent_at`, `failed_at` | attempt bookkeeping |

**Guarantees:** never stores passwords, App Passwords, reset tokens, PINs, or
message bodies.

**Timestamps:** every time in `email_logs` / `activity_logs` is
**Asia/Manila (UTC+8)** — app-wide timezone from `config/app.php:82`
(`'timezone' => 'Asia/Manila'`), which also drives `now()`, Eloquent
timestamps, token expiry, and the scheduler. Rows written before 2026-09-27
were UTC wall-time, so historical entries read 8 h early.

### 2.2 Who writes `email_logs`

| Path | Emails | Mechanism |
|---|---|---|
| **`App\Services\EmailDelivery::send()`** (`app/Services/EmailDelivery.php`) | Mailables: password-change PIN, password-changed ×2, user invite | wraps `Mail::to()->send()` in try/catch → `EmailLog::sent` / `EmailLog::failed` + `report($e)` on failure; returns the row so the caller can branch |
| **AppServiceProvider listeners** (`configureEmailObservability()`, `AppServiceProvider.php:45,59+`) | Notifications: reset password + the 5 queued client notifications | `NotificationSent` / `NotificationFailed` events (only `channel === 'mail'`) → `EmailLog::sent` / `EmailLog::failed` |
| **`php artisan mail:test`** | itself | direct `EmailLog::sent` / `EmailLog::failed` (`MailTestCommand.php`) |

All three listeners are wrapped in `try/catch + report()` — observability must
never break the actual send or the queue's failure handling (the `JobFailed`
listener runs inside `Job::fail()`'s `finally`, where an exception would abort
`failed_jobs` logging). `EmailDelivery` and `mail:test` likewise degrade to a
reported error + unsaved/omitted row instead of failing the user-facing
operation if the `email_logs` insert itself cannot happen (e.g. migration not
run on that database).

### 2.3 `activity_logs` escalation

| Action | Risk | When |
|---|---|---|
| `PASSWORD_RESET_MAIL_FAILED` | high | reset-link transport failure (`PasswordResetLinkController.php:50-57`) |
| `PASSWORD_CHANGE_MAIL_FAILED` | high | PIN transport failure (`UserPasswordController.php:78-84`) |
| `PASSWORD_CHANGED_NOTIFICATION_FAILED` | medium | "your password was changed" notice failed (`UserPasswordController.php:140-147`) |
| `PASSWORD_CHANGE_PENDING` / `PASSWORD_CHANGED_CONFIRMED` / `PASSWORD_CHANGED` | medium | success paths (unchanged) |
| `USER_INVITE_SENT` | medium | invite delivered |
| `USER_INVITE_MAIL_FAILED` | high | invite transport failure — description includes `[error_code]` + scrubbed message |
| `USER_INVITE_SEND_FAILED` | high | defensive catch around invite issuance in `UserController::store()` |
| `QUEUED_EMAIL_FAILED` | medium | a queued **mail** job exhausted its retries (`JobFailed` listener) |

Descriptions are masked (`EmailLog::maskAddress()` → `a***@domain`) — no raw
exception text is shown to users; full details live in `email_logs`/`laravel.log`.

### 2.4 What the user sees when SMTP is down

| Flow | User-facing behavior on transport failure |
|---|---|
| Forgot password | Redirect back with one generic field error: *"We couldn't send the password reset email right now. Please try again later."* — **no 500, no exception text, no indication whether the address exists** |
| Request PIN (password change) | **HTTP 502** `{code:"EMAIL_DELIVERY_FAILED", message:"We couldn't send the verification code. Please try again later."}` — the pending change is **discarded**, so the user is never left waiting for a PIN that will not arrive |
| Confirm PIN | **200 "Password changed."** regardless — the password *is* changed and other sessions *are* revoked; the failed notice is only audited |
| Invite | **200** with `invite_sent:false` and a fallback `invite_url` the admin can copy; frontend toasts a warning |
| Queued client emails | Nothing visible at request time (they run later); failures land in `email_logs` → `failed_jobs` → `QUEUED_EMAIL_FAILED` |

---

## 3. Flow A — Forgot / reset password

**Trigger:** `/forgot-password` → `POST /forgot-password`
(Inertia page `resources/js/Pages/Auth/ForgotPassword.tsx` renders
`errors.email` under the input).

**Call chain** (`PasswordResetLinkController::store`, `:37-71`):

1. Validate `email` (`:39-41`).
2. `try { Password::sendResetLink() }` (`:43-46`) — broker looks up the user,
   enforces **60 s between tokens per user**, creates a **60-minute** token in
   `password_reset_tokens`, and sends the framework `ResetPassword`
   notification **synchronously** (not queued).
3. Success → `back()->with('status', …)` → "We have emailed your password
   reset link!" (`:64-66`). With `MAIL_MAILER=log` this also "succeeds" — into
   the log only.
4. `catch (\Throwable)` (`:47-62`): `report($e)` → activity
   `PASSWORD_RESET_MAIL_FAILED` (high, masked + `classify()`) → the friendly
   `ValidationException` above. The `email_logs` failed row is written by the
   `NotificationFailed` listener during the send.
5. Unknown user / throttled → the standard broker messages via
   `ValidationException` (`:68-70`) — unchanged, no information leak.

**Verified end-to-end (2026-09-27):**

- `POST /forgot-password` → **302** with the success flash; `email_logs` row
  `PASSWORD_RESET | recipient=<submitted address> | status=sent`; a
  `password_reset_tokens` row created (60-minute expiry).
- **Actual transport headers** captured from the `MessageSending` event on a
  real send: `To: msonstudy@gmail.com`, `From: solanohimlayan@gmail.com`,
  `Subject: Reset your password` — SMTP credentials are sender-only. Both the
  transport `To` and `EmailLog.recipient` derive from `User::$email` (the
  broker matches on the submitted address), so log and message cannot diverge.
- **Synchronous:** `Illuminate\Auth\Notifications\ResetPassword` does **not**
  implement `ShouldQueue`; no password jobs ever appear in `jobs`; the
  `email_logs` row lands within the request (~5 s = SMTP roundtrip). No queue
  worker is involved in this flow.
- Recipient audit: **0** `email_logs` rows with
  `recipient = solanohimlayan@gmail.com` (any type) — the sender address is
  never used as a recipient.

**Evidence for a failed reset email:**

```sql
SELECT created_at, email_type, status, error_code FROM email_logs
WHERE email_type = 'PASSWORD_RESET' ORDER BY created_at DESC LIMIT 10;
```

---

## 4. Flow B — Changing a password (step 1: request PIN)

**Trigger:** `/profile` → `PATCH /profile/password`
(`routes/web.php:401`, throttle `password-change`).

**Call chain** (`UserPasswordController::update`, `:32-123`):

1. Validate `current_password` (only if the account has one) + `password`.
2. **Account HAS a password** (`:50-104`):
   - purge prior pending row, generate 6-digit PIN, store **PIN hash + new
     password hash** in `pending_password_changes` with **10-minute expiry**
     (`:51-61`).
   - `EmailDelivery::send(TYPE_PASSWORD_CHANGE_PIN, …)` sends
     `PasswordChangePinMail` (`:63-71`).
   - **On failure** (`:73-90`): pending row deleted → activity
     `PASSWORD_CHANGE_MAIL_FAILED` (high) → **502 `EMAIL_DELIVERY_FAILED`**.
   - On success: activity `PASSWORD_CHANGE_PENDING` (medium) → **202
     `{requires_confirmation:true, message:"Check your email…"}`** (`:92-103`).
3. **Account has NO password** (first-time set): applies immediately, sends
     the password-changed notice via `sendPasswordChangedNotification()`
     (`:106-122`), returns `200 "Password set."`. No PIN.

**Frontend:** `UpdatePasswordForm.tsx` shows `body.message` for any non-2xx —
the 502 message renders as-is.

---

## 5. Flow C — Changing a password (step 2: confirm PIN)

**Trigger:** `POST /profile/password/confirm` (`routes/web.php:404`).

**Call chain** (`UserPasswordController::confirm`, `:156-210`):

1. Validate `pin` = `digits:6`; missing/expired/invalid → 422 (unchanged).
2. Success: apply password hash → stamp `password_changed_at` → delete pending
   row → **delete every other session** (`:187-197`).
3. `sendPasswordChangedNotification()` (`:199` → helper `:130-149`):
   `EmailDelivery::send(TYPE_PASSWORD_CHANGED, …)`; on failure → activity
   `PASSWORD_CHANGED_NOTIFICATION_FAILED` (medium) **only** — the change is
   never rolled back.
4. Activity `PASSWORD_CHANGED_CONFIRMED` → `200 "Password changed."`.

---

## 6. Flow D — User invite email

**Trigger:** `/admin/users` → create user / **Resend Invite** →
`UserController::sendInvite` → `issueInvite()` (`UserController.php:313+`).

1. Revokes prior unused invite, creates `user_invites` row — expiry **24 h**
   (1 h for super admins), 5 failed attempts locks it.
2. `EmailDelivery::send(TYPE_USER_INVITE, …)` sends `UserInviteMail`
   (`:329-336`). Views: `resources/views/emails/user-invite.blade.php` + `-text`.
3. Success → activity `USER_INVITE_SENT` (medium), `mailed=true`.
4. Failure → `mailed=false` + activity `USER_INVITE_MAIL_FAILED` (high,
   description carries `[error_code]` + scrubbed message). The response still
   contains `invite_url` so an admin can deliver the link manually
   (`sendInvite` maps this to `invite_sent:false` + a copyable-link message;
   `UsersPage.tsx` toasts the warning).
5. `UserController::store()` (create-user) additionally wraps the invite
   issuance in a catch → `USER_INVITE_SEND_FAILED` (defensive; mail failures
   themselves no longer throw).

### 6.1 The link host is the whole ballgame (2026-10-04)

An invite was reported as "not arriving". It arrived — `email_logs` showed
`USER_INVITE` / `sent` / no error — but it landed in **Gmail's Spam folder**,
and the reason is the link, not the transport.

`issueInvite()` builds an absolute URL (`app/Support/InviteLink.php`). With
`APP_URL=http://127.0.0.1:8000/` that produced:

```
http://127.0.0.1:8000/invite/<64-char token>
```

Two independent failures in one string:

- **Unusable.** The invitee clicks "Set your password" and gets nothing — the
  host is the sender's own loopback. Every symptom looks like "the feature is
  broken".
- **Junked.** Gmail weights a raw-IP, non-HTTPS link heavily. No DNS, no
  SPF/DKIM alignment, no host reputation. It is one of the strongest spam
  triggers there is, and it alone can push an otherwise perfect message into
  Spam.

**Fix — `INVITE_BASE_URL`.** `config/invite.php` pins the host that invite
links are built from, independent of `APP_URL`:

```dotenv
INVITE_BASE_URL=https://cemetery.himlayan.test
```

`APP_URL` stays authoritative for everything else (session cookies, the Google
OAuth redirect URIs registered in the Cloud console), so a dev box can keep
`APP_URL=…127.0.0.1:8000` while invitees get a link they can actually open.
`InviteLink::for()` joins it with `GoogleRedirectUri::join()`, so a trailing
slash on the base cannot produce `/invite//token`.

**Manual-delivery fallback.** `GET /api/users/{id}/invite-url`
(`UserController::inviteUrl`) returns the live link for an account that already
has a valid invite. It is deliberately **read-only** — it never mints a token,
so it cannot invalidate a link already sitting in the invitee's inbox. The
admin UI exposes it as **Copy link** next to **Resend**. When the host is
loopback/private the copy toast says so explicitly, because copying a
`127.0.0.1` link to someone else achieves nothing.

**Spam hardening.** `UserInviteMail::headers()` adds `Precedence: bulk` (stops
Gmail judging the message by interpersonal-reputation heuristics) and, when
`INVITE_LIST_UNSUBSCRIBE` is set, `List-Unsubscribe` +
`List-Unsubscribe-Post: One-Click` (mandatory of bulk senders by Gmail and
Yahoo; its absence is itself a signal). `INVITE_REPLY_TO` routes replies to the
office. These help — but **none of them rescue a raw-IP link**. Fix
`INVITE_BASE_URL` first.

```sql
SELECT created_at, recipient, status, error_code
FROM email_logs WHERE email_type = 'USER_INVITE' ORDER BY created_at DESC;
```

```sql
SELECT created_at, description FROM activity_logs
WHERE action = 'USER_INVITE_MAIL_FAILED' ORDER BY created_at DESC LIMIT 10;
```

---

## 7. Flow E — Queued client emails (⚠️ need a queue worker)

Five notifications implement **`ShouldQueue`** and go through the **`jobs`
table** (`QUEUE_CONNECTION=database`):

| Notification | Trigger | Class |
|---|---|---|
| Payment received | `PaymentController.php:78` | `app/Notifications/PaymentReceived.php` |
| Contract approved (treasurer/mayor) | `ContractController.php:465,522` | `ContractApproved.php` |
| Contract released | `ContractController.php:992` | `ContractReleased.php` |
| Burial scheduled | `BurialController.php:176` | `BurialScheduled.php` |
| Installment reminder | `SendInstallmentReminders.php:44` (scheduler) | `InstallmentReminder.php` |

**Retry policy** (on each notification class): `public int $tries = 3;`
`public array $backoff = [30, 120];` → up to 3 attempts, 30 s then 120 s
apart, then permanent failure. Laravel's `SendQueuedNotifications` reads these
properties into the job payload (`maxTries`/`backoff`).

**One job per channel:** `NotificationSender::queueNotification` pushes a
separate `SendQueuedNotifications` job for **each** channel in `via()` — so a
client with an email gets **2 jobs** (the DB portal channel + the `mail`
channel). The mail job is identifiable in the payload by
`s:4:"mail"` inside the serialized `channels` array.

**Per-attempt evidence:** when the mail attempt throws, the `NotificationFailed`
listener writes an `email_logs` row (`status=failed`, `error_code` from
`classify()`), then the exception is rethrown and the worker releases the job
per the backoff.

**Permanent failure:** after the last attempt the worker fails the job →
`failed_jobs` row (inspect: `php artisan queue:failed`) **and** the
`JobFailed` listener records `QUEUED_EMAIL_FAILED` (medium) in
`activity_logs` (matched by `SendQueuedNotifications` + mail-channel markers
in the serialized command).

**Failure mode unique to this flow:** if **no `php artisan queue:work`
process is running**, jobs accumulate silently in `jobs` and nothing sends.
Run the worker during local dev:

```bash
php artisan queue:work          # dev; production uses supervisor/Render entrypoint
php artisan queue:failed        # permanent failures
```

```bash
# Backlog check
php artisan tinker --execute="echo 'jobs: '.DB::table('jobs')->count().PHP_EOL.'failed: '.DB::table('failed_jobs')->count();"
```

---

## 8. Flow F — `php artisan mail:test` (diagnostics)

`app/Console/Commands/MailTestCommand.php` — sends `MailTestMail` (views
`emails/mail-test.blade.php` + `-text`) with the current config printed
(**password always `********`** — the value is never read into output).
Behavior:

- Invalid address → error + exit **1**.
- Prints `Mailer/Host/Port/Encryption/Username/Password(****)/From`.
- Warns `⚠️ MAIL_MAILER is set to 'log'… will NOT be delivered` and
  `⚠️ MAIL_FROM_ADDRESS looks unconfigured` (empty or `example.com`).
- Success → `✅ Test email sent successfully via {mailer} to {addr}` exit **0**
  + `email_logs` row `status=sent`.
- Transport exception → prints the exception + targeted hints (connection →
  `MAIL_HOST/PORT`; `535`/auth → Gmail **App Password**; `stream_socket_client`
  → firewall; timeout → network) → exit **1** + `email_logs` row
  `status=failed`. Logging is report-only, so the hints always print even if
  the `email_logs` insert itself fails.

```bash
php artisan mail:test you@example.com                # default subject
php artisan mail:test you@example.com --subject="Hi" # custom subject
```

---

## 9. Error matrix

| # | Failure | Symptom | Recorded in | Detect with |
|---|---|---|---|---|
| 1 | `MAIL_MAILER=log` | All flows "succeed"; nothing delivered | Full email bodies in `laravel.log` | `Get-Content .env \| Select-String MAIL_MAILER` |
| 2 | SMTP 535 bad credentials | `mail:test` exit 1; reset → friendly field error; PIN → 502; invite → `invite_sent:false` | `email_logs.error_code=smtp_auth_failed` + activities (§2.3) + `laravel.log` | `php artisan mail:test addr` |
| 3 | SMTP connection refused/timeout | Same user-facing behavior as 2 | `email_logs.error_code=smtp_connection_failed` / `smtp_timeout` | `mail:test` (prints hint) |
| 4 | Forgot-password transport exception | Generic `errors.email` message — **no 500** | `email_logs` failed + `PASSWORD_RESET_MAIL_FAILED` | SQL (§3) |
| 5 | PIN mail failure | **502 `EMAIL_DELIVERY_FAILED`**, pending change discarded | `email_logs` failed + `PASSWORD_CHANGE_MAIL_FAILED` | SQL on `email_type='PASSWORD_CHANGE_PIN'` |
| 6 | Password-changed notice failure | Change still succeeds (200) | `email_logs` failed + `PASSWORD_CHANGED_NOTIFICATION_FAILED` | SQL on `email_type='PASSWORD_CHANGED'` |
| 7 | Invite mail failure | Admin toast warning, copyable `invite_url` | `email_logs` failed + `USER_INVITE_MAIL_FAILED` | SQL (§6) |
| 8 | Queued client email, no worker | Nothing arrives, no error anywhere | rows aging in `jobs` | `DB::table('jobs')->count()` |
| 9 | Worker exhausted retries (3 attempts) | Nothing arrives | `email_logs` failed rows + `failed_jobs` + `QUEUED_EMAIL_FAILED` | `php artisan queue:failed` |
| 10 | Wrong/absent From domain | Delivered to spam (production) | provider console | deliverability tester + SPF/DKIM |
| 11 | Rate limited (any limiter) | HTTP 429 | — | §10 |
| 12 | Stale config cache (only if `bootstrap/cache/config.php` exists) | `.env` edits ignored | file timestamp | `Test-Path bootstrap\cache\config.php` |
| 13 | Log file unbounded | `laravel.log` huge; log-mailed emails bloat it | `config/logging.php:21` → default stack → **single** (no rotation) | `Get-ChildItem storage\logs` |

---

## 10. Throttles & expiries (complete reference)

| Guard | Limit | Where |
|---|---|---|
| Forgot/reset route | 5/min per email+IP, 20/min per IP | `routes/auth.php` → `AppServiceProvider` rate limiters |
| Reset token creation (broker) | 60 s between tokens per user | `config/auth.php:100` |
| Reset token lifetime | 60 minutes | `config/auth.php:99` |
| Password change (update) | 5 / 10 min per user | `routes/web.php:401`, `AppServiceProvider` |
| PIN attempts (confirm) | 10 / 10 min per user | `routes/web.php:404` |
| PIN + pending-change lifetime | 10 minutes | `UserPasswordController.php:60` |
| Invite token lifetime | 24 h (1 h super admin), 5 failed attempts locks | `UserController.php:313+` |
| Login | 5/min per email+IP | `AppServiceProvider` |
| Queued email retries | 3 attempts, backoff 30 s / 120 s | the 5 notification classes |

---

## 11. Debugging playbook (copy-paste)

```powershell
# 1. Which mailer is actually in effect?
Get-Content .env | Select-String "MAIL_"
& "C:\Projects\php-8.5.1\php.exe" artisan tinker --execute="echo config('mail.default');"

# 2. Is config cached/stale?
Test-Path bootstrap\cache\config.php        # must be False

# 3. End-to-end transport test (the 30-second answer to "is mail broken?")
& "C:\Projects\php-8.5.1\php.exe" artisan mail:test you@example.com

# 4. Every recent delivery attempt (the primary evidence table)
& "C:\Projects\php-8.5.1\php.exe" artisan tinker --execute="print_r(App\Models\EmailLog::latest()->take(10)->get(['created_at','email_type','recipient','status','error_code'])->toArray());"

# 5. Failures by type
& "C:\Projects\php-8.5.1\php.exe" artisan tinker --execute="print_r(App\Models\EmailLog::where('status','failed')->latest()->take(10)->get(['created_at','email_type','error_code','error_message'])->toArray());"

# 6. Activity escalations (risk-level view)
& "C:\Projects\php-8.5.1\php.exe" artisan tinker --execute="print_r(App\Models\ActivityLog::whereIn('action',['PASSWORD_RESET_MAIL_FAILED','PASSWORD_CHANGE_MAIL_FAILED','USER_INVITE_MAIL_FAILED','QUEUED_EMAIL_FAILED'])->latest()->take(10)->get(['created_at','action','risk_level','description'])->toArray());"

# 7. Queued email backlog + permanent failures
& "C:\Projects\php-8.5.1\php.exe" artisan tinker --execute="echo DB::table('jobs')->count().' jobs / '.DB::table('failed_jobs')->count().' failed';"
& "C:\Projects\php-8.5.1\php.exe" artisan queue:failed

# 8. Raw transport exceptions (framework detail)
Select-String -Path storage\logs\laravel.log -Pattern "TransportException|535|Connection could not" | Select-Object -Last 10

# 9. Forgot-password end-to-end (after fixing .env)
& "C:\Projects\php-8.5.1\php.exe" artisan mail:test you@gmail.com   # must be ✅ first
# then hit /forgot-password in the browser and watch your inbox (and spam)

# 10. Recipient audit — the SMTP sender must never appear as a recipient
& "C:\Projects\php-8.5.1\php.exe" artisan tinker --execute="echo App\Models\EmailLog::where('recipient','solanohimlayan@gmail.com')->count();"   # expect 0
```

---

## 12. Open items

### ✅ Cleared — local delivery working (2026-09-27)
- [x] **Valid Gmail App Password** for `solanohimlayan@gmail.com` set in
      `.env` — `php artisan mail:test msonstudy@gmail.com` prints
      `✅ Test email sent successfully via smtp to …` (exit 0, `email_logs`
      row `status=sent`).
- [x] Forgot-password end-to-end (Flow A) confirmed: HTTP 302,
      `email_logs` `PASSWORD_RESET` `status=sent`, `password_reset_tokens`
      row created.
- [x] **Recipient audit:** real-send `MessageSending` capture shows
      `To:` = the submitted address and `From:` = the SMTP account; zero
      `email_logs` rows to `solanohimlayan@gmail.com`; `EmailLog.recipient`
      ≡ transport `To` by construction (both read `User::$email`).
- [x] **Recipient "wrong inbox / delayed" report investigated** — no code
      defect: broker only sends when the submitted address matches a user,
      reset is synchronous (§3), delivery latency is Gmail-side. Evidence:
      §3 verified block + playbook #10.
- [x] Reset notification confirmed synchronous — no `ShouldQueue`, no
      password jobs in `jobs`; no queue worker required for Flow A.

### ✅ Implemented in this hardening pass
- [x] `email_logs` table + `EmailLog` model (classify/mask/scrub helpers).
- [x] `EmailDelivery` service for all immediate Mailables.
- [x] `NotificationSent`/`NotificationFailed`/`JobFailed` listeners
      (`configureEmailObservability()`) — failure-safe (never throw).
- [x] Forgot-password transport failure → friendly error (no 500) +
      `PASSWORD_RESET_MAIL_FAILED`.
- [x] PIN mail failure → 502 `EMAIL_DELIVERY_FAILED`, pending discarded +
      `PASSWORD_CHANGE_MAIL_FAILED`.
- [x] Password-changed notice failure audited
      (`PASSWORD_CHANGED_NOTIFICATION_FAILED`) — change never rolled back.
- [x] Invite failure → `email_logs` + `[error_code]` in the activity
      description; `mailed=false` + copyable URL contract preserved.
- [x] Queued notifications: `$tries = 3`, `$backoff = [30,120]`;
      exhaustion → `failed_jobs` + `QUEUED_EMAIL_FAILED`.
- [x] `mail:test` writes `email_logs` rows; success message
      `Test email sent successfully via {mailer} to {email}`; password never
      printed; logging is report-only so hints always print.
- [x] `EmailLog` uses string ULID keys (`$keyType='string'`, `$incrementing=false`).
- [x] `.env`: `MAIL_USERNAME`/`MAIL_FROM_ADDRESS` =
      `solanohimlayan@gmail.com`, `MAIL_FROM_NAME="Himlayan Cemetery Management"`;
      `.env.example`: `MAIL_PASSWORD=your-gmail-app-password` placeholder.
- [x] Tests (360/360): `PasswordResetTest` (friendly failure + sent row),
      `PasswordChangeFlowTest` (502/audit contracts), `MailTestCommandTest`
      (wording, masking, email_logs), `QueuedEmailNotificationTest`
      (retry policy, per-attempt log, exhaustion), `UserInviteFlowTest`
      (invite email_logs).

### 🟡 Production hardening
- [ ] Replace Gmail with a transactional provider (Resend/Mailgun/Postmark —
      presets in `.env.example`); Gmail throttles and needs Google Workspace
      for a proper `MAIL_FROM_ADDRESS`.
- [ ] `MAIL_FROM_ADDRESS` on a domain you control + SPF/DKIM records.
- [ ] Supervisor/systemd (or Render worker) for `queue:work` — without it Flow
      E never sends (`deploy/entrypoint.sh` currently runs web + scheduler).
- [ ] Log rotation: `LOG_CHANNEL`/`LOG_STACK=daily` (currently unbounded
      `single` — 18 MB and growing).

---

*Generated for the Himlayan Cemetery Management System. Update this file when
any mail flow, throttle, listener, or env key changes.*
