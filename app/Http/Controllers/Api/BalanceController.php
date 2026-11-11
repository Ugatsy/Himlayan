<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Client;
use App\Models\Contract;
use App\Models\EmailLog;
use App\Models\SentClientNotification;
use App\Notifications\BalanceReminder;
use App\Services\RenewalReminderService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;

/**
 * Contracts → Balances tab: one row per informant (client) with what they
 * still owe, plus the reminder email.
 *
 * Amount owed per contract = unpaid balance (Contract::balanceSummary — base
 * price + additional fees − payments, the same number the workspace shows)
 * + the 10-year renewal fee under the active ordinance when the lease has
 * expired or expires within RENEWAL_WINDOW_MONTHS. Renewal fee only — no back
 * rent for the years since expiry (product decision).
 *
 * Historical imports: the importer defaults a blank amount_paid to the total,
 * so their stored balance is 0; what they owe surfaces through the renewal
 * fee. Imported rows with no price on file are flagged `needs_cleanup`
 * instead of being shown as ₱0.
 */
class BalanceController extends Controller
{
    /** Matches Contract::computeTermStatus()'s "expiring_soon" window. */
    public const RENEWAL_WINDOW_MONTHS = 5;

    private const FILTERS = ['all', 'balance', 'renewal', 'cleanup', 'noemail'];

    private const MAX_PER_PAGE = 100;

    private const MAX_BULK = 100;

    public function index(Request $request): JsonResponse
    {
        $filter = in_array($request->query('filter'), self::FILTERS, true) ? (string) $request->query('filter') : 'all';
        $q = mb_strtolower(trim((string) $request->query('q', '')));
        $perPage = max(1, min(self::MAX_PER_PAGE, (int) $request->query('per_page', '25')));

        $rows = $this->ledger();

        $stats = [
            'all' => $rows->count(),
            'balance' => $rows->where('balance_total', '>', 0)->count(),
            'renewal' => $rows->where('renewal_total', '>', 0)->count(),
            'cleanup' => $rows->where('needs_cleanup', true)->count(),
            'noemail' => $rows->where('client.email', null)->count(),
            'total_owed' => round($rows->sum('total_owed'), 2),
        ];

        $filtered = $rows
            ->filter(fn (array $r): bool => match ($filter) {
                'balance' => $r['balance_total'] > 0,
                'renewal' => $r['renewal_total'] > 0,
                'cleanup' => $r['needs_cleanup'],
                'noemail' => $r['client']['email'] === null,
                default => true,
            })
            ->filter(fn (array $r): bool => $q === '' || str_contains($r['search'], $q))
            ->values();

        $total = $filtered->count();
        $lastPage = max(1, (int) ceil($total / $perPage));
        $page = min($lastPage, max(1, (int) $request->query('page', '1')));

        return response()->json([
            'success' => true,
            'data' => $filtered->forPage($page, $perPage)
                ->map(fn (array $r): array => collect($r)->except('search')->all())
                ->values(),
            'meta' => ['current_page' => $page, 'per_page' => $perPage, 'total' => $total, 'last_page' => $lastPage],
            'stats' => $stats,
        ]);
    }

