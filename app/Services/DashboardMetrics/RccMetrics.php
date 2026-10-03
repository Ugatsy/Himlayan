<?php

namespace App\Services\DashboardMetrics;

use App\Models\ActivityLog;
use App\Models\Burial;
use App\Models\Contract;
use App\Models\Inquiry;
use App\Models\InstallmentSchedule;
use App\Models\Payment;
use App\Models\Plot;
use App\Services\ContractWorkspaceService;
use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Illuminate\Support\Carbon;

/**
 * RCC (Records & Cemetery Clerk) dashboard metrics.
 *
 * Contract workflow is NEVER re-derived here. Queue membership comes from
 * {@see ContractWorkspaceService::nextActionFor()}, which is the same
 * cascade that drives the contract workspace and the NextActionBadge — so a
 * contract appears in exactly one queue here and shows the same badge the
 * clerk will see when they open it. Renewal eligibility comes from
 * {@see Contract::scopeRenewable()}, the query mirror of canRenew().
 *
 * Plot occupancy uses {@see Plot::scopeWherePlotStatus} rather than the
 * denormalised plots.status cache.
 */
class RccMetrics
{
    /**
     * Queue rows shown on the dashboard "Needs attention" list, in workflow
     * order. Each key is a next_action key from ContractWorkspaceService.
     *
     * @var list<array{key: string, label: string, description: string, severity: string}>
     */
    public const QUEUES = [
        ['key' => 'edit_contract', 'label' => 'Complete contract', 'description' => 'Missing client or deceased information', 'severity' => 'urgent'],
        ['key' => 'assign_plot', 'label' => 'Assign plot', 'description' => 'Contract has no cemetery plot yet', 'severity' => 'urgent'],
        ['key' => 'record_payment', 'label' => 'Record payment', 'description' => 'Computed rental awaiting collection', 'severity' => 'today'],
        ['key' => 'generate_contract', 'label' => 'Generate contract', 'description' => 'Paid — printable contract not generated', 'severity' => 'today'],
        ['key' => 'approve_treasurer', 'label' => 'Treasurer approval', 'description' => 'Awaiting treasurer signature', 'severity' => 'today'],
        ['key' => 'approve_mayor', 'label' => 'Mayor approval', 'description' => 'Awaiting mayor signature', 'severity' => 'next'],
        ['key' => 'finalize_release', 'label' => 'Ready for release', 'description' => 'Approved — issue to client', 'severity' => 'next'],
        ['key' => 'renew', 'label' => 'Renew contract', 'description' => 'Renewal period available', 'severity' => 'next'],
    ];

    /**
     * How many contract rows to inline under each queue.
     */
    public const QUEUE_PREVIEW = 3;

    /**
     * How many rows in the "most urgent contracts" table.
     */
    public const URGENT_PREVIEW = 8;

    /**
     * Window for the upcoming-interments list.
     */
    public const INTERMENT_WINDOW_DAYS = 14;

    public function __construct(
        private readonly ContractWorkspaceService $workspace,
    ) {}

