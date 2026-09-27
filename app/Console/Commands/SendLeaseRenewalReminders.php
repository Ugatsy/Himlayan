<?php

namespace App\Console\Commands;

use App\Models\ActivityLog;
use App\Models\EmailLog;
use App\Models\Plot;
use App\Models\SentClientNotification;
use App\Models\User;
use App\Models\UserNotification;
use App\Notifications\LeaseRenewalReminder;
use App\Services\RentalComputationService;
use Illuminate\Console\Command;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Str;

/**
 * Lease renewal reminders, driven by lease_expires_at vs. today
 * (Asia/Manila — config/app.php timezone):
 *
 *   due_soon      lease_expires_at = today + 30 days  → RENEWAL_DUE_SOON email
 *   expires_today lease_expires_at = today            → RENEWAL_EXPIRES_TODAY email
 *   overdue       lease_expires_at <  today           → RENEWAL_OVERDUE email,
 *                                                       repeated every --cooldown days
 *
 * Stages never overlap (exact-day equality for the first two), each stage
 * deduplicates against its own sent_client_notifications type, staff keep
 * their UserNotification bell, and one failing recipient never aborts the
 * batch (see RENEWAL_EMAIL_PLAN.md).
 */
class SendLeaseRenewalReminders extends Command
{
    private const STAGE_DUE_SOON = 'due_soon';

    private const STAGE_EXPIRES_TODAY = 'expires_today';

    private const STAGE_OVERDUE = 'overdue';

    protected $signature = 'reminders:renewal
        {--days=60 : How many days ahead to flag plots for staff}
        {--cooldown=14 : Days between repeated emails for the same stage}';

    protected $description = 'Notify staff and clients when a plot lease is due for its 10-year rental renewal (30-day, expiration-day, and overdue stages)';

    public function handle(): int
    {
        $daysAhead = (int) $this->option('days');
        $cooldown = max((int) $this->option('cooldown'), 0);

        // The client 30-day stage must always be reachable regardless of the
        // staff --days window; overdue plots have no lower bound (always due).
        $windowEnd = now()->addDays(max($daysAhead, 30));

        $plots = Plot::query()
            ->whereNotNull('lease_expires_at')
            ->where('lease_expires_at', '<=', $windowEnd)
            ->with(['contracts.client'])
            ->get();

        /** @var Collection<int, User> $staffUsers */
        $staffUsers = User::where('is_active', true)
            ->whereIn('role', ['rcc', 'super_admin'])
            ->get();

        $stats = [
            self::STAGE_DUE_SOON => ['sent' => 0, 'skipped' => 0, 'no_email' => 0, 'failed' => 0],
            self::STAGE_EXPIRES_TODAY => ['sent' => 0, 'skipped' => 0, 'no_email' => 0, 'failed' => 0],
            self::STAGE_OVERDUE => ['sent' => 0, 'skipped' => 0, 'no_email' => 0, 'failed' => 0],
        ];
        $staffCreated = 0;

        foreach ($plots as $plot) {
            $stage = $this->stageFor($plot);
            $daysLeft = $this->daysLeftFor($plot);
            $fee = $this->renewalFeeFor($plot);
            $occupant = $this->occupantNameFor($plot);

            $staffCreated += $this->notifyStaff($plot, $staffUsers, $stage, $daysLeft, $fee, $occupant, $cooldown);

            if ($stage === null) {
                continue;
            }

            $status = match ($stage) {
                self::STAGE_DUE_SOON => LeaseRenewalReminder::STATUS_DUE_SOON,
                self::STAGE_EXPIRES_TODAY => LeaseRenewalReminder::STATUS_EXPIRES_TODAY,
                self::STAGE_OVERDUE => LeaseRenewalReminder::STATUS_OVERDUE,
            };
            $clientType = LeaseRenewalReminder::clientTypeForStatus($status);

            if ($this->alreadyReminded($plot, $clientType, $status, $cooldown)) {
                $stats[$stage]['skipped']++;
                continue;
            }

            $client = $plot->contracts->first()?->client;
            $hasEmail = $client !== null && filled($client->email);

            if (! $hasEmail) {
                ActivityLog::record(
                    'RENEWAL_REMINDER_NO_EMAIL',
                    'Renewals',
                    'No client email on file for plot #'.$plot->plot_number
                        .' ('.$this->stageLabel($stage).')',
                    null,
                    'medium',
                );
            }

            if ($client === null) {
                $stats[$stage]['no_email']++;
                continue;
            }

            try {
                $client->notify(new LeaseRenewalReminder($plot, $status, $daysLeft, $fee, $occupant));

                $stats[$stage][$hasEmail ? 'sent' : 'no_email']++;
            } catch (\Throwable $e) {
                // Per-recipient isolation: log the failure, keep going. The
                // mail leg runs before the portal row (notification via()),
                // so a failed send wrote nothing the cooldown could trip on —
                // tomorrow's run retries automatically.
                ActivityLog::record(
                    'RENEWAL_REMINDER_MAIL_FAILED',
                    'Renewals',
                    Str::limit(
                        'Renewal email failed for plot #'.$plot->plot_number
                            .' ['.EmailLog::classify($e).']: '.EmailLog::scrub($e->getMessage()),
                        250,
                    ),
                    null,
                    'high',
                );
                report($e);
                $stats[$stage]['failed']++;
            }
        }

        $this->printSummary($stats, $staffCreated);

        return self::SUCCESS;
    }

