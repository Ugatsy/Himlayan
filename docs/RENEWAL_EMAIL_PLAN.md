# Contract Renewal Email Notifications — Current Situation & SMTP Plan

> **Purpose:** decision-ready plan for emailing clients about **renewal
> contracts** — (a) the 10-year **lease renewal** for plots and (b) the
> **contract-term expiration** reminder. It records exactly what exists today,
> what is broken/missing, and the shortest path to real SMTP delivery.
>
> **Companion doc:** [`docs/EMAIL_SMTP.md`](EMAIL_SMTP.md) — the mail stack,
> observability architecture, error matrix, and debugging playbook (all of it
> applies to this feature).
>
> **Status:** ✅ **implemented (2026-09-27)** — see §6 for the decisions the
> implementation locked in. Tests: `tests/Feature/LeaseRenewalReminderTest.php`
> (10 tests); full suite **370/370**. E2E over real SMTP + MySQL verified:
> one `LEASE_RENEWAL/sent` email at the 30-day stage, second run `Skipped: 1`
> (no duplicate), fixture cleaned up.

---

## 0. TL;DR — read this first

| Question | Answer |
|---|---|
| Does SMTP work? | **Yes — already configured and verified.** Gmail SMTP via `solanohimlayan@gmail.com` + App Password, `mail:test` ✅ exit 0. **You do not need to "make an SMTP" for dev — you need to wire the reminder commands to send mail through the existing stack.** |
| Do renewal reminders send email today? | **No.** Both reminder commands only write staff in-app rows + a client "message" row (`channel='manual'`, `status='queued'`). Nothing is ever emailed, nothing appears in `email_logs`. |
| Biggest blocker? | **Recipient data: only 1 of 114 clients has an email** (and 0 inquiries have one). Emailing clients is impossible until addresses are captured. |
| Second blocker? | **No dedupe + daily schedule** → without a cooldown guard you would email the same client *every day* while a contract is in the 5-month window. |
| Third blocker? | **A queue worker is not running** (20 stranded jobs prove it). If you choose queued notifications, their emails will silently pile up. |
| Reuse or new infra? | **Reuse.** The `NotificationSent`/`NotificationFailed` listeners already write `email_logs` for *any* mail-channel notification — a new renewal notification gets logging, failure capture, and activity escalation for free. |

---

## 1. Current situation (as-built)

### 1.1 The two reminder jobs

| | Lease renewal | Contract term |
|---|---|---|
| Command | `app/Console/Commands/SendLeaseRenewalReminders.php` (`reminders:renewal`) | `app/Console/Commands/SendContractTermReminders.php` (`reminders:contract-term`) |
| Schedule (`routes/console.php:7`) | `monthlyOn(1, '08:30')` — 1st of each month | `dailyAt('09:00')` |
| Trigger window | plots with `lease_expires_at ≤ now + 60 days` (incl. overdue) | contracts with `expiration_date ≤ now + 5 months` **and** `≥ now − 1 year` |
| Audience built | staff `cemetery_admin`+`super_admin` in-app (`UserNotification`) + one `SentClientNotification` per plot/contract **if** the client has contact/email | same pattern; recipient resolved as `inquiry->email ?? client->email` |
| Money shown | renewal fee from `RentalComputationService::computeDecadeRenewal($lotType, $area)` (₱, 10-year ordinance term) | none (pure expiry notice) |
| Email sent? | **No** | **No** |
| Logs | none (`email_logs`/`activity_logs` untouched) | none |

Times are **Asia/Manila** (`config/app.php:82` — app-wide timezone).

### 1.2 What a "client notification" actually is today

```
reminders:* command
   ├─ UserNotification::create(...)          → staff bell (in-app)         ✓ works
   └─ SentClientNotification::create(...)    → row with channel='manual',
                                                status='queued'            ⚠ never sent, never read
```

- `sent_client_notifications` is written by three places (the 2 commands +
  `SentClientNotificationChannel` used by the 5 queued notifications) but
  **no controller or page reads it** — grep shows only writers, the model,
  and test assertions. Today it functions as an audit table, not an inbox.
