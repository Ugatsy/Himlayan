<?php

namespace App\Services;

use App\Models\Client;
use App\Models\Plot;
use App\Models\SentClientNotification;
use App\Notifications\LeaseRenewalReminder;

/**
 * Shared lease-renewal reminder rules — stage selection, cooldown dedupe,
 * reminder context (days / fee / occupant), and the actual send. The
 * scheduled command (reminders:renewal) and the manual RenewalPanel endpoint
 * (POST /api/contracts/{id}/renewal-reminder) both go through this service so
 * the stage/cooldown/template rules can never drift apart.
 *
 * Stage semantics (Asia/Manila — config/app.php timezone):
 *
 *  - due_soon      exactly 30 days before lease_expires_at (also the
 *                  template used for a manual "send now" on any future date)
 *  - expires_today the expiration date itself
 *  - overdue       the day after expiration onward
 *
 * Cooldown: per stage, within --cooldown days (default 14), where overdue
 * counts a recent 30-day reminder but never the expiration-day notice — so
 * the day-after-expiry first overdue email always sends.
 */
class RenewalReminderService
{
    public const STAGE_DUE_SOON = 'due_soon';

    public const STAGE_EXPIRES_TODAY = 'expires_today';

    public const STAGE_OVERDUE = 'overdue';

    public const DEFAULT_COOLDOWN_DAYS = 14;

    /** Which (if any) scheduled renewal stage this plot is in today. Exact-day stages never overlap. */
    public function stageFor(Plot $plot): ?string
    {
        if ($plot->lease_expires_at === null) {
            return null;
        }

        $today = now()->startOfDay();
        $expires = $plot->lease_expires_at->startOfDay();

        return match (true) {
            $expires->equalTo($today->copy()->addDays(30)) => self::STAGE_DUE_SOON,
            $expires->equalTo($today) => self::STAGE_EXPIRES_TODAY,
            $expires->lessThan($today) => self::STAGE_OVERDUE,
            default => null,
        };
    }

    /**
     * Manual "send now" stage from the renewal panel: past → overdue,
     * the expiration day itself → expiration-day notice, any future date →
     * the 30-day template (content adapts to the actual days remaining).
     */
    public function statusForManualSend(Plot $plot): string
    {
        $today = now()->startOfDay();
        $expires = $plot->lease_expires_at->startOfDay();

        return match (true) {
            $expires->lessThan($today) => LeaseRenewalReminder::STATUS_OVERDUE,
            $expires->equalTo($today) => LeaseRenewalReminder::STATUS_EXPIRES_TODAY,
            default => LeaseRenewalReminder::STATUS_DUE_SOON,
        };
    }

    /** Scheduled stage → notification status constant. */
    public function statusForStage(string $stage): string
    {
        return match ($stage) {
            self::STAGE_DUE_SOON => LeaseRenewalReminder::STATUS_DUE_SOON,
            self::STAGE_EXPIRES_TODAY => LeaseRenewalReminder::STATUS_EXPIRES_TODAY,
            self::STAGE_OVERDUE => LeaseRenewalReminder::STATUS_OVERDUE,
        };
    }

    /** Signed days until lease_expires_at: positive = future, 0 = today, negative = overdue. */
    public function daysLeftFor(Plot $plot): int
    {
        return (int) now()->startOfDay()->diffInDays($plot->lease_expires_at->startOfDay(), false);
    }

    /** Forward-renewal fee (active ordinance, 10-year term) for a plot's lot type. */
    public function renewalFeeFor(Plot $plot): ?float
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

    /** Name of the deceased occupant for the reminder body, when known. */
    public function occupantNameFor(Plot $plot): ?string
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
     * sent_client_notifications types that count as "already reminded" for a
     * status — due_soon and expires_today dedupe only against their own row;
     * overdue counts 30-day + overdue rows but deliberately not the
     * expiration-day notice (so the first overdue email always sends).
     *
     * @return array<int, string>
     */
    private function relevantTypes(string $status): array
    {
        return match ($status) {
            LeaseRenewalReminder::STATUS_DUE_SOON,
            LeaseRenewalReminder::STATUS_EXPIRES_TODAY => [LeaseRenewalReminder::clientTypeForStatus($status)],
            LeaseRenewalReminder::STATUS_OVERDUE => ['renewal', 'renewal_overdue'],
        };
    }

    /** Latest client reminder relevant to $status for a plot, newest first. */
    public function latestRelevantReminder(Plot $plot, string $status): ?SentClientNotification
    {
        return SentClientNotification::query()
            ->where('reference_type', 'plot')
            ->where('reference_id', $plot->id)
            ->whereIn('type', $this->relevantTypes($status))
            ->orderByDesc('created_at')
            ->first();
    }

    /** True when $latest was sent within the cooldown window (null = never → false). */
    public function cooldownActive(?SentClientNotification $latest, int $cooldownDays = self::DEFAULT_COOLDOWN_DAYS): bool
    {
        return $latest !== null
            && $latest->created_at
            && $latest->created_at->gte(now()->subDays($cooldownDays));
    }

    /**
     * Dispatch the reminder (mail + portal legs both run through
     * LeaseRenewalReminder::via — mail first, so a transport failure writes
     * no portal row and cannot trip the cooldown).
     */
    public function send(Plot $plot, string $status, Client $client): void
    {
        $client->notify(new LeaseRenewalReminder(
            $plot,
            $status,
            $this->daysLeftFor($plot),
            $this->renewalFeeFor($plot),
            $this->occupantNameFor($plot),
        ));
    }

    /** Human label for activity-log lines. */
    public static function stageLabel(string $stage): string
    {
        return match ($stage) {
            self::STAGE_DUE_SOON => '30-day reminder',
            self::STAGE_EXPIRES_TODAY => 'expiration-day reminder',
            self::STAGE_OVERDUE => 'overdue reminder',
        };
    }
}