    /** Which (if any) renewal stage this plot is in today. Exact-day stages never overlap. */
    private function stageFor(Plot $plot): ?string
    {
        $today = now()->startOfDay();
        $expires = $plot->lease_expires_at->startOfDay();

        return match (true) {
            $expires->equalTo($today->copy()->addDays(30)) => self::STAGE_DUE_SOON,
            $expires->equalTo($today) => self::STAGE_EXPIRES_TODAY,
            $expires->lessThan($today) => self::STAGE_OVERDUE,
            default => null,
        };
    }

    /** Signed days: positive = future, 0 = today, negative = overdue. */
    private function daysLeftFor(Plot $plot): int
    {
        return (int) now()->startOfDay()->diffInDays($plot->lease_expires_at->startOfDay(), false);
    }

    private function renewalFeeFor(Plot $plot): ?float
    {
        try {
            $lotType = $plot->lot_type === 'family' ? 'family' : 'individual';
            $area = $plot->lot_type === 'family' ? (float) $plot->capacity : null;

            return (new RentalComputationService())->computeDecadeRenewal($lotType, $area);
        } catch (\Throwable $e) {
            report($e);

            return null;
        }
    }

    private function occupantNameFor(Plot $plot): ?string
    {
        return $plot->occupyingContracts()
            ->with('deceasedRecord')
            ->get()
            ->map(fn ($contract) => $contract->deceasedRecord?->full_name
                ?? $contract->deceased_name_new
                ?? $contract->deceased_name_old)
            ->filter()
            ->first();
    }

    /**
     * Cooldown/dedupe against sent_client_notifications — the record the spec
     * requires for every client notification. Each stage checks its own type
     * within the cooldown window:
     *
     *  - due_soon counts only its own rows (a fresh lease_expires_at gets a
     *    fresh 30-day reminder once the previous one is outside the window);
     *  - expires_today counts only its own rows so it can never block (or be
     *    blocked by) the neighbouring stages;
     *  - overdue counts due-soon + overdue reminders ("previous renewal
     *    reminder" per spec §5) but deliberately NOT the expiration-day
     *    notice, so the day-after-expiry first overdue email always sends,
     *    and repeat overdue mails repeat every --cooldown days.
     */
    private function alreadyReminded(Plot $plot, string $clientType, string $status, int $cooldown): bool
    {
        $types = match ($status) {
            LeaseRenewalReminder::STATUS_DUE_SOON,
            LeaseRenewalReminder::STATUS_EXPIRES_TODAY => [$clientType],
            LeaseRenewalReminder::STATUS_OVERDUE => ['renewal', 'renewal_overdue'],
        };

        return SentClientNotification::query()
            ->where('reference_type', 'plot')
            ->where('reference_id', $plot->id)
            ->whereIn('type', $types)
            ->where('created_at', '>=', now()->subDays($cooldown))
            ->exists();
    }