    /**
     * Headline operational counts. All are genuine aggregates; a real zero
     * is returned as 0.
     *
     * @return array<string, mixed>
     */
    public function summary(): array
    {
        $totalPlots = Plot::count();
        $availablePlots = Plot::whereAvailable()->count();
        $occupiedPlots = Plot::whereOccupied()->count();
        $fullPlots = Plot::whereFull()->count();

        return [
            // ── Contract queues ──────────────────────────────────────────
            // Open work = every status that is not terminal. draft and
            // for_plot_assignment are genuine queues.
            'needsAction' => Contract::whereNotIn('status', [
                Contract::STATUS_RELEASED,
                Contract::STATUS_CANCELLED,
            ])->count(),
            'awaitingPlot' => Contract::whereNull('assignment_status')
                ->whereNull('plot_id')
                ->count(),
            // The payable window enforced by PaymentController::store().
            'awaitingPayment' => Contract::where('balance_remaining', '>', 0)
                ->whereIn('status', [
                    Contract::STATUS_RENTAL_COMPUTED,
                    Contract::STATUS_PENDING_APPROVAL,
                ])->count(),
            'awaitingApproval' => Contract::where('status', Contract::STATUS_PENDING_APPROVAL)->count(),
            'readyForRelease' => Contract::where('status', Contract::STATUS_APPROVED)->count(),
            'renewalsDue' => Contract::renewable()->count(),

            // ── Contract ledger ──────────────────────────────────────────
            'totalContracts' => Contract::count(),
            'releasedContracts' => Contract::where('status', Contract::STATUS_RELEASED)->count(),
            'cancelledContracts' => Contract::where('status', Contract::STATUS_CANCELLED)->count(),

            // ── Plot inventory (live contract relationships) ─────────────
            'totalPlots' => $totalPlots,
            'availablePlots' => $availablePlots,
            'occupiedPlots' => $occupiedPlots,
            'fullPlots' => $fullPlots,
            'occupancyRate' => $totalPlots > 0
                ? (int) round((($occupiedPlots + $fullPlots) / $totalPlots) * 100)
                : 0,

            // ── Money ────────────────────────────────────────────────────
            'totalRevenue' => (float) Payment::sum('amount'),
            'collectedThisMonth' => (float) Payment::whereBetween('payment_date', [
                Carbon::now()->startOfMonth()->toDateString(),
                Carbon::now()->endOfMonth()->toDateString(),
            ])->sum('amount'),
            'outstandingBalance' => (float) Contract::where('balance_remaining', '>', 0)
                ->whereNotIn('status', [Contract::STATUS_CANCELLED])
                ->sum('balance_remaining'),
            'totalPayments' => Payment::count(),

            // ── Interments ───────────────────────────────────────────────
            'scheduledBurials' => Burial::where('burial_status', 'scheduled')->count(),
            'completedBurials' => Burial::where('burial_status', 'completed')->count(),
            'upcomingBurials' => Burial::where('burial_status', 'scheduled')
                ->whereDate('burial_date', '>=', Carbon::now()->toDateString())
                ->whereDate('burial_date', '<=', Carbon::now()->addDays(self::INTERMENT_WINDOW_DAYS)->toDateString())
                ->count(),

            // ── Inquiries (ticket semantics) ─────────────────────────────
            // whereDoesntHave('contract') mirrors InquiryController::index:
            // once an inquiry becomes a contract it belongs to the Contracts
            // module and leaves this queue. Counting status alone would
            // report already-converted work as outstanding.
            'pendingInquiries' => Inquiry::where('status', 'pending')
                ->whereDoesntHave('contract')
                ->count(),
            'openInquiries' => Inquiry::whereDoesntHave('contract')->count(),

            // ── Instalments ──────────────────────────────────────────────
            // Deliberately `!= 'paid'` rather than the scheduler's exact-day
            // `= 'unpaid'`, so partially-paid schedules stay visible.
            'installmentsDue' => InstallmentSchedule::where('status', '!=', 'paid')
                ->whereDate('due_date', '<=', Carbon::now()->addDays(3)->toDateString())
                ->count(),

            // ── Historical import backlog ─────────────────────────────────
            'importedUnassigned' => Contract::whereNotNull('import_batch_id')
                ->whereNull('assignment_status')
                ->whereNull('plot_id')
                ->count(),
        ];
    }

    /**
     * Work queues grouped by the workspace's own next-action cascade.
     *
     * Loads open contracts once with the relations nextActionFor() needs,
     * then lets the service classify them. Rules are not restated here.
     *
     * @return list<array{key: string, label: string, description: string, severity: string, count: int, contracts: list<array<string, mixed>>}>
     */
    public function queues(): array
    {
        /** @var EloquentCollection<int, Contract> $open */
        $open = Contract::query()
            ->whereNotIn('status', [Contract::STATUS_RELEASED, Contract::STATUS_CANCELLED])
            ->with(['client', 'plot', 'deceasedRecord', 'payments', 'importBatch'])
            ->orderBy('created_at')
            ->get();

        /** @var array<string, list<array<string, mixed>>> $grouped */
        $grouped = [];
        foreach ($open as $contract) {
            $next = $this->workspace->nextActionFor($contract);
            if ($next === null) {
                continue;
            }
            $grouped[$next['key']][] = $this->presentContract($contract, $next);
        }

        $queues = [];
        foreach (self::QUEUES as $queue) {
            $rows = $grouped[$queue['key']] ?? [];
            $queues[] = [
                'key' => $queue['key'],
                'label' => $queue['label'],
                'description' => $queue['description'],
                'severity' => $queue['severity'],
                'count' => count($rows),
                'contracts' => array_slice($rows, 0, self::QUEUE_PREVIEW),
            ];
        }

        return $queues;
    }