    /**
     * Email the balance reminder to one or more informants. Each id is
     * handled independently and reported back — a missing email, nothing
     * owed, the 14-day cooldown, or a transport failure skips that informant
     * without stopping the rest. Never claims an email went out when it did not.
     */
    public function remind(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'client_ids' => ['required', 'array', 'min:1', 'max:'.self::MAX_BULK],
            'client_ids.*' => ['required', 'string', 'distinct'],
        ]);

        $ledger = $this->ledger($validated['client_ids'])->keyBy('client.id');
        $reminders = app(RenewalReminderService::class);
        $sent = [];
        $skipped = [];

        foreach ($validated['client_ids'] as $clientId) {
            $row = $ledger->get($clientId);
            $client = $row === null ? null : Client::find($clientId);
            $name = $client?->full_name ?? 'Unknown informant';

            $reason = match (true) {
                $client === null || $row === null || $row['total_owed'] <= 0 => 'Nothing is owed on this account.',
                ! filled($client->email) => 'No email address on file.',
                $reminders->cooldownActive($this->latestReminder($clientId)) => 'Already reminded within the last '.RenewalReminderService::DEFAULT_COOLDOWN_DAYS.' days.',
                default => null,
            };

            if ($reason === null) {
                try {
                    $client->notify(new BalanceReminder(
                        collect($row['contracts'])->filter(fn (array $c): bool => $c['total_owed'] > 0)->values()->all(),
                        $row['total_owed'],
                    ));
                    $sent[] = ['client_id' => $clientId, 'name' => $name, 'email' => $client->email];
                    continue;
                } catch (\Throwable $e) {
                    report($e);
                    ActivityLog::record(
                        'BALANCE_REMINDER_MAIL_FAILED',
                        'Contracts',
                        Str::limit('Balance reminder to '.$name.' failed ['.EmailLog::classify($e).']: '.EmailLog::scrub($e->getMessage()), 250),
                        $request,
                        'high',
                    );
                    $reason = 'The email failed to send. Check the mail configuration and try again.';
                }
            }

            $skipped[] = ['client_id' => $clientId, 'name' => $name, 'reason' => $reason];
        }

        if ($sent !== []) {
            ActivityLog::record(
                'BALANCE_REMINDER_SENT',
                'Contracts',
                Str::limit('Sent balance reminder to '.count($sent).' informant(s): '.implode(', ', array_column($sent, 'name')), 250),
                $request,
            );
        }

        return response()->json([
            'success' => $sent !== [],
            'message' => count($sent).' reminder(s) sent'.($skipped === [] ? '.' : ', '.count($skipped).' skipped.'),
            'sent' => $sent,
            'skipped' => $skipped,
        ], $sent === [] ? 422 : 200);
    }

    /**
     * Every informant with something owed or a record to clean up.
     *
     * shortcut: builds the whole ledger in PHP (one query + a fee per lot
     * type), fine for one municipal cemetery's few thousand contracts; move
     * the aggregation into SQL if the contracts table grows past ~50k rows.
     *
     * @param  array<int, string>|null  $clientIds
     * @return Collection<int, array<string, mixed>>
     */
    private function ledger(?array $clientIds = null): Collection
    {
        $renewalCutoff = now()->startOfDay()->addMonths(self::RENEWAL_WINDOW_MONTHS);
        $reminders = app(RenewalReminderService::class);
        $feeCache = [];

        $contracts = Contract::query()
            ->where('status', '!=', Contract::STATUS_CANCELLED)
            ->whereNotNull('client_id')
            ->when($clientIds !== null, fn ($query) => $query->whereIn('client_id', $clientIds))
            ->with(['client', 'plot', 'deceasedRecord'])
            ->withSum('payments', 'amount')
            ->get();

        $lastReminders = SentClientNotification::query()
            ->where('type', BalanceReminder::TYPE)
            ->whereIn('client_id', $contracts->pluck('client_id')->unique()->all())
            ->orderByDesc('created_at')
            ->get()
            ->unique('client_id')
            ->keyBy('client_id');

        return $contracts
            ->groupBy('client_id')
            ->map(function (Collection $group) use ($renewalCutoff, $reminders, &$feeCache, $lastReminders): ?array {
                $client = $group->first()->client;
                if ($client === null) {
                    return null;
                }

                $lines = $group->map(function (Contract $contract) use ($renewalCutoff, $reminders, &$feeCache): array {
                    $money = $contract->balanceSummary();
                    $renewalDue = $contract->plot !== null
                        && $contract->expiration_date !== null
                        && $contract->expiration_date->lte($renewalCutoff);

                    $renewalFee = 0.0;
                    if ($renewalDue) {
                        $key = $contract->plot->lot_type.'|'.$contract->plot->capacity;
                        $renewalFee = $feeCache[$key] ??= (float) ($reminders->renewalFeeFor($contract->plot) ?? 0);
                    }

                    $balance = round($money['balance'], 2);

                    return [
                        'id' => $contract->id,
                        'contract_number' => $contract->contract_number,
                        'deceased_name' => $contract->deceasedRecord?->full_name ?? $contract->deceased_name_new ?? $contract->deceased_name_old,
                        'plot_number' => $contract->plot?->plot_number,
                        'expiration_date' => $contract->expiration_date?->toDateString(),
                        'total_due' => round($money['total_due'], 2),
                        'amount_paid' => round($money['amount_paid'], 2),
                        'balance' => $balance,
                        'renewal_fee' => $renewalFee,
                        'total_owed' => round($balance + $renewalFee, 2),
                        'is_historical' => $contract->import_batch_id !== null,
                        'needs_cleanup' => $contract->import_batch_id !== null && $money['total_amount'] <= 0,
                    ];
                })->values();

                $owing = $lines->filter(fn (array $l): bool => $l['total_owed'] > 0 || $l['needs_cleanup']);
                if ($owing->isEmpty()) {
                    return null;
                }

                $last = $lastReminders->get($client->id);

                return [
                    'client' => [
                        'id' => $client->id,
                        'full_name' => $client->full_name,
                        'email' => filled($client->email) ? $client->email : null,
                        'contact_number' => $client->contact_number,
                    ],
                    'contracts' => $owing->values()->all(),
                    'balance_total' => round($owing->sum('balance'), 2),
                    'renewal_total' => round($owing->sum('renewal_fee'), 2),
                    'total_owed' => round($owing->sum('total_owed'), 2),
                    'needs_cleanup' => $owing->contains('needs_cleanup', true),
                    'last_reminder' => $last === null ? null : [
                        'status' => $last->status,
                        'sent_at' => $last->created_at->toIso8601String(),
                    ],
                    'search' => mb_strtolower(implode(' ', [
                        $client->full_name,
                        ...$owing->pluck('deceased_name')->all(),
                        ...$owing->pluck('contract_number')->all(),
                        ...$owing->pluck('plot_number')->all(),
                    ])),
                ];
            })
            ->filter()
            ->sortByDesc('total_owed')
            ->values();
    }

    private function latestReminder(string $clientId): ?SentClientNotification
    {
        return SentClientNotification::query()
            ->where('client_id', $clientId)
            ->where('type', BalanceReminder::TYPE)
            ->orderByDesc('created_at')
            ->first();
    }
}