    /**
     * Staff bell notifications (kept from the original command). Deduped per
     * user/stage within the cooldown so the new daily schedule cannot flood
     * staff with the same lease every day; a stage change is a new title and
     * therefore a fresh flag.
     */
    private function notifyStaff(
        Plot $plot,
        Collection $staffUsers,
        ?string $stage,
        int $daysLeft,
        ?float $fee,
        ?string $occupant,
        int $cooldown,
    ): int {
        if ($staffUsers->isEmpty()) {
            return 0;
        }

        $title = match ($stage) {
            self::STAGE_EXPIRES_TODAY => 'Lease Expiring Today',
            self::STAGE_OVERDUE => 'Lease Renewal Overdue',
            default => 'Lease Renewal Due Soon',
        };

        $suffix = match ($stage) {
            self::STAGE_OVERDUE => ' (overdue)',
            self::STAGE_EXPIRES_TODAY => ' (expires today)',
            default => ' in '.max($daysLeft, 0).' days',
        };

        $feeText = $fee !== null
            ? 'Renewal fee: ₱'.number_format($fee, 2).' (10-year ordinance term).'
            : 'Renewal fee to be confirmed.';

        $body = ($occupant ?? 'the occupant').' — plot #'.$plot->plot_number
            .' lease expires '.$plot->lease_expires_at->format('M d, Y').$suffix.'. '.$feeText;

        $created = 0;

        foreach ($staffUsers as $user) {
            $recent = UserNotification::query()
                ->where('user_id', $user->id)
                ->where('title', $title)
                ->where('body', 'like', '%plot #'.$plot->plot_number.' lease%')
                ->where('created_at', '>=', now()->subDays($cooldown))
                ->exists();

            if ($recent) {
                continue;
            }

            UserNotification::create([
                'id' => 'ntf-'.(string) Str::uuid(),
                'user_id' => $user->id,
                'title' => $title,
                'body' => $body,
                'type' => 'system',
                'link' => '/admin/plots',
            ]);
            $created++;
        }

        return $created;
    }

    private function stageLabel(string $stage): string
    {
        return match ($stage) {
            self::STAGE_DUE_SOON => '30-day reminder',
            self::STAGE_EXPIRES_TODAY => 'expiration-day reminder',
            self::STAGE_OVERDUE => 'overdue reminder',
        };
    }

    /**
     * @param  array<string, array{sent: int, skipped: int, no_email: int, failed: int}>  $stats
     */
    private function printSummary(array $stats, int $staffCreated): void
    {
        $this->info('Lease Renewal Reminder Summary');
        $this->newLine();

        $sections = [
            self::STAGE_DUE_SOON => ['30-day reminders', 'Skipped'],
            self::STAGE_EXPIRES_TODAY => ['Expiration-day reminders', 'Skipped'],
            self::STAGE_OVERDUE => ['Overdue reminders', 'Skipped by cooldown'],
        ];

        foreach ($sections as $stage => [$label, $skippedLabel]) {
            $stageStats = $stats[$stage];
            $this->line($label.':');
            $this->line('  Sent: '.$stageStats['sent']);
            $this->line('  '.$skippedLabel.': '.$stageStats['skipped']);
            $this->line('  No email: '.$stageStats['no_email']);
            $this->line('  Failed: '.$stageStats['failed']);
            $this->newLine();
        }

        $total = array_sum(array_map('array_sum', $stats));

        $this->line('Total processed: '.$total);
        $this->line('Staff notifications created: '.$staffCreated);
    }
}