    /**
     * The oldest open contracts, each with the single next step the clerk
     * must take. Oldest-first is the ordering: the longest-waiting contract
     * is the one that has been stalled longest.
     *
     * @return list<array<string, mixed>>
     */
    public function mostUrgentContracts(int $limit = self::URGENT_PREVIEW): array
    {
        /** @var EloquentCollection<int, Contract> $open */
        $open = Contract::query()
            ->whereNotIn('status', [Contract::STATUS_RELEASED, Contract::STATUS_CANCELLED])
            ->with(['client', 'plot', 'deceasedRecord', 'payments', 'importBatch'])
            ->orderBy('created_at')
            ->limit($limit)
            ->get();

        $rows = [];
        foreach ($open as $contract) {
            $rows[] = $this->presentContract($contract, $this->workspace->nextActionFor($contract));
        }

        return $rows;
    }

    /**
     * Interments scheduled inside the window, with a human-readable plot
     * number (plot_id is an internal ULID and must never be rendered raw).
     *
     * @return list<array<string, mixed>>
     */
    public function upcomingInterments(int $days = self::INTERMENT_WINDOW_DAYS): array
    {
        return Burial::query()
            ->where('burial_status', 'scheduled')
            ->whereDate('burial_date', '>=', Carbon::now()->toDateString())
            ->whereDate('burial_date', '<=', Carbon::now()->addDays($days)->toDateString())
            ->with('plot')
            ->orderBy('burial_date')
            ->limit(12)
            ->get()
            ->map(fn (Burial $burial): array => [
                'id' => $burial->id,
                'deceased_name' => $burial->deceased_name,
                'burial_date' => $burial->burial_date?->toDateString(),
                'plot_number' => $burial->plot?->plot_number,
                'section' => $burial->section,
                'burial_status' => $burial->burial_status,
            ])
            ->all();
    }

    /**
     * Unconverted inquiries awaiting a response, oldest first.
     *
     * @return list<array<string, mixed>>
     */
    public function pendingInquiries(int $limit = 6): array
    {
        return Inquiry::query()
            ->where('status', 'pending')
            ->whereDoesntHave('contract')
            ->orderBy('created_at')
            ->limit($limit)
            ->get()
            ->map(fn (Inquiry $inquiry): array => [
                'id' => $inquiry->id,
                'full_name' => $inquiry->inquirer_full_name ?? $inquiry->full_name ?? '',
                'contact_number' => $inquiry->contact_number,
                'cemetery_name' => $inquiry->cemetery_name,
                'created_at' => $inquiry->created_at?->toDateTimeString(),
            ])
            ->all();
    }

    /**
     * Recent activity from the modules an RCC clerk actually touches. The
     * Super Admin dashboard keeps the global trail; this is the operational
     * slice.
     *
     * @return list<array<string, mixed>>
     */
    public function recentActivity(int $limit = 8): array
    {
        return ActivityLog::query()
            ->whereIn('module', ['Contracts', 'Payments', 'Burials', 'Inquiries', 'Profile'])
            ->orderByDesc('created_at')
            ->limit($limit)
            ->get()
            ->map(fn (ActivityLog $log): array => [
                'id' => $log->id,
                'action' => $log->action,
                'module' => $log->module,
                'description' => $log->description,
                'user_email' => $log->user_email,
                'risk_level' => $log->risk_level,
                'created_at' => $log->created_at?->toDateTimeString(),
            ])
            ->all();
    }

    /**
     * @param  array<string, mixed>|null  $next
     * @return array<string, mixed>
     */
    private function presentContract(Contract $contract, ?array $next): array
    {
        return [
            'id' => $contract->id,
            'contract_number' => $contract->contract_number,
            'client_name' => $contract->client?->full_name ?? null,
            'plot_number' => $contract->plot?->plot_number,
            'status' => $contract->status,
            'total_amount' => (float) $contract->total_amount,
            'balance_remaining' => (float) $contract->balance_remaining,
            'is_imported' => $contract->import_batch_id !== null,
            'next_action' => $next,
        ];
    }
}