- The 5 production client emails (`PaymentReceived`, `ContractApproved`,
  `ContractReleased`, `BurialScheduled`, `InstallmentReminder`) follow a
  different, complete pattern — see §1.4. The reminder commands do **not**
  use it.

### 1.3 Data audit (live, 2026-09-27)

| Metric | Value | Implication |
|---|---|---|
| `clients` total | 114 | scale is tiny — Gmail limits are a non-issue at this volume |
| `clients` with an email | **1** (`a@a.com`) | **hard blocker** for client email |
| `inquiries` rows (with email) | 0 (0) | the `inquiry->email ?? client->email` fallback has nothing to fall back to |
| contracts in the contract-term window | 0 | commands currently no-op on this data set |
| plots with `lease_expires_at` ≤ 60 days | 0 | same |
| `sent_client_notifications` rows | 0 | reminders have never produced output here |
| queued jobs (backlog) | **20** (`ContractApproved`×18, `PaymentReceived`×2, `attempts=0`) | **no `queue:work` is running** — queued notifications strand silently |

### 1.4 The reference implementation you should copy

`app/Notifications/PaymentReceived.php` (and its 4 siblings) — this is the
house pattern for client email:

```php
class PaymentReceived extends Notification implements ShouldQueue
{
    use Queueable;
    public int $tries = 3;
    public array $backoff = [30, 120];

    public function via(object $notifiable): array
    {
        $channels = [SentClientNotificationChannel::class];   // portal/audit row
        if ($notifiable->email) {
            $channels[] = 'mail';                             // only if address exists
        }
        return $channels;
    }

    public function toMail(object $notifiable): MailMessage { /* … */ }
    public function toClient(object $notifiable): array      { /* row payload */ }
}
```

Dispatched with `$client->notify(new …)` from the controllers
(`PaymentController.php:78`, `ContractController.php:465,522,992`,
`BurialController.php:176`) or the scheduled `SendInstallmentReminders:44`.

**Why this pattern gives you observability for free:** the listeners in
`AppServiceProvider::configureEmailObservability()` catch `NotificationSent` /
`NotificationFailed` for **every** mail-channel notification and write
`email_logs` — plus `QUEUED_EMAIL_FAILED` activity when a queued mail job
exhausts its retries. A renewal notification built this way is immediately
covered by the monitoring in `EMAIL_SMTP.md` (§2), with one exception: you
must add its `email_type` mapping (§2.3 below) or rows land as `OTHER`.

### 1.5 Existing defects in the reminder commands (fix while you are in there)

1. **Enum-violating inserts.** `sent_client_notifications.channel` is
   `enum('database','mail')` and `.status` is `enum('sent','failed')`
   (migration `2026_10_01_000018_create_sent_client_notifications_table.php`), but both commands insert
   `channel='manual'` + `status='queued'` — **values the schema rejects**
   (MySQL strict mode errors; native enum on Postgres hard-fails). Latent
   only because the current windows match 0 rows. If the row insert is
   replaced by the notification channel (§2.2), this disappears — the
   channel writes valid `database`/`sent`.
2. **No dedupe.** The contract-term command runs **daily** over a 5-month
   window and creates a fresh row every run for every matched contract.
   Today: junk rows. With email wired in naively: **one email per client per
   day.** A cooldown guard is mandatory (§2.4).
3. **No error handling / logging.** One failed insert aborts the whole run
   with no trace (console output only, not captured in a log channel).
4. **Zero tests.** No test references either command (grep: 0 hits).

---

## 2. Recommended target architecture

### 2.1 Two new notifications (mirror the 5 existing ones)

| New class | Replaces row-writing for | Key payload |
|---|---|---|
| `app/Notifications/LeaseRenewalReminder.php` | `SendLeaseRenewalReminders` client row | plot, `lease_expires_at`, days left/overdue, ₱ fee, deceased/occupant name |
| `app/Notifications/ContractExpiryReminder.php` | `SendContractTermReminders` client row | contract, `expiration_date`, days left/overdue, lot #, contract # |

Both:

- `implements ShouldQueue`, `public int $tries = 3`,
  `public array $backoff = [30, 120];` — **but see the worker decision in
  §3.2 before committing to queued.**
- `via()` → `[SentClientNotificationChannel::class]` + `'mail'` when
  `$notifiable->email` (identical to `PaymentReceived`), so one `notify()`
  call produces the portal/audit row **and** the email — and kills the
  enum-violating direct inserts (§1.5.1).
- `toClient()` → `['type' => 'renewal' | 'contract_term', 'subject' => …,
  'body' => …, 'reference_type' => 'plot'|'contract', 'reference_id' => …]`
  (the `type` column is a plain varchar — `'renewal'`/`'contract_term'`
  already exist today, no migration needed).
- `toMail()` → `MailMessage` per §2.5.

### 2.2 Command wiring (target shape)

```php
// inside SendContractTermReminders::handle(), per matched contract:
$email = $inquiry->email ?? $client->email ?? null;

if (! $email) {
    // keep the staff notification; audit the gap, do not fail the run
    ActivityLog::record('RENEWAL_REMINDER_NO_EMAIL', 'Contracts',
        'No recipient for contract '.$contractNumber, null, 'medium');
    continue;
}

if ($this->alreadyRemindedRecently('contract_term', 'contract', $contract->id)) {
    continue;                                   // cooldown — §2.4
}

try {
    $client->notify(new ContractExpiryReminder($contract, $daysLeft, $overdue));
    $sent++;
} catch (\Throwable $e) {
    report($e);                                 // email_logs row written by listener
    ActivityLog::record('RENEWAL_REMINDER_MAIL_FAILED', 'Contracts',
        'Reminder failed for '.EmailLog::maskAddress($email)
        .' ['.EmailLog::classify($e).']', null, 'high');
}
// per-item try/catch so one bad recipient never aborts the whole batch
```

Keep the existing staff `UserNotification` loop unchanged.

### 2.3 `EmailLog` types (so rows are queryable, not `OTHER`)

Add to `app/Models/EmailLog.php`:

```php
public const TYPE_LEASE_RENEWAL  = 'LEASE_RENEWAL';
public const TYPE_CONTRACT_EXPIRY = 'CONTRACT_EXPIRY';
```

…and two `match` arms in `EmailLog::typeForNotification()` (lines ~195-205).
After that, every renewal email automatically lands in `email_logs` with the
right `email_type`, `status`, `error_code`, `related_type/related_id`
(plot/contract) via the existing listeners — zero new logging code.

### 2.4 Dedupe / cooldown (mandatory)

Before `notify()`, skip if the same reminder already went out recently:

```php
SentClientNotification::where('type', $type)
    ->where('reference_type', $refType)
    ->where('reference_id', $refId)
    ->where('created_at', '>=', now()->subDays($cooldownDays))
    ->exists();   // 14 days is a sensible default
```

Alternatives considered:

| Option | Verdict |
|---|---|
| Cooldown query on `sent_client_notifications` (above) | ✅ recommended — table already exists, keyed exactly right, no migration |
| Dedupe on `email_logs` (`related_type`/`related_id` + type) | works, but couples command logic to the log table |
| `last_emailed_at` column on `contracts`/`plots` | clean long-term, needs 2 migrations (Postgres enum-safe since it's a plain timestamp) |
| Send only on 1st-of-month (lease) / weekly bucket | simpler cadence but still duplicates on daily command — cooldown still needed for contract-term |

Suggested cadence with a 14-day cooldown: lease (monthly job) → one email
per sighting; contract-term (daily job) → emails roughly every 14 days while
in the 5-month window, plus an "overdue" email when it flips. Tune
`--cooldown=` as a command option.

### 2.5 Email content spec

| Field | Value |
|---|---|
| From | `Himlayan Cemetery Management <solanohimlayan@gmail.com>` (Gmail requires From = authenticated account — see `EMAIL_SMTP.md` §1) |
| Subject (lease) | `Cemetery Lease Renewal — Plot #{lot} due {date}` / `… Overdue` |
| Subject (term) | `Cemetery Contract Expiration Notice — Lot #{lot}` / `… Overdue` |
| Body facts | addressee name, contract #, lot #, expiry date (`F j, Y`), days remaining/overdue, **₱ renewal fee** (lease only, `RentalComputationService`), office instruction |
| CTA | **No self-service renewal page exists** (renewal is a staff workflow — `contract_type=renewal` in `ContractController`). v1 CTA = office contact line (address/phone) + optional link to the public lot page `/lots/{plot}` (`routes/web.php:44-50`). If online renewal ships later, swap the action URL. |
| Style | match the existing `MailMessage` look of the 5 notifications (greeting + `**Bold:**` lines + action button) |
| Tone/content | reuse the exact wording already written in the commands (`$body` strings) — it was written for this purpose |

### 2.6 Failure & success observability (all inherited)

| Event | Evidence |
|---|---|
| Sent | `email_logs` row (`LEASE_RENEWAL`/`CONTRACT_EXPIRY`, `status=sent`, `related=plot/contract`) |
| Transport failure | `email_logs` `status=failed` + `error_code` (written by `NotificationFailed` listener) + `RENEWAL_REMINDER_MAIL_FAILED` activity (high) |
| Queued job exhausted | `failed_jobs` + `QUEUED_EMAIL_FAILED` activity (existing `JobFailed` listener — matches any `SendQueuedNotifications` + mail) |
| No address on client | new `RENEWAL_REMINDER_NO_EMAIL` activity (medium) — **this will be your worklist for data capture** |
| Batch summary | command prints `sent X / skipped Y (cooldown) / no-email Z / failed W` |

---

## 3. SMTP: what is already done vs what you must do

### 3.1 Already done (dev) — nothing to configure

- `.env`: `MAIL_MAILER=smtp`, `smtp.gmail.com:587`, `MAIL_USERNAME` =
  `MAIL_FROM_ADDRESS` = `solanohimlayan@gmail.com`,
  `MAIL_FROM_NAME="Himlayan Cemetery Management"`, valid 16-char App
  Password (never commit it; regenerate at
  `myaccount.google.com/apppasswords` if it expires — then update
  `MAIL_PASSWORD` only).
- Verified end-to-end: `php artisan mail:test you@example.com` → ✅ exit 0;
  real forgot-password send captured `To:`/`From:` headers
  (`EMAIL_SMTP.md` §3). All listeners/`email_logs` infrastructure is live
  and covered by the 360-test suite.
- Quick pre-check any time: `php artisan mail:test <client-email>`.

### 3.2 Queue decision (must make before coding)

| | A. Queued (house pattern) | B. Synchronous inside the command (recommended v1) |
|---|---|---|
| Mechanism | notification `implements ShouldQueue` → `jobs` table | omit `ShouldQueue`; `notify()` sends inline while the command runs |
| Retries/backoff | 3 attempts, 30 s/120 s | none (the daily/monthly schedule is the retry) |
| Requires `queue:work` | **Yes — and none is running** (20 stranded jobs, `attempts=0`). Render entrypoint runs web + scheduler only (`deploy/entrypoint.sh`) | No — the scheduler already runs the command |
| Failure visibility | `failed_jobs` + `QUEUED_EMAIL_FAILED` (only if worker exists to fail them) | per-item catch → `email_logs` + activity immediately |
| Volume fit | overkill for ≤ a few dozen mails/run | perfect for 114-client scale |

**Recommendation:** build the notification class *without* `ShouldQueue`
first (option B) so delivery depends only on the scheduler; keep
`$tries`/`$backoff` properties ready and flip the interface on the day a
worker is provisioned (option A). If you go straight to A, provision the
worker **in the same change**: add `queue:work` to the Render start command
(or a separate worker service) and drain/inspect the existing 20-job backlog
first (`php artisan queue:failed`, `php artisan tinker --execute="echo
DB::table('jobs')->count();"`).

### 3.3 Gmail limits & deliverability (prod-scale thinking)

| Topic | Reality for this feature |
|---|---|
| Daily send limit | personal Gmail: **500/day**, Google Workspace: **2,000/day** — 114 clients on a 14-day cooldown ≈ ≤ 114/day worst case → fine on either |
| Bulk behavior | Gmail throttles bursts; if the batch grows, add `usleep(300000)` per send in the command or move to queued with a worker |
| Spam placement | transactional one-to-one mail from a real account is usually fine; **do not** use this to broadcast marketing. Proper `MAIL_FROM_ADDRESS` domain + SPF/DKIM matter once off Gmail (below) |
| Shared with app traffic | the same account sends password resets/invites — a renewal batch competes with auth mail; keep batches modest |

### 3.4 Production (when you leave Gmail)

Carried over from `EMAIL_SMTP.md` §12 — not blocking for dev:

1. Move to a transactional provider (Resend / Mailgun / Postmark — presets
   already in `.env.example`); set `MAIL_USERNAME`/`MAIL_PASSWORD`/
   `MAIL_FROM_ADDRESS` accordingly — **the code does not change**, only env.
2. Use a domain you control + SPF/DKIM/DMARC records.
3. Provision the queue worker if on option A (§3.2).
4. Enable log rotation (`LOG_STACK=daily`) before batches grow.

---

## 4. Implementation plan (phased checklist)

### Phase 0 — data & foundations (do first)
- [ ] **Capture client emails** — the true blocker (1/114 filled). Options:
      client form field already exists (`clients.email`); backfill from old
      paper/CSV; collect at the office; use `RENEWAL_REMINDER_NO_EMAIL`
      activity rows as the worklist.
- [ ] Decide recipient of record: **client email** (recommended — the portal
      row is keyed to `client_id`) vs informant (`inquiry->email`, 0 rows
      today). If both, v1 = client; add `Notification::route('mail', …)` for
      the informant later.
- [ ] Confirm the queue decision (§3.2) — recommended **B (sync in command)**.
- [ ] Note: no code change needed for SMTP itself (§3.1).

### Phase 1 — build
- [ ] `app/Notifications/LeaseRenewalReminder.php` (skeleton in §2.1/§2.5).
- [ ] `app/Notifications/ContractExpiryReminder.php`.
- [ ] `EmailLog`: `TYPE_LEASE_RENEWAL`, `TYPE_CONTRACT_EXPIRY` + 2 `match`
      arms in `typeForNotification()`.
- [ ] Wire both commands: cooldown guard → per-item `try/catch` →
      `notify()`; delete the direct `SentClientNotification::create()` calls
      (fixes the enum bug §1.5.1); add no-email activity; print batch summary.
- [ ] Command options: `--cooldown=14`, keep `--days=60` on the lease job.

### Phase 2 — verify
- [ ] Seed one test contract expiring in ~30 days + a client with a real
      email → `php artisan reminders:contract-term` → assert:
      `email_logs` row (`CONTRACT_EXPIRY`, `status=sent`), inbox delivery,
      `sent_client_notifications` row (`channel=database`, `status=sent`),
      staff `UserNotification`s still created.
- [ ] Re-run immediately → cooldown skips (no second email).
- [ ] Client without email → `RENEWAL_REMINDER_NO_EMAIL` activity, run
      continues.
- [ ] New tests (pattern: `tests/Feature/QueuedEmailNotificationTest.php`
      + `CemeteryAdminModuleApiTest:136` style):
      - command sends notification to eligible client (assert sent once),
      - cooldown suppresses the second run,
      - no-email client is skipped + activity recorded,
      - `email_logs` type mapping resolves (`EmailLog::typeForNotification`).
- [ ] `npm run typecheck && npm run lint` if any TSX touched (likely none);
      `/usr/bin/php artisan test` (or local PHP) → full suite green.

### Phase 3 — operate
- [ ] Review schedule times in `routes/console.php` (now Manila):
      monthly lease 08:30, daily term 09:00 — confirm this is desired.
- [ ] If option A: provision `queue:work` + drain the 20-job backlog.
- [ ] Monitoring: add the renewal query to the `EMAIL_SMTP.md` playbook
      (`SELECT … WHERE email_type IN ('LEASE_RENEWAL','CONTRACT_EXPIRY') …`).
- [ ] Prod: provider swap + worker + rotation (§3.4).

---

## 5. Open decisions (need your call)

1. **Queue now or sync first?** — recommendation: **sync in command (B)**,
   flip to queued when a worker exists.
2. **Recipient:** client only, or informant too when `inquiry.email` differs?
3. **Cooldown:** 14 days default — OK? (affects how often clients hear from
   you inside the 5-month window)
4. **CTA:** office contact line only, or also link the public lot page
   `/lots/{plot}`? (no self-service renewal page exists yet)
5. **Data backfill:** how will client emails be collected (Phase 0) — CSV
   import, office re-entry, or client portal profile?
6. **Existing enum bug:** fold the fix into Phase 1 (recommended — it falls
   out of switching to `notify()` anyway) or patch the inserts separately?

---

---

## 6. Implementation record (landed 2026-09-27)

What shipped, and the decisions made while building it:

| Decision | Result |
|---|---|
| Stages | exact-day equality: `lease_expires_at = today+30` → `RENEWAL_DUE_SOON`, `= today` → `RENEWAL_EXPIRES_TODAY` (never "overdue"), `< today` → `RENEWAL_OVERDUE`. Non-overlapping by construction. |
| Notification | `app/Notifications/LeaseRenewalReminder.php` — **synchronous** (no `ShouldQueue`, spec §19), carries `status`/`days`/`fee`/`occupant`, exposes `daysRemaining()`/`daysOverdue()`. |
| `via()` order | **mail first, then `SentClientNotificationChannel`** — if SMTP fails the portal row is never written, so the cooldown can't mask the failure and tomorrow's daily run retries automatically. |
| Dedupe keys | `sent_client_notifications` `(reference_type, reference_id, type, created_at ≥ now−cooldown)`. Stage→type: due-soon `renewal`, expiry-day `renewal_expires_today`, overdue `renewal_overdue`. The overdue cooldown counts `renewal` + `renewal_overdue` but **not** `renewal_expires_today`, so the day-after-expiry first overdue email always sends (spec §5 timeline). |
| `--cooldown=14` | default, applies to client emails **and** staff-bell re-flags (staff dedupe added because the schedule became daily — without it every lease would re-notify all staff every day). `--days=60` kept (staff look-ahead; client stages always reachable via `max(days, 30)`). |
| Schedule | `routes/console.php`: `reminders:renewal` → **daily 08:30** (was monthly on the 1st). |
| Enum defect | fixed — direct `channel='manual'`/`status='queued'` inserts removed; rows now come from the channel with valid `database`/`sent`. |
| Missing email | portal row still written (house pattern), staff bell kept, `RENEWAL_REMINDER_NO_EMAIL` activity (`medium`), **not** treated as an SMTP failure. |
| Failure | per-plot `try/catch` — batch continues; `email_logs.status=failed` via the `NotificationFailed` listener (sync sends fire it, `NotificationSender.php`), plus `RENEWAL_REMINDER_MAIL_FAILED` activity (`high`), `report()` for the stack trace. |
| Logging | `EmailLog::TYPE_LEASE_RENEWAL` + `typeForNotification()`/`relatedForNotification()` (→ `Plot`) arms — free `email_logs` coverage from the existing listeners. |
| Fee source | Renewal price follows the **active ordinance**: `computeForwardRenewal` now picks the open-ended row explicitly, and `ordinanceSchedule()` ordering was fixed (`end_year IS NULL, end_year ASC` — the old `IS NOT NULL` sorted the active row *first*, so `end($rates)` returned the 2002–2013 bracket: ₱700 instead of ₱2,000 whenever the `ordinances` table was populated). Also restores correct back-rent bracketing. Regression: `ActiveOrdinanceRenewalFeeTest`. |
| Tests | `LeaseRenewalReminderTest` — all 8 spec scenarios + expiry-day-doesn't-block-next-day-overdue + stage-field unit test. Full suite **370/370**. |

Not yet done (deferred): client-email backfill (1/114 had addresses —
`RENEWAL_REMINDER_NO_EMAIL` rows are the worklist), contract-term command
email (`reminders:contract-term` still writes rows only), production
transactional provider + queue worker (§3.3/§3.4).
