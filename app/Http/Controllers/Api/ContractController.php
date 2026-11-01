<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\StoreContractRequest;
use App\Models\ActivityLog;
use App\Models\BurialPermit;
use App\Models\Contract;
use App\Models\ContractAdditionalFee;
use App\Models\DeceasedRecord;
use App\Models\EmailLog;
use App\Models\Inquiry;
use App\Models\Payment;
use App\Models\Plot;
use App\Models\SentClientNotification;
use App\Models\User;
use App\Notifications\ContractApproved;
use App\Notifications\ContractReleased;
use App\Notifications\LeaseRenewalReminder;
use App\Services\InquiryToContractMapper;
use App\Services\ContractDocumentEmailService;
use App\Services\ContractDocumentService;
use App\Services\ContractWorkspaceService;
use App\Services\RenewalReminderService;
use App\Services\RentalComputationService;
use App\Support\Money;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class ContractController extends Controller
{
    /** Rows returned per page unless the caller asks for more (or all). */
    private const DEFAULT_PER_PAGE = 25;

    private const MAX_PER_PAGE = 100;

    /** Status groups the contracts tab chips filter on — one CASE expression, used for both stats and filters so they can never drift. */
    private const GROUPED_STATUS_SQL = "CASE
        WHEN status = 'cancelled' THEN 'cancelled'
        WHEN status = 'for_plot_assignment' THEN 'plot'
        WHEN status = 'draft' AND plot_id IS NULL THEN 'plot'
        WHEN status = 'draft' THEN 'contract'
        WHEN status IN ('permit_issued', 'rental_computed') THEN 'payment'
        WHEN status = 'paid' THEN 'print'
        WHEN status = 'pending_approval' THEN 'approval'
        WHEN status IN ('approved', 'released') THEN 'release'
        ELSE 'contract'
    END";

    private const RENEWAL_NOTICE_TYPES = ['renewal', 'renewal_expires_today', 'renewal_overdue'];

    /**
     * Paginated contracts list for the RCC workspace.
     *
     * Query params: page, per_page (25 default, 100 max, "all" for full
     * exports), q, status, tab (contracts|renewal), renewal (renewal chip).
     * Returns a unified {source, data} row array (inquiries sort first,
     * mirroring the old client-side merge), pagination meta, and a stats
     * block so the status/renewal chips stay accurate without shipping the
     * whole table to the browser.
     */
    public function index(Request $request): JsonResponse
    {
        $q = trim((string) $request->query('q', ''));
        $status = (string) $request->query('status', 'all');
        if (! in_array($status, ['all', 'inquiry', 'contract', 'plot', 'payment', 'print', 'approval', 'release', 'cancelled'], true)) {
            $status = 'all';
        }
        $tab = $request->query('tab') === 'renewal' ? 'renewal' : 'contracts';
        $renewalFilter = (string) $request->query('renewal', 'all');

        $perPageParam = (string) $request->query('per_page', (string) self::DEFAULT_PER_PAGE);
        $perPage = $perPageParam === 'all'
            ? null
            : max(1, min(self::MAX_PER_PAGE, (int) $perPageParam));

        $wantsInquiries = $tab === 'contracts' && ($status === 'all' || $status === 'inquiry');
        $wantsContracts = $status !== 'inquiry';

        $inquiryTotal = 0;
        $inquiryQuery = null;
        if ($wantsInquiries) {
            $inquiryQuery = $this->inquiryListQuery($q);
            $inquiryTotal = $inquiryQuery->count();
        }

        $contractTotal = 0;
        $contractQuery = null;
        if ($wantsContracts) {
            $contractQuery = $this->contractListQuery($q, $status, $tab, $renewalFilter);
            $contractTotal = $contractQuery->count();
        }

        $total = $inquiryTotal + $contractTotal;
        $lastPage = $perPage === null ? 1 : max(1, (int) ceil($total / $perPage));
        $page = min($lastPage, max(1, (int) $request->query('page', '1')));
        $offset = $perPage === null ? 0 : ($page - 1) * $perPage;

        // Inquiries occupy the first window slots (status=all) — same visual
        // order the old client-side merge produced.
        $rows = [];
        if ($inquiryQuery !== null) {
            $slice = $perPage === null ? $inquiryQuery : $inquiryQuery->skip($offset)->take($perPage);
            $rows = $this->mapInquiryRows($slice->get());
        }

        if ($contractQuery !== null && ($perPage === null || count($rows) < $perPage)) {
            $remaining = $perPage === null ? null : $perPage - count($rows);
            $contractOffset = $perPage === null ? 0 : max(0, $offset - $inquiryTotal);
            $slice = $contractQuery
                ->with(['client', 'plot', 'deceasedRecord', 'payments', 'deceasedRecords', 'importBatch.user']);
            if ($remaining !== null) {
                $slice = $slice->skip($contractOffset)->take($remaining);
            }
            $contracts = $slice->get();
            $this->backfillMissingContractNumbers($contracts);
            $rows = array_merge($rows, $this->mapContractRows($contracts));
        }

        return response()->json([
            'success' => true,
            'data' => $rows,
            'meta' => [
                'current_page' => $page,
                'per_page' => $perPage ?? $total,
                'total' => $total,
                'last_page' => $lastPage,
            ],
            'stats' => $this->listStats(),
        ]);
    }

    /**
     * One contract in the same slim shape the list rows carry — the
     * workspace and deep-links refetch a single row here instead of
     * downloading the whole list after every action.
     */
    public function show(Contract $contract): JsonResponse
    {
        $contract->load(['client', 'plot', 'deceasedRecord', 'payments', 'deceasedRecords', 'importBatch.user']);
        $this->backfillMissingContractNumbers(new Collection([$contract]));

        $feeCache = [];
        $renewalNotices = $this->renewalNoticesFor([$contract->plot_id]);
        $this->enrichContract($contract, $renewalNotices, $feeCache);

        return response()->json(['success' => true, 'data' => $this->toContractListItem($contract)]);
    }

    /**
     * Chip counts over the WHOLE table (search-independent, matching how the
     * old client-side counts behaved). Built from the same query helpers the
     * list filters use, so a chip and its filtered list can never disagree.
     */
    private function listStats(): array
    {
        // Aggregate on the real columns, not the CASE expression: MySQL's
        // ONLY_FULL_GROUP_BY rejects a multi-line CASE in GROUP BY, while a
        // select-list alias is not portable to every engine. The fold below
        // mirrors GROUPED_STATUS_SQL (pinned by ContractIndexStatsTest).
        $grouped = Contract::query()
            ->select('status', 'plot_id', DB::raw('COUNT(*) AS n'))
            ->groupBy('status', 'plot_id')
            ->get();

        $statusCounts = array_fill_keys(['contract', 'plot', 'payment', 'print', 'approval', 'release', 'cancelled'], 0);
        foreach ($grouped as $row) {
            $statusCounts[self::groupedStatusOf($row->status, $row->plot_id)] += (int) $row->n;
        }

        $renewals = [
            'expiring' => $this->renewalBaseQuery()->where('term_status', 'expiring_soon')->count(),
            'expired' => $this->renewalBaseQuery()->where('term_status', 'expired')->count(),
        ];
        $renewals['all'] = $renewals['expiring'] + $renewals['expired'];
        $renewals['ready'] = $this->applyRenewalReady($this->renewalBaseQuery())->count();
        $renewals['locked'] = $this->applyRenewalLocked($this->renewalBaseQuery())->count();
        $renewals['unreminded'] = $this->applyRenewalUnreminded($this->renewalBaseQuery())->count();
        $renewals['noemail'] = $this->applyRenewalNoEmail($this->renewalBaseQuery())->count();

        $inquiryCount = Inquiry::query()->whereDoesntHave('contract')->count();

        return [
            'all' => array_sum($statusCounts) + $inquiryCount,
            'inquiry' => $inquiryCount,
            ...$statusCounts,
            'renewals' => $renewals,
        ];
    }

    /**
     * PHP mirror of GROUPED_STATUS_SQL — MySQL rejects that CASE in
     * GROUP BY, so stats aggregate on (status, plot_id) and fold here.
     * ContractIndexStatsTest pins the two definitions together.
     */
    private static function groupedStatusOf(string $status, ?string $plotId): string
    {
        return match (true) {
            $status === 'cancelled' => 'cancelled',
            $status === 'for_plot_assignment' => 'plot',
            $status === 'draft' && $plotId === null => 'plot',
            $status === 'draft' => 'contract',
            in_array($status, ['permit_issued', 'rental_computed'], true) => 'payment',
            $status === 'paid' => 'print',
            $status === 'pending_approval' => 'approval',
            in_array($status, ['approved', 'released'], true) => 'release',
            default => 'contract',
        };
    }

    /** Base set of the Renewals tab: non-cancelled with an expiring/expired term. */
    private function renewalBaseQuery(): Builder
    {
        return Contract::query()
            ->where('status', '!=', 'cancelled')
            ->whereIn('term_status', ['expiring_soon', 'expired']);
    }

    /** Ready to renew: 10-year gate passed, and (current cycle approved/released, or historical import with a plot). */
    private function applyRenewalReady(Builder $query): Builder
    {
        return $query
            ->where(function (Builder $q) {
                $q->whereNull('contract_date')
                    ->orWhere('contract_date', '<=', now()->subYears(Contract::RENEWAL_YEARS)->toDateString());
            })
            ->where(function (Builder $q) {
                $q->whereIn('status', [Contract::STATUS_APPROVED, Contract::STATUS_RELEASED])
                    ->orWhere(function (Builder $historical) {
                        $historical->whereNotNull('import_batch_id')
                            ->whereNull('workflow_reset_at')
                            ->whereNotNull('plot_id');
                    });
            });
    }

    /** Locked: the 10-year gate date is still in the future. */
    private function applyRenewalLocked(Builder $query): Builder
    {
        return $query
            ->whereNotNull('contract_date')
            ->where('contract_date', '>', now()->subYears(Contract::RENEWAL_YEARS)->toDateString());
    }

    /** Not yet reminded: no renewal notice has ever been recorded for the plot (or the contract has no plot). */
    private function applyRenewalUnreminded(Builder $query): Builder
    {
        return $query->where(function (Builder $q) {
            $q->whereNull('plot_id')
                ->orWhereNotExists(function (QueryBuilder $sub) {
                    $sub->selectRaw('1')
                        ->from('sent_client_notifications')
                        ->whereColumn('sent_client_notifications.reference_id', 'contracts.plot_id')
                        ->where('sent_client_notifications.reference_type', 'plot')
                        ->whereIn('sent_client_notifications.type', self::RENEWAL_NOTICE_TYPES);
                });
        });
    }

    /** No email on file: the client row is missing or has an empty address. */
    private function applyRenewalNoEmail(Builder $query): Builder
    {
        return $query->whereDoesntHave('client', function (Builder $client) {
            $client->whereNotNull('email')->where('email', '!=', '');
        });
    }

    private function applyRenewalFilter(Builder $query, string $filter): void
    {
        switch ($filter) {
            case 'expiring':
                $query->where('term_status', 'expiring_soon');
                break;
            case 'expired':
                $query->where('term_status', 'expired');
                break;
            case 'ready':
                $this->applyRenewalReady($query);
                break;
            case 'locked':
                $this->applyRenewalLocked($query);
                break;
            case 'unreminded':
                $this->applyRenewalUnreminded($query);
                break;
            case 'noemail':
                $this->applyRenewalNoEmail($query);
                break;
        }
    }

    private function contractListQuery(string $q, string $status, string $tab, string $renewalFilter): Builder
    {
        $query = Contract::query()->orderByDesc('created_at')->orderByDesc('id');

        if ($q !== '') {
            $like = '%'.mb_strtolower($q).'%';
            $query->where(function (Builder $w) use ($like) {
                $w->whereRaw('LOWER(COALESCE(contract_number, \'\')) LIKE ?', [$like])
                    ->orWhereHas('client', function (Builder $client) use ($like) {
                        $client->where(function (Builder $name) use ($like) {
                            $name->whereRaw('LOWER(COALESCE(first_name, \'\')) LIKE ?', [$like])
                                ->orWhereRaw('LOWER(COALESCE(last_name, \'\')) LIKE ?', [$like])
                                ->orWhereRaw('LOWER(COALESCE(full_name, \'\')) LIKE ?', [$like])
                                ->orWhereRaw('LOWER(COALESCE(contact_number, \'\')) LIKE ?', [$like]);
                        });
                    })
                    ->orWhereHas('plot', function (Builder $plot) use ($like) {
                        $plot->whereRaw('LOWER(COALESCE(plot_number, \'\')) LIKE ?', [$like]);
                    })
                    ->orWhereRaw('LOWER(COALESCE(deceased_name_new, \'\')) LIKE ?', [$like])
                    ->orWhereRaw('LOWER(COALESCE(deceased_name_old, \'\')) LIKE ?', [$like])
                    ->orWhereHas('deceasedRecord', function (Builder $deceased) use ($like) {
                        $deceased->whereRaw('LOWER(COALESCE(full_name, \'\')) LIKE ?', [$like]);
                    });
            });
        }

        if ($tab === 'renewal') {
            $query->where('status', '!=', 'cancelled')
                ->whereIn('term_status', ['expiring_soon', 'expired']);
            $this->applyRenewalFilter($query, $renewalFilter);
        } elseif ($status !== 'all') {
            // Same CASE expression as the stats fold — filter and chip
            // counts are computed from one definition of each group.
            $query->whereRaw('('.self::GROUPED_STATUS_SQL.') = ?', [$status]);
        }

        return $query;
    }

    private function inquiryListQuery(string $q): Builder
    {
        // Ticket semantics (same as InquiryController::index): an inquiry
        // leaves the queue once it has been converted into a contract.
        $query = Inquiry::query()
            ->with(['client', 'plot'])
            ->whereDoesntHave('contract')
            ->orderByDesc('created_at')
            ->orderByDesc('id');

        if ($q !== '') {
            $like = '%'.mb_strtolower($q).'%';
            $query->where(function (Builder $w) use ($like) {
                $w->whereRaw('LOWER(COALESCE(inquirer_first_name, \'\')) LIKE ?', [$like])
                    ->orWhereRaw('LOWER(COALESCE(inquirer_last_name, \'\')) LIKE ?', [$like])
                    ->orWhereRaw('LOWER(COALESCE(full_name, \'\')) LIKE ?', [$like])
                    ->orWhereRaw('LOWER(COALESCE(contact_number, \'\')) LIKE ?', [$like])
                    ->orWhereRaw('LOWER(COALESCE(deceased_name, \'\')) LIKE ?', [$like])
                    ->orWhereRaw('LOWER(COALESCE(deceased_first_name, \'\')) LIKE ?', [$like])
                    ->orWhereRaw('LOWER(COALESCE(deceased_last_name, \'\')) LIKE ?', [$like])
                    ->orWhereHas('plot', function (Builder $plot) use ($like) {
                        $plot->whereRaw('LOWER(COALESCE(plot_number, \'\')) LIKE ?', [$like]);
                    });
            });
        }

        return $query;
    }

    /**
     * Legacy rows can arrive without a contract number (imports). The old
     * index() invented numbers from the row's position in the full table —
     * unsafe under pagination, so sequence off the table size instead and
     * skip anything already taken.
     */
    private function backfillMissingContractNumbers(Collection $contracts): void
    {
        $missing = $contracts->filter(fn (Contract $contract) => blank($contract->contract_number));
        if ($missing->isEmpty()) {
            return;
        }

        $sequence = 1000 + Contract::query()->count();
        foreach ($missing as $contract) {
            do {
                $candidate = 'HMC-2026-'.($sequence++);
            } while (Contract::query()->where('contract_number', $candidate)->exists());

            $contract->contract_number = $candidate;
            $contract->save();
            $contract->computeTermStatus();
        }
    }

    /** Latest renewal reminder per plot for the given plot ids (batched — one query, never N+1). */
    private function renewalNoticesFor(array $plotIds): Collection
    {
        $plotIds = array_values(array_filter($plotIds));
        if ($plotIds === []) {
            return collect();
        }

        return SentClientNotification::query()
            ->where('reference_type', 'plot')
            ->whereIn('reference_id', $plotIds)
            ->whereIn('type', self::RENEWAL_NOTICE_TYPES)
            ->orderByDesc('created_at')
            ->get()
            ->groupBy('reference_id');
    }

    /**
     * Authoritative next action + renewal payload for one contract —
     * same rules as the workspace, no client-side status derivation.
     *
     * @param  Collection<int, Collection<int, SentClientNotification>>  $renewalNotices
     * @param  array<string, float>  $feeCache
     */
    private function enrichContract(Contract $contract, Collection $renewalNotices, array &$feeCache): void
    {
        $workspaceService = app(ContractWorkspaceService::class);

        $contract->next_action = $workspaceService->nextActionFor($contract);

        // Renewal-tab payload (server-computed — the UI never derives the
        // gate or eligibility): 10-year availability date, eligibility,
        // and the forward-renewal fee (memoized per lot-type/area combo).
        $contract->renewal_available_at = $contract->renewalAvailableAt()?->toDateString();
        $contract->can_renew = $workspaceService->canRenew($contract);
        $contract->renewal_fee = $this->renewalFeeAmount($contract, $feeCache);

        $notice = $contract->plot_id ? $renewalNotices->get($contract->plot_id)?->first() : null;
        $contract->renewal_email = $notice === null ? null : [
            'type' => $notice->type,
            'status' => $notice->status,
            'sent_at' => $notice->created_at->toIso8601String(),
            'email_on_file' => filled($contract->client?->email),
        ];
    }

    /**
     * @param  Collection<int, Collection<int, SentClientNotification>>  $renewalNotices
     * @return array<int, array{source: string, data: array<string, mixed>}>
     */
    private function mapContractRows(Collection $contracts): array
    {
        $feeCache = [];
        $renewalNotices = $this->renewalNoticesFor($contracts->pluck('plot_id')->all());

        return $contracts->map(function (Contract $contract) use ($renewalNotices, &$feeCache) {
            $this->enrichContract($contract, $renewalNotices, $feeCache);

            return ['source' => 'contract', 'data' => $this->toContractListItem($contract)];
        })->all();
    }

    /**
     * Slim list shape: every scalar the tables/reports read plus curated
     * relation subsets. No Plot $appends, no payments/deceased collections —
     * those were the N+1 and the multi-MB payload.
     *
     * @return array<string, mixed>
     */
    private function toContractListItem(Contract $contract): array
    {
        return [
            'id' => $contract->id,
            'contract_number' => $contract->contract_number,
            'status' => $contract->status,
            'term_status' => $contract->term_status,
            'contract_date' => $contract->contract_date?->toDateString(),
            'commencement_date' => $contract->commencement_date?->toDateString(),
            'expiration_date' => $contract->expiration_date?->toDateString(),
            'original_commencement_date' => $contract->original_commencement_date?->toDateString(),
            'original_expiration_date' => $contract->original_expiration_date?->toDateString(),
            'total_amount' => $contract->total_amount,
            'amount_paid' => $contract->amount_paid,
            'balance_remaining' => $contract->balance_remaining,
            'additional_fees_total' => $contract->additional_fees_total,
            'or_number' => $contract->or_number,
            'date_paid' => $contract->date_paid?->toDateString(),
            'payment_type' => $contract->payment_type,
            'contract_type' => $contract->contract_type,
            'lot_type' => $contract->lot_type,
            'lot_view' => $contract->lot_view,
            'lot_count' => $contract->lot_count,
            'space_number' => $contract->space_number,
            'location' => $contract->location,
            'legacy_plot_location' => $contract->legacy_plot_location,
            'deceased_name_new' => $contract->deceased_name_new,
            'deceased_name_old' => $contract->deceased_name_old,
            'died_on_new' => $contract->died_on_new?->toDateString(),
            'died_on_old' => $contract->died_on_old?->toDateString(),
            'born_on_new' => $contract->born_on_new?->toDateString(),
            'client_id' => $contract->client_id,
            'plot_id' => $contract->plot_id,
            'inquiry_id' => $contract->inquiry_id,
            'import_batch_id' => $contract->import_batch_id,
            'workflow_reset_at' => $contract->workflow_reset_at?->toIso8601String(),
            'renewal_count' => $contract->renewal_count,
            'prepared_by_name' => $contract->prepared_by_name,
            'approved_by_treasurer_at' => $contract->approved_by_treasurer_at?->toIso8601String(),
            'approved_by_mayor_at' => $contract->approved_by_mayor_at?->toIso8601String(),
            'client' => $contract->client === null ? null : [
                'id' => $contract->client->id,
                'first_name' => $contract->client->first_name,
                'last_name' => $contract->client->last_name,
                'middle_name' => $contract->client->middle_name,
                'full_name' => $contract->client->full_name,
                'contact_number' => $contract->client->contact_number,
                'email' => $contract->client->email,
                'address' => $contract->client->address,
                'address_no' => $contract->client->address_no,
                'street' => $contract->client->street,
                'barangay' => $contract->client->barangay,
                'municipality' => $contract->client->municipality,
            ],
            'plot' => $contract->plot === null ? null : [
                'id' => $contract->plot->id,
                'plot_number' => $contract->plot->plot_number,
                'section' => $contract->plot->section,
                'lot_type' => $contract->plot->lot_type,
                'capacity' => $contract->plot->capacity,
            ],
            'deceased_record' => $contract->deceased_record === null ? null : [
                'full_name' => $contract->deceased_record->full_name,
            ],
            'next_action' => $contract->next_action ?? null,
            'renewal_available_at' => $contract->renewal_available_at ?? null,
            'can_renew' => $contract->can_renew ?? false,
            'renewal_fee' => $contract->renewal_fee ?? null,
            'renewal_email' => $contract->renewal_email ?? null,
        ];
    }

    /**
     * @return array<int, array{source: string, data: array<string, mixed>}>
     */
    private function mapInquiryRows(Collection $inquiries): array
    {
        return $inquiries->map(function (Inquiry $inquiry) {
            $data = $inquiry->only([
                'id', 'contact_number', 'quoted_price', 'lot_type', 'lot_count', 'inquiry_date',
                'deceased_first_name', 'deceased_last_name', 'deceased_name', 'email', 'status',
            ]);
            $data['full_name'] = $inquiry->inquirer_full_name ?? $inquiry->full_name ?? $inquiry->client?->full_name ?? '';
            $data['deceased_name'] = $inquiry->deceased_full_name ?? $inquiry->deceased_name ?? '';
            $data['contact_number'] = $inquiry->contact_number ?? $inquiry->client?->contact_number ?? '';
            $data['plot'] = $inquiry->plot === null ? null : [
                'id' => $inquiry->plot->id,
                'plot_number' => $inquiry->plot->plot_number,
                'section' => $inquiry->plot->section,
            ];

            return ['source' => 'inquiry', 'data' => $data];
        })->all();
    }

    /**
     * Get the computed workspace state for a contract.
     *
     * Returns stage states, next action, and metadata for the
     * Contract Workspace UI. This is the single authoritative
     * computation — the frontend consumes this directly.
     */
    public function workspace(Contract $contract): JsonResponse
    {
        $contract->refresh();
        $contract->autoAdvanceStatus();
        $contract->refresh();

        $service = app(ContractWorkspaceService::class);
        $workspace = $service->build($contract);

        return response()->json(['success' => true, 'data' => $workspace]);
    }

    /**
     * Renewal panel payload: eligibility, 10-year gate, fee breakdown, term
     * countdown, and the full reminder history for the plot — every field the
     * RenewalPanel needs, with no client-side status derivation.
     */
    public function renewalPreview(Contract $contract): JsonResponse
    {
        $contract->loadMissing(['client', 'plot']);

        $reminders = $contract->plot_id
            ? SentClientNotification::query()
                ->with('client')
                ->where('reference_type', 'plot')
                ->where('reference_id', $contract->plot_id)
                ->whereIn('type', ['renewal', 'renewal_expires_today', 'renewal_overdue'])
                ->orderByDesc('created_at')
                ->get()
                ->map(fn (SentClientNotification $n) => [
                    'type' => $n->type,
                    'status' => $n->status,
                    'sent_at' => $n->created_at->toIso8601String(),
                    'email_on_file' => filled($n->client?->email),
                ])
                ->values()
            : collect();

        $days = $contract->expiration_date === null
            ? null
            : (int) now()->startOfDay()->diffInDays($contract->expiration_date->startOfDay(), false);

        return response()->json([
            'success' => true,
            'data' => [
                'can_renew' => app(ContractWorkspaceService::class)->canRenew($contract),
                'renewal_available_at' => $contract->renewalAvailableAt()?->toDateString(),
                'fee' => $this->renewalFeeQuote($contract),
                'term' => [
                    'begin' => $contract->commencement_date?->toDateString(),
                    'end' => $contract->expiration_date?->toDateString(),
                    'days' => $days,
                ],
                'reminders' => $reminders,
                'email_on_file' => filled($contract->client?->email),
            ],
        ]);
    }

    /**
     * Manual "Send Reminder" from the RenewalPanel — same
     * RenewalReminderService rules as the scheduled command (stage derived
     * from lease_expires_at, 14-day cooldown, real send through the
     * notification stack). Missing email / cooldown / transport failure are
     * explicit 422s whose messages the UI shows verbatim — the endpoint
     * never pretends an email went out.
     */
    public function sendRenewalReminder(Contract $contract): JsonResponse
    {
        $contract->loadMissing(['client', 'plot']);

        $plot = $contract->plot;
        if ($plot === null || $plot->lease_expires_at === null) {
            return response()->json([
                'success' => false,
                'code' => 'NO_LEASE_DATE',
                'error' => 'This plot has no lease expiration date on file, so no reminder stage can be determined.',
            ], 422);
        }

        $client = $contract->client;
        if ($client === null || ! filled($client->email)) {
            return response()->json([
                'success' => false,
                'code' => 'NO_EMAIL',
                'error' => 'No email address on file for '.($client?->full_name ?? 'this client').' — add one before sending a reminder.',
            ], 422);
        }

        $reminders = app(RenewalReminderService::class);
        $status = $reminders->statusForManualSend($plot);
        $latest = $reminders->latestRelevantReminder($plot, $status);

        if ($reminders->cooldownActive($latest)) {
            // cooldownActive() implies a latest row, so both dates are set.
            $sentAt = $latest->created_at;

            return response()->json([
                'success' => false,
                'code' => 'REMINDER_COOLDOWN',
                'last_sent_at' => $sentAt->toIso8601String(),
                'error' => 'A reminder was already sent on '.$sentAt->format('M j, Y')
                    .' — the next can be sent on '.$sentAt->copy()->addDays(RenewalReminderService::DEFAULT_COOLDOWN_DAYS)->format('M j, Y').'.',
            ], 422);
        }

        try {
            $reminders->send($plot, $status, $client);
        } catch (\Throwable $e) {
            ActivityLog::record(
                'RENEWAL_REMINDER_MAIL_FAILED',
                'Renewals',
                Str::limit(
                    'Manual renewal reminder failed for plot #'.$plot->plot_number
                        .' ['.EmailLog::classify($e).']: '.EmailLog::scrub($e->getMessage()),
                    250,
                ),
                null,
                'high',
            );
            report($e);

            return response()->json([
                'success' => false,
                'code' => 'MAIL_FAILED',
                'error' => 'The reminder email failed to send. Check the mail configuration and try again.',
            ], 422);
        }

        return response()->json([
            'success' => true,
            'message' => 'Renewal reminder sent to '.$client->email.'.',
            'data' => [
                'type' => LeaseRenewalReminder::clientTypeForStatus($status),
                'status' => 'sent',
                'sent_at' => now()->toIso8601String(),
                'email_on_file' => true,
            ],
        ]);
    }

    /**
     * Forward-renewal fee for a contract's plot (active ordinance, 10-year
     * term), memoized per lot-type/area combination — every individual lot
     * resolves to the same ordinance row. Lot rules mirror the reminder
     * command: family → capacity as the area, individual → fixed annual rate.
     *
     * @param  array<string, float>  $feeCache
     */
    private function renewalFeeAmount(Contract $contract, array &$feeCache): ?float
    {
        $plot = $contract->plot;
        if ($plot === null) {
            return null;
        }

        $lotType = $plot->lot_type === 'family' ? 'family' : 'individual';
        $area = $lotType === 'family' ? (float) $plot->capacity : null;
        $key = $lotType.'|'.($area ?? '');

        if (! array_key_exists($key, $feeCache)) {
            $feeCache[$key] = (new RentalComputationService())->computeForwardRenewal($lotType, $area)['fee'];
        }

        return $feeCache[$key];
    }

    /**
     * Full fee quote for the renewal panel: amount + breakdown + the
     * ordinance name in force (the same open-ended rate row the fee came
     * from; null when pricing off the built-in fallback constants).
     *
     * @return array{amount: float, breakdown: string, ordinance: string|null}|null
     */
    private function renewalFeeQuote(Contract $contract): ?array
    {
        $plot = $contract->plot;
        if ($plot === null) {
            return null;
        }

        $lotType = $plot->lot_type === 'family' ? 'family' : 'individual';
        $area = $lotType === 'family' ? (float) $plot->capacity : null;

        $compute = (new RentalComputationService())->computeForwardRenewal($lotType, $area);
        $rates = RentalComputationService::ratesFor($lotType);
        $currentRate = collect($rates)->firstWhere('max_year', null) ?? end($rates);

        return [
            'amount' => $compute['fee'],
            'breakdown' => $compute['breakdown'],
            'ordinance' => is_array($currentRate) ? ($currentRate['label'] ?? null) : null,
        ];
    }

    public function store(StoreContractRequest $request): JsonResponse
    {
        return DB::transaction(fn (): JsonResponse => $this->storeInTransaction($request));
    }

    private function storeInTransaction(StoreContractRequest $request): JsonResponse
    {
        $data = $request->validated();

        if (! empty($data['deceased_first_name']) || ! empty($data['deceased_last_name'])) {
            $data['deceased_name_new'] = self::combineDeceasedName($data);
        }

        $commencementDate = $data['commencement_date'] ?? now()->toDateString();

        // Backfilling a contract for a deceased record that already sits
        // directly on a plot (no contract) is not a new occupant claiming a
        // slot — it is the same occupant moving from "direct" to
        // "contract-backed". seedOccupyingCounts() still counts it as a
        // direct occupant until the record below gets contract_id, so the
        // availability re-check must be skipped for that one slot.
        $existingDeceased = ! empty($data['deceased_record_id'])
            ? DeceasedRecord::find($data['deceased_record_id'])
            : null;
        $reclaimsOwnSlot = $existingDeceased && $existingDeceased->plot_id === ($data['plot_id'] ?? null);

        // Re-validate availability server-side: the picker staged this plot
        // client-side, so it may have been reserved by someone else in the
        // meantime. Reject with PLOT_UNAVAILABLE so the RCC can reselect —
        // the draft created below holds the slot itself once saved.
        if (! empty($data['plot_id']) && ! $reclaimsOwnSlot) {
            $stagedPlot = Plot::query()->lockForUpdate()->find($data['plot_id']);

            if (! $stagedPlot || $stagedPlot->free_slots <= 0) {
                return response()->json([
                    'success' => false,
                    'code' => 'PLOT_UNAVAILABLE',
                    'error' => $stagedPlot
                        ? "Lot #{$stagedPlot->plot_number} is no longer available ({$stagedPlot->free_slots} slots remaining). Please select another plot."
                        : 'The selected plot no longer exists. Please select another plot.',
                ], 422);
            }
        }

        $contract = DB::transaction(function () use ($data, $commencementDate, $request, $existingDeceased) {
            $contract = Contract::create([
                'id' => 'ctr-'.Str::uuid(),
                'contract_number' => 'HMC-2026-'.random_int(1000, 9999),
                'client_id' => $data['client_id'],
                'plot_id' => $data['plot_id'] ?? null,
                'space_number' => $data['space_number'] ?? null,
                'inquiry_id' => $data['inquiry_id'] ?? null,
                'contract_date' => $data['contract_date'] ?? now()->toDateString(),
                'contract_type' => $data['contract_type'],
                'ordinance_period' => $data['ordinance_period'] ?? null,
                'lot_type' => $data['lot_type'] ?? null,
                'lot_view' => $data['lot_view'] ?? null,
                'lot_area' => $data['lot_area'] ?? null,
                'dimension' => $data['dimension'] ?? null,
                'lot_count' => $data['lot_count'] ?? 1,
                'location' => $data['location'] ?? null,
                'deceased_name_new' => $data['deceased_name_new'] ?? null,
                'deceased_name_old' => $data['deceased_name_old'] ?? null,
                'died_on_new' => $data['died_on_new'] ?? null,
                'died_on_old' => $data['died_on_old'] ?? null,
                'born_on_new' => $data['born_on_new'] ?? null,
                'commencement_date' => $commencementDate,
                'expiration_date' => $data['expiration_date'] ?? \Carbon\Carbon::parse($commencementDate)->addYears(10)->toDateString(),
                'total_amount' => $data['total_amount'] ?? 0,
                'payment_type' => $data['payment_type'] ?? 'cash',
                'status' => 'draft',
                'term_status' => null,
                'prepared_by' => $data['prepared_by'] ?? null,
                'prepared_by_name' => $data['prepared_by_name'] ?? null,
                'prepared_by_title' => $data['prepared_by_title'] ?? null,
                'death_certificate_number' => $data['death_certificate_number'] ?? null,
                'or_number' => $data['or_number'] ?? null,
                'date_paid' => $data['date_paid'] ?? null,
                'collected_by' => $data['collected_by'] ?? null,
                'amount_paid' => 0,
                'balance_remaining' => $data['total_amount'] ?? 0,
            ]);

            $contract->computeTermStatus();

            if (($data['payment_type'] ?? 'cash') === 'installment') {
                $installments = $data['installments'] ?? 12;
                $monthly = ($data['total_amount'] ?? 0) / $installments;
                for ($i = 1; $i <= $installments; $i++) {
                    $contract->installmentSchedules()->create([
                        'id' => 'sch-'.Str::uuid(),
                        'due_date' => now()->addMonths($i)->format('Y-m-d'),
                        'amount_due' => round($monthly, 2),
                'amount_paid' => $data['amount_paid'] ?? 0,
                        'status' => 'unpaid',
                    ]);
                }
            }

            // Plot status is recomputed by the ContractObserver — no manual
            // write needed here.

            // Backfilling an existing (contract-less) deceased record: link
            // it to this new contract instead of minting a duplicate.
            if ($existingDeceased) {
                $existingDeceased->update([
                    'full_name' => $data['deceased_name_new'] ?? $existingDeceased->full_name,
                    'first_name' => $data['deceased_first_name'] ?? $existingDeceased->first_name,
                    'last_name' => $data['deceased_last_name'] ?? $existingDeceased->last_name,
                    'middle_initial' => $data['deceased_middle_initial'] ?? $existingDeceased->middle_initial,
                    'gender' => $data['deceased_gender'] ?? $existingDeceased->gender,
                    'date_of_birth' => $data['born_on_new'] ?? $existingDeceased->date_of_birth,
                    'date_of_death' => $data['died_on_new'] ?? $existingDeceased->date_of_death,
                    'contract_id' => $contract->id,
                ]);
            } elseif (! empty($data['inquiry_id'])) {
                $inquiry = Inquiry::find($data['inquiry_id']);
                if ($inquiry) {
                    $deceasedData = InquiryToContractMapper::toDeceasedRecord($inquiry, $contract->id);
                    if ($deceasedData) {
                        DeceasedRecord::create($deceasedData);
                    }

                    // Sync updated fields back to the inquiry
                    $syncFields = collect([
                        'contact_number' => $data['contact_number'] ?? null,
                        'lot_type' => $data['lot_type'] ?? null,
                        'lot_count' => $data['lot_count'] ?? null,
                        'deceased_first_name' => $data['deceased_first_name'] ?? null,
                        'deceased_last_name' => $data['deceased_last_name'] ?? null,
                        'deceased_middle_initial' => $data['deceased_middle_initial'] ?? null,
                        'deceased_gender' => $data['deceased_gender'] ?? null,
                        'deceased_date_of_birth' => $data['born_on_new'] ?? null,
                        'deceased_date_of_death' => $data['died_on_new'] ?? null,
                    ])->filter()->toArray();

                    if ($syncFields) {
                        $inquiry->update($syncFields);
                    }
                }
            } elseif (! empty($data['deceased_name_new']) || ! empty($data['born_on_new']) || ! empty($data['died_on_new'])) {
                [$derivedStatus, $derivedVerified] = DeceasedRecord::deriveStatus(
                    $data['deceased_name_new'] ?? null,
                    $data['deceased_first_name'] ?? null,
                    $data['deceased_last_name'] ?? null,
                    $data['born_on_new'] ?? null,
                    $data['died_on_new'] ?? null,
                );

                DeceasedRecord::create([
                    'id' => 'dr-'.Str::uuid(),
                    'full_name' => $data['deceased_name_new'] ?? null,
                    'first_name' => $data['deceased_first_name'] ?? null,
                    'last_name' => $data['deceased_last_name'] ?? null,
                    'middle_initial' => $data['deceased_middle_initial'] ?? null,
                    'gender' => $data['deceased_gender'] ?? null,
                    'date_of_birth' => $data['born_on_new'] ?? null,
                    'date_of_death' => $data['died_on_new'] ?? null,
                    'contract_id' => $contract->id,
                    'data_status' => $derivedStatus,
                    'is_verified' => $derivedVerified,
                ]);
            }

            return $contract;
        });

        ActivityLog::record('CREATE_CONTRACT', 'Contracts', "Created contract {$contract->id} for plot {$contract->plot?->plot_number}", $request);

        return response()->json(['success' => true, 'data' => $contract->load(['client', 'plot', 'preparedBy', 'installmentSchedules', 'deceasedRecord'])]);
    }

    public function update(Request $request, string $id): JsonResponse
    {
        return DB::transaction(fn (): JsonResponse => $this->updateInTransaction($request, $id));
    }

    private function updateInTransaction(Request $request, string $id): JsonResponse
    {
        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        $data = $request->validate([
            'plot_id' => ['nullable', 'string', 'exists:plots,id'],
            'space_number' => ['nullable', 'string'],
            'contract_type' => ['nullable', 'string', 'in:new,renewal'],
            'ordinance_period' => ['nullable', 'string', 'in:pre_2002,2002_2013,2013_present'],
            'lot_type' => ['nullable', 'string', 'in:individual,family'],
            'lot_view' => ['nullable', 'string', 'in:single,apartment,ground'],
            'lot_area' => ['nullable', 'numeric', 'min:0'],
            'dimension' => ['nullable', 'string'],
            'lot_count' => ['nullable', 'integer', 'min:1', 'max:5'],
            'location' => ['nullable', 'string'],
            'deceased_name_new' => ['nullable', 'string'],
            'deceased_first_name' => ['sometimes', 'nullable', 'string', 'max:255'],
            'deceased_last_name' => ['sometimes', 'nullable', 'string', 'max:255'],
            'deceased_middle_initial' => ['sometimes', 'nullable', 'string', 'max:100'],
            'deceased_gender' => ['sometimes', 'nullable', 'string', 'in:male,female'],
            'deceased_name_old' => ['nullable', 'string'],
            'died_on_new' => ['nullable', 'date'],
            'died_on_old' => ['nullable', 'date'],
            'born_on_new' => ['nullable', 'date'],
            'commencement_date' => ['nullable', 'date'],
            'expiration_date' => ['nullable', 'date'],
            'total_amount' => ['nullable', 'numeric', 'min:0'],
            'payment_type' => ['nullable', 'string', 'in:cash,installment'],
            'installments' => ['nullable', 'integer', 'min:2', 'max:60'],
            'death_certificate_number' => ['nullable', 'string'],
            'prepared_by' => ['nullable', 'string', 'exists:users,id'],
            'prepared_by_name' => ['nullable', 'string', 'max:255'],
            'prepared_by_title' => ['nullable', 'string', 'max:255'],
            'or_number' => ['nullable', 'string'],
            'date_paid' => ['nullable', 'date'],
            'amount_paid' => ['nullable', 'numeric', 'min:0'],
            'collected_by' => ['nullable', 'string'],
        ]);

        if (! empty($data['deceased_first_name']) || ! empty($data['deceased_last_name'])) {
            $data['deceased_name_new'] = self::combineDeceasedName($data);
        }

        $previousPlotId = $contract->plot_id;
        $contract->fill($data);

        // Preparer is either a linked staff account or a free-typed name —
        // never both.
        if (array_key_exists('prepared_by_name', $data) && ! empty($data['prepared_by_name'])) {
            $contract->prepared_by = null;
        }
        if (array_key_exists('prepared_by', $data) && ! empty($data['prepared_by'])) {
            $contract->prepared_by_name = null;
        }

        // Manual amount adjustments keep the derived balance consistent with
        // the total (payments recorded via the Payments module re-derive this
        // from SUM(payments.amount) on their own).
        if (array_key_exists('amount_paid', $data)) {
            $contract->amount_paid = (float) $data['amount_paid'];
            $contract->balance_remaining = max(0, (float) $contract->total_amount + (float) $contract->additional_fees_total - (float) $contract->amount_paid);
        }

        // Plot reassignment: the replacement lot must still have free
        // capacity (race-condition guard, drafts included).
        if (! empty($data['plot_id']) && $data['plot_id'] !== $previousPlotId) {
            $replacement = Plot::query()->lockForUpdate()->find($data['plot_id']);

            if (! $replacement || $replacement->free_slots <= 0) {
                return response()->json([
                    'success' => false,
                    'code' => 'PLOT_UNAVAILABLE',
                    'error' => $replacement
                        ? "Lot #{$replacement->plot_number} is no longer available ({$replacement->free_slots} slots remaining). Please select another plot."
                        : 'The selected plot no longer exists. Please select another plot.',
                ], 422);
            }
        }

        if (($data['commencement_date'] ?? null) && ! ($data['expiration_date'] ?? null)) {
            $contract->expiration_date = \Carbon\Carbon::parse($data['commencement_date'])->addYears(10)->toDateString();
        }

        $contract->save();

        $hasDeceasedData = ! empty($data['deceased_name_new']) || ! empty($data['born_on_new']) || ! empty($data['died_on_new'])
            || ! empty($data['deceased_first_name']) || ! empty($data['deceased_last_name']);
        if ($hasDeceasedData) {
            $contract->deceasedRecord()->updateOrCreate(
                ['contract_id' => $contract->id],
                [
                    'id' => $contract->deceasedRecord?->id ?? 'dr-'.Str::uuid(),
                    'full_name' => $data['deceased_name_new'] ?? null,
                    'first_name' => $data['deceased_first_name'] ?? $contract->deceasedRecord?->first_name,
                    'last_name' => $data['deceased_last_name'] ?? $contract->deceasedRecord?->last_name,
                    'middle_initial' => $data['deceased_middle_initial'] ?? $contract->deceasedRecord?->middle_initial,
                    'gender' => $data['deceased_gender'] ?? $contract->deceasedRecord?->gender,
                    'date_of_birth' => $data['born_on_new'] ?? null,
                    'date_of_death' => $data['died_on_new'] ?? null,
                ]
            );
        }

        // Plot status is recomputed by the ContractObserver — no manual
        // status writes needed here. The observer detects plot_id and
        // status changes and recomputes both old and new plot statuses.

        // For imported historical records, derive missing fields from
        // authoritative existing data before checking auto-skip.
        if ($contract->import_batch_id) {
            // Derive ordinance_period from commencement_date if not set.
            // The commencement_date is the authoritative contract term
            // start date that determines which ordinance rates apply.
            if (! $contract->ordinance_period) {
                $date = $contract->commencement_date ?? $contract->contract_date;
                if ($date) {
                    $year = \Carbon\Carbon::parse($date)->year;
                    $ordinancePeriod = match (true) {
                        $year < 2002  => 'pre_2002',
                        $year <= 2013 => '2002_2013',
                        default       => '2013_present',
                    };
                    $contract->update(['ordinance_period' => $ordinancePeriod]);
                }
            }

            // Derive lot_type from assigned plot if not set.
            // Contract lot_type uses 'individual'/'family'; Plot uses
            // 'single'/'family'/'apartment'. Map accordingly.
            if (! $contract->lot_type && $contract->plot?->lot_type) {
                $lotType = $contract->plot->lot_type === 'family' ? 'family' : 'individual';
                $contract->update(['lot_type' => $lotType]);
            }
        }

        $contract->autoAdvanceStatus();
        $contract->refresh();

        ActivityLog::record('UPDATE_CONTRACT', 'Contracts', "Updated contract {$id} status to {$contract->status}", $request);

        return response()->json(['success' => true, 'data' => $contract->load(['client', 'plot', 'preparedBy', 'deceasedRecord'])]);
    }

    /**
     * The AF 58 burial permit linked to this contract, if one has been issued.
     */
    public function burialPermit(Request $request, string $id): JsonResponse
    {
        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        return response()->json(['success' => true, 'data' => $contract->burialPermit]);
    }

    /**
     * Issue the AF 58 burial permit for this contract. One permit per
     * contract; the serial (AF58-XXXXXX) is system-assigned and the issuer is
     * the authenticated RCC user.
     */
    public function storeBurialPermit(Request $request, string $id): JsonResponse
    {
        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        if ($contract->burialPermit) {
            return response()->json([
                'success' => false,
                'error' => "A burial permit ({$contract->burialPermit->permit_number}) has already been issued for this contract.",
            ], 422);
        }

        $data = $request->validate([
            'burial_permit_fee' => ['nullable', 'numeric', 'min:0'],
            'death_certificate_number' => ['nullable', 'string', 'max:255'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ]);

        $permit = BurialPermit::create([
            'id' => 'bpr-'.Str::uuid(),
            'contract_id' => $contract->id,
            'permit_number' => 'AF58-'.strtoupper(Str::random(6)),
            'deceased_name' => $contract->deceasedRecord?->full_name ?? $contract->deceased_name_new ?? $contract->deceased_name_old ?? ($contract->client?->full_name ?? 'Unknown'),
            'date_of_death' => $contract->deceasedRecord?->date_of_death ?? $contract->died_on_new ?? now()->toDateString(),
            'death_certificate_number' => $data['death_certificate_number'] ?? $contract->death_certificate_number,
            'burial_permit_fee' => $data['burial_permit_fee'] ?? 0,
            'status' => 'issued',
            'issued_by' => $request->user()?->id,
            'issued_at' => now(),
            'notes' => $data['notes'] ?? null,
        ]);

        if ($contract->canTransitionTo(Contract::STATUS_PERMIT_ISSUED)) {
            $contract->markPermitIssued();
        }

        ActivityLog::record('ISSUE_BURIAL_PERMIT', 'Contracts', "Issued burial permit {$permit->permit_number} for contract {$contract->contract_number}", $request);

        return response()->json(['success' => true, 'data' => $permit], 201);
    }

    public function destroy(Request $request, string $id): JsonResponse
    {        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        $reference = $contract->contract_number ?? $contract->id;

        ActivityLog::record('DELETE_CONTRACT', 'Contracts', "Deleted contract {$reference}", $request);

        $contract->delete();

        return response()->json(['success' => true]);
    }

    public function approveTreasurer(Request $request, string $id): JsonResponse
    {
        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        // For re-approval: original timestamp exists but re-approval doesn't yet.
        $isReapproval = $contract->approved_by_treasurer_at && ! $contract->reapproved_by_treasurer_at;
        $isFirstApproval = ! $contract->approved_by_treasurer_at;

        if (! $isFirstApproval && ! $isReapproval) {
            return response()->json([
                'success' => false,
                'error' => 'Treasurer signature has already been recorded for this contract.',
            ], 422);
        }

        // Treasurer approval is only valid during the approval stage.
        if ($contract->status !== Contract::STATUS_PENDING_APPROVAL) {
            return response()->json([
                'success' => false,
                'error' => 'Treasurer approval can only be recorded for contracts in pending_approval status.',
            ], 422);
        }

        if ($isReapproval) {
            $contract->update(['reapproved_by_treasurer_at' => now()]);
        } else {
            $contract->update(['approved_by_treasurer_at' => now()]);
        }

        if ($contract->client) {
            $contract->client->notify(new ContractApproved($contract, 'treasurer'));
        }

        ActivityLog::record('APPROVE_CONTRACT', 'Contracts', "Verified Treasurer signature for contract {$contract->contract_number}" . ($isReapproval ? ' (re-approval)' : ''), $request);

        return response()->json(['success' => true, 'data' => $contract->load(['client', 'plot', 'preparedBy'])]);
    }

    public function approveMayor(Request $request, string $id): JsonResponse
    {
        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        // For re-approval: original timestamp exists but re-approval doesn't yet.
        $isReapproval = $contract->approved_by_mayor_at && ! $contract->reapproved_by_mayor_at;
        $isFirstApproval = ! $contract->approved_by_mayor_at;

        if (! $isFirstApproval && ! $isReapproval) {
            return response()->json([
                'success' => false,
                'error' => 'Mayor signature has already been recorded for this contract.',
            ], 422);
        }

        // Must have treasurer approval (original or re-approval) before mayor.
        $treasurerDone = $isFirstApproval
            ? $contract->approved_by_treasurer_at
            : $contract->reapproved_by_treasurer_at;
        if (! $treasurerDone) {
            return response()->json([
                'success' => false,
                'error' => 'Treasurer must verify the contract before the Mayor.',
            ], 422);
        }

        // Mayor approval is only valid during the approval stage.
        if ($contract->status !== Contract::STATUS_PENDING_APPROVAL) {
            return response()->json([
                'success' => false,
                'error' => 'Mayor approval can only be recorded for contracts in pending_approval status.',
            ], 422);
        }

        if ($isReapproval) {
            $contract->update(['reapproved_by_mayor_at' => now()]);
        } else {
            $contract->update(['approved_by_mayor_at' => now()]);
        }

        if ($contract->canTransitionTo(Contract::STATUS_APPROVED)) {
            $contract->markApproved();
        }

        if ($contract->client) {
            $contract->client->notify(new ContractApproved($contract, 'mayor'));
        }

        ActivityLog::record('APPROVE_CONTRACT', 'Contracts', "Verified Mayor signature for contract {$contract->contract_number}" . ($isReapproval ? ' (re-approval)' : ''), $request);

        return response()->json(['success' => true, 'data' => $contract->load(['client', 'plot', 'preparedBy'])]);
    }

    /**
     * Generate the printable contract from the recorded payment
     * (OR number / OR date / amount) and submit it for approval.
     */
    public function generate(Request $request, string $id): JsonResponse
    {
        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        if ($contract->status !== Contract::STATUS_PAID) {
            return response()->json([
                'success' => false,
                'error' => 'Contract must be paid before the printable contract can be generated.',
            ], 422);
        }

        // Generate is a current-workflow action only. The original historical
        // imported cycle must never enter Generate → Approval.
        if ($contract->isHistoricalImportCycle()) {
            return response()->json([
                'success' => false,
                'error' => 'Imported historical contracts do not require system generation. Renew the contract to start a new workflow cycle.',
            ], 422);
        }

        $payment = $contract->payments()->orderByDesc('payment_date')->first();

        if (! $payment) {
            return response()->json([
                'success' => false,
                'error' => 'No payment record found to generate the contract from.',
            ], 422);
        }

        $contract->fill([
            'amount_paid' => (float) $contract->amount_paid,
            'balance_remaining' => max(0, (float) $contract->total_amount + (float) $contract->additional_fees_total - (float) $contract->amount_paid),
        ])->save();

        $contract->submitForApproval();

        ActivityLog::record('GENERATE_CONTRACT', 'Contracts', "Generated printable contract {$contract->contract_number} from OR {$payment->receipt_number}", $request);

        // The printable contract now exists as an official client document —
        // email the client a PDF copy (never blocks or fails this operation).
        $documentEmail = app(ContractDocumentEmailService::class)->send(
            $contract,
            EmailLog::TYPE_CONTRACT_DOCUMENT_CREATED,
            $request,
        );

        return response()->json([
            'success' => true,
            'data' => $contract->load(['client', 'plot', 'preparedBy', 'payments', 'installmentSchedules']),
            'document_email' => $documentEmail,
        ]);
    }

    /**
     * Generate a printable PDF of the MTO.F.004 contract form.
     * Available for contracts in pending_approval status or later.
     */
    public function printContract(string $id)
    {
        $contract = Contract::with(['client', 'plot', 'preparedBy'])->find($id);

        if (! $contract) {
            abort(404, 'Contract not found');
        }

        $document = app(ContractDocumentService::class);

        // Debug: save rendered HTML for inspection
        file_put_contents(storage_path('logs/debug_pdf.html'), $document->renderHtml($contract));

        return $document->makePdf($contract)->download($document->downloadName($contract));
    }

    /**
     * Show a print preview of the contract (HTML in browser).
     */
    public function previewContract(Request $request, string $id)
    {
        $contract = Contract::with(['client', 'plot', 'preparedBy'])->findOrFail($id);

        // Same official document as Download PDF / the emailed attachment —
        // the preview must never diverge from the printed contract.
        $html = app(ContractDocumentService::class)->renderHtml($contract);

        $toolbar = <<<'TOOLBAR'
<div id="print-toolbar" style="position:fixed;top:0;left:0;right:0;z-index:9999;background:#1f2d5c;color:#fff;padding:10px 24px;display:flex;align-items:center;justify-content:space-between;font-family:system-ui;font-size:14px;box-shadow:0 2px 8px rgba(0,0,0,.25);">
  <span style="font-weight:600;">Print Preview — MTO.F.004</span>
  <div style="display:flex;gap:12px;align-items:center;">
    <button id="toggle-edit-panel" style="background:#6366f1;color:#fff;border:none;padding:8px 16px;border-radius:8px;font-weight:700;cursor:pointer;font-size:13px;">Edit Names</button>
    <button onclick="window.print()" style="background:#22c55e;color:#fff;border:none;padding:8px 20px;border-radius:8px;font-weight:700;cursor:pointer;font-size:13px;">Print</button>
    <button onclick="window.close()" style="background:#ef4444;color:#fff;border:none;padding:8px 20px;border-radius:8px;font-weight:700;cursor:pointer;font-size:13px;">Close</button>
  </div>
</div>
<div id="edit-panel" style="display:none;position:fixed;top:50px;right:20px;z-index:10000;background:#fff;color:#1a1a1a;border-radius:12px;box-shadow:0 8px 32px rgba(0,0,0,.3);width:320px;font-family:system-ui;font-size:13px;padding:0;overflow:hidden;">
  <div style="background:#1f2d5c;color:#fff;padding:10px 16px;display:flex;justify-content:space-between;align-items:center;border-radius:12px 12px 0 0;">
    <span style="font-weight:700;font-size:14px;">Edit Names</span>
    <button id="close-edit-panel" style="background:none;border:none;color:#fff;cursor:pointer;font-size:18px;line-height:1;">&times;</button>
  </div>
  <div style="padding:16px;">
    <div style="margin-bottom:14px;">
      <label style="display:block;font-weight:600;margin-bottom:6px;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:.5px;">Prepared By</label>
      <input id="edit-prepared-by-name" type="text" style="width:100%;padding:7px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;margin-bottom:6px;" placeholder="Name">
      <input id="edit-prepared-by-title" type="text" style="width:100%;padding:7px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;" placeholder="Title">
    </div>
    <div style="margin-bottom:14px;">
      <label style="display:block;font-weight:600;margin-bottom:6px;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:.5px;">Collected By</label>
      <input id="edit-collected-by-name" type="text" style="width:100%;padding:7px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;" placeholder="Name">
    </div>
    <div style="margin-bottom:14px;">
      <label style="display:block;font-weight:600;margin-bottom:6px;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:.5px;">Recommending Approval</label>
      <input id="edit-treasurer-name" type="text" style="width:100%;padding:7px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;margin-bottom:6px;" placeholder="Name">
      <input id="edit-treasurer-title" type="text" style="width:100%;padding:7px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;" placeholder="Title">
    </div>
    <div style="margin-bottom:14px;">
      <label style="display:block;font-weight:600;margin-bottom:6px;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:.5px;">Approved By</label>
      <input id="edit-mayor-name" type="text" style="width:100%;padding:7px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;margin-bottom:6px;" placeholder="Name">
      <input id="edit-mayor-title" type="text" style="width:100%;padding:7px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:13px;" placeholder="Title">
    </div>
    <div style="display:flex;gap:8px;margin-top:16px;">
      <button id="apply-names" style="flex:1;background:#22c55e;color:#fff;border:none;padding:8px;border-radius:6px;font-weight:700;cursor:pointer;font-size:13px;">Apply</button>
      <button id="reset-names" style="flex:1;background:#e5e7eb;color:#374151;border:none;padding:8px;border-radius:6px;font-weight:600;cursor:pointer;font-size:13px;">Reset</button>
    </div>
  </div>
</div>
<style>
  @page { size: 8.5in 13in; margin: 0; }
  @media screen {
    body { background: #e5e7eb; margin: 0; padding: 0; }
    #page-content {
      width: 8.5in; min-height: 13in; margin: 48px auto 24px; background: #fff;
      box-shadow: 0 4px 24px rgba(0,0,0,.15); overflow: hidden;
      padding: 0.5in 0.5in 1in 0.5in; box-sizing: border-box;
    }
  }
  @media print {
    #print-toolbar { display: none !important; }
    #edit-panel { display: none !important; }
    body { background: #fff; margin: 0; padding: 0; }
    #page-content { margin: 0; box-shadow: none; width: 100%; padding: 0.5in 0.5in 1in 0.5in; }
  }
  #edit-panel input:focus { outline: none; border-color: #6366f1; box-shadow: 0 0 0 2px rgba(99,102,241,.25); }
  #toggle-edit-panel:hover { background: #4f46e5; }
  #apply-names:hover { background: #16a34a; }
  #reset-names:hover { background: #d1d5db; }
</style>
<script>
document.addEventListener('DOMContentLoaded', function(){
  var panel = document.getElementById('edit-panel');
  var toggleBtn = document.getElementById('toggle-edit-panel');
  var closeBtn = document.getElementById('close-edit-panel');
  var applyBtn = document.getElementById('apply-names');
  var resetBtn = document.getElementById('reset-names');

  var defaultTreasurerName = document.getElementById('treasurer-name').textContent.trim();
  var defaultTreasurerTitle = document.getElementById('treasurer-title').textContent.trim();
  var defaultMayorName = document.getElementById('mayor-name').textContent.trim();
  var defaultMayorTitle = document.getElementById('mayor-title').textContent.trim();
  var defaultPreparedByName = document.getElementById('prepared-by-name').textContent.trim();
  var defaultPreparedByTitle = document.getElementById('prepared-by-title').textContent.trim();
  var defaultCollectedByName = document.getElementById('collected-by-name').textContent.trim();

  var editName = document.getElementById('edit-treasurer-name');
  var editTitle = document.getElementById('edit-treasurer-title');
  var editMayorName = document.getElementById('edit-mayor-name');
  var editMayorTitle = document.getElementById('edit-mayor-title');
  var editPreparedByName = document.getElementById('edit-prepared-by-name');
  var editPreparedByTitle = document.getElementById('edit-prepared-by-title');
  var editCollectedByName = document.getElementById('edit-collected-by-name');

  toggleBtn.addEventListener('click', function(){
    panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
  });
  closeBtn.addEventListener('click', function(){
    panel.style.display = 'none';
  });
  applyBtn.addEventListener('click', function(){
    if(editName.value.trim()) document.getElementById('treasurer-name').textContent = editName.value.trim().toUpperCase();
    if(editTitle.value.trim()) document.getElementById('treasurer-title').textContent = editTitle.value.trim();
    if(editMayorName.value.trim()) document.getElementById('mayor-name').textContent = editMayorName.value.trim().toUpperCase();
    if(editMayorTitle.value.trim()) document.getElementById('mayor-title').textContent = editMayorTitle.value.trim();
    if(editPreparedByName.value.trim()) document.getElementById('prepared-by-name').textContent = editPreparedByName.value.trim().toUpperCase();
    if(editPreparedByTitle.value.trim()) document.getElementById('prepared-by-title').textContent = editPreparedByTitle.value.trim();
    if(editCollectedByName.value.trim()) document.getElementById('collected-by-name').textContent = editCollectedByName.value.trim().toUpperCase();
  });
  resetBtn.addEventListener('click', function(){
    document.getElementById('treasurer-name').textContent = defaultTreasurerName;
    document.getElementById('treasurer-title').textContent = defaultTreasurerTitle;
    document.getElementById('mayor-name').textContent = defaultMayorName;
    document.getElementById('mayor-title').textContent = defaultMayorTitle;
    document.getElementById('prepared-by-name').textContent = defaultPreparedByName;
    document.getElementById('prepared-by-title').textContent = defaultPreparedByTitle;
    document.getElementById('collected-by-name').textContent = defaultCollectedByName;
    editName.value = ''; editTitle.value = ''; editMayorName.value = ''; editMayorTitle.value = '';
    editPreparedByName.value = ''; editPreparedByTitle.value = ''; editCollectedByName.value = '';
  });
});
</script>
TOOLBAR;

        $html = str_replace('<body>', '<body>' . $toolbar . '<div id="page-content">', $html);
        $html = str_replace('</body>', '</div></body>', $html);

        return response($html)->header('Content-Type', 'text/html');
    }

    /**
     * Release an approved contract to the client (RCC only).
     */
    public function release(Request $request, string $id): JsonResponse
    {
        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        $user = $request->user();

        if (! $user || (! $user->isRcc() && ! $user->isSuperAdmin())) {
            return response()->json([
                'success' => false,
                'error' => 'Only the Records & Cemetery Clerk (RCC) may release contracts.',
            ], 403);
        }

        if ($contract->status !== Contract::STATUS_APPROVED) {
            return response()->json([
                'success' => false,
                'error' => 'Only approved contracts can be released.',
            ], 422);
        }

        $contract->markReleased();

        if ($contract->client) {
            $contract->client->notify(new ContractReleased($contract));
        }

        ActivityLog::record('RELEASE_CONTRACT', 'Contracts', "Released contract {$contract->contract_number} to the client", $request);

        // Email the client the final released contract PDF — runs after the
        // release is committed, so an SMTP failure never reverts it.
        $documentEmail = app(ContractDocumentEmailService::class)->send(
            $contract,
            EmailLog::TYPE_CONTRACT_DOCUMENT_RELEASED,
            $request,
        );

        return response()->json([
            'success' => true,
            'data' => $contract->load(['client', 'plot', 'preparedBy']),
            'document_email' => $documentEmail,
        ]);
    }

    /**
     * Finalize an approved contract — create Burial record in Deceased Records
     * and payment entry in Lot Ledger, then mark the contract as released.
     */
    public function finalize(Request $request, string $id): JsonResponse
    {
        $contract = Contract::with(['client', 'plot'])->find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        if ($contract->status !== Contract::STATUS_APPROVED) {
            return response()->json([
                'success' => false,
                'error' => 'Only approved contracts can be finalized.',
            ], 422);
        }

        // Original historical imported cycles skip the dual-approval requirement
        // (legacy approvals are assumed complete). Current workflow cycles —
        // including post-renewal imports — require both signatures.
        if ($contract->isHistoricalImportCycle()) {
            // historically complete — no system approval metadata required
        } else {
            if (! $contract->approved_by_treasurer_at || ! $contract->approved_by_mayor_at) {
                // Also allow finalization if re-approval timestamps exist
                if (! ($contract->reapproved_by_treasurer_at && $contract->reapproved_by_mayor_at)) {
                    return response()->json([
                        'success' => false,
                        'error' => 'Both Treasurer and Mayor must approve before finalizing.',
                    ], 422);
                }
            }
        }

        $user = $request->user();

        // Create Burial record in Deceased Records
        $dr = $contract->deceasedRecord;
        $burial = \App\Models\Burial::create([
            'id' => 'bur-'.Str::uuid(),
            'contract_id' => $contract->id,
            'plot_id' => $contract->plot_id,
            'deceased_name' => $dr?->full_name ?? $contract->deceased_name_old ?? $contract->client?->full_name ?? 'Unknown',
            'deceased_name_new' => $dr?->full_name ?? $contract->deceased_name_new,
            'date_of_death' => $contract->died_on_old,
            'date_of_death_new' => $dr?->date_of_death ?? $contract->died_on_new,
            'burial_date' => now(),
            'burial_status' => 'completed',
            'scheduled_by' => $user?->id,
            'approved_at' => now(),
            'notes' => "Finalized from contract {$contract->contract_number}",
            'tomb_lot_no' => $contract->plot?->plot_number,
            'section' => $contract->plot?->section,
            'date_paid' => $contract->date_paid,
            'receipt_number' => $contract->or_number,
            'amount_paid' => $contract->amount_paid,
            'term_begin' => $contract->commencement_date ? $contract->commencement_date->format('Y') : null,
            'term_end' => $contract->expiration_date ? $contract->expiration_date->format('Y') : null,
            'death_certificate_number' => $contract->death_certificate_number,
            'af_number' => null,
            'af_date' => null,
        ]);

        // Mark contract as released
        $contract->markReleased();

        ActivityLog::record('FINALIZE_CONTRACT', 'Contracts', "Finalized contract {$contract->contract_number} — created burial record {$burial->id}", $request);

        // Email the client the final released contract PDF — runs after the
        // release is committed, so an SMTP failure never reverts it.
        $documentEmail = app(ContractDocumentEmailService::class)->send(
            $contract,
            EmailLog::TYPE_CONTRACT_DOCUMENT_RELEASED,
            $request,
        );

        return response()->json([
            'success' => true,
            'message' => 'Contract finalized. Burial record and lot ledger entry created.',
            'data' => [
                'burial_id' => $burial->id,
                'contract' => $contract->load(['client', 'plot', 'preparedBy']),
            ],
            'document_email' => $documentEmail,
        ]);
    }

    /**
     * Renew an approved/released contract.
     *
     * Records a new payment, optionally adds a new deceased record,
     * updates client info, and resets the contract into the
     * generate → approval → release workflow.
     */
    public function renew(Request $request, string $id): JsonResponse
    {
        $contract = Contract::with(['client', 'plot', 'deceasedRecord', 'deceasedRecords', 'payments'])->find($id);

        if (! $contract) {
            abort(404, 'Contract not found');
        }

        if (! in_array($contract->status, [Contract::STATUS_APPROVED, Contract::STATUS_RELEASED], true)
            && ! ($contract->isHistoricalImportCycle() && $contract->plot_id !== null)) {
            return response()->json([
                'success' => false,
                'error' => 'Only approved or released contracts can be renewed.',
            ], 422);
        }

        if (! $contract->isRenewalUnlocked()) {
            return response()->json([
                'success' => false,
                'error' => 'Renewal is only allowed after 10 years from the contract date. Available on '
                    .$contract->renewalAvailableAt()?->toDateString().'.',
            ], 422);
        }

        $validated = $request->validate([
            'add_deceased' => 'required|boolean',
            // New deceased fields (required when add_deceased = true)
            'deceased_first_name' => 'nullable|string|max:255',
            'deceased_last_name' => 'nullable|string|max:255',
            'deceased_middle_initial' => 'nullable|string|max:100',
            'deceased_gender' => 'nullable|string|max:20',
            'deceased_date_of_birth' => 'nullable|date',
            'deceased_date_of_death' => 'nullable|date',
            // Payment info (required for renewal)
            'payment_amount' => 'required|numeric|min:0.01',
            'payment_date' => 'required|date',
            'receipt_number' => 'required|string|max:100',
            'payment_method' => 'nullable|string|in:cash,check,bank_transfer,gcash,installment,other',
            'collected_by' => 'nullable|string|max:255',
            'notes' => 'nullable|string|max:500',
            // Informants (optional — structured informant info for this renewal)
            'informants' => 'nullable|array',
            'informants.*.first_name' => 'required_with:informants|string|max:255',
            'informants.*.last_name' => 'required_with:informants|string|max:255',
            'informants.*.middle_initial' => 'nullable|string|max:100',
            'informants.*.gender' => 'nullable|string|max:20',
            'informants.*.contact_number' => 'nullable|string|max:50',
            'informants.*.email' => 'nullable|email|max:255',
            'informants.*.address_no' => 'nullable|string|max:50',
            'informants.*.street' => 'nullable|string|max:255',
            'informants.*.municipality' => 'nullable|string|max:255',
            'informants.*.barangay' => 'nullable|string|max:255',
            // Extra contact/email entries per informant (Inquirer-Form pattern:
            // primary lives in contact_number/email, up to 2 extras each)
            'informants.*.additional_contact_numbers' => 'nullable|array|max:2',
            'informants.*.additional_contact_numbers.*' => 'string|max:50',
            'informants.*.additional_emails' => 'nullable|array|max:2',
            'informants.*.additional_emails.*' => 'nullable|email|max:255',
            // Existing-client contact/email edits — persisted on the renewal
            // payment JSON only; the original Client row is never overwritten.
            'client_contact_numbers' => 'nullable|array|max:3',
            'client_contact_numbers.*' => 'string|max:50',
            'client_emails' => 'nullable|array|max:3',
            'client_emails.*' => 'nullable|email|max:255',
            // Existing client edits (structured form composed to free-text Client columns)
            'full_name' => 'nullable|string|max:255',
            'address' => 'nullable|string|max:500',
            'contact_number' => 'nullable|string|max:50',
            'email' => 'nullable|email|max:255',
            // Structured client row (used to update linked inquiry when present)
            'client' => 'nullable|array',
            'client.last_name' => 'nullable|string|max:255',
            'client.first_name' => 'nullable|string|max:255',
            'client.middle_initial' => 'nullable|string|max:100',
            'client.gender' => 'nullable|string|max:20',
            'client.contact_number' => 'nullable|string|max:50',
            'client.email' => 'nullable|email|max:255',
            'client.address_no' => 'nullable|string|max:50',
            'client.street' => 'nullable|string|max:255',
            'client.municipality' => 'nullable|string|max:255',
            'client.barangay' => 'nullable|string|max:255',
        ]);

        // Server-side capacity check: if adding a new deceased, the plot must have room.
        if (! empty($validated['add_deceased']) && $contract->plot_id) {
            $plot = $contract->plot;
            if ($plot && $plot->remaining_capacity <= 0) {
                return response()->json([
                    'success' => false,
                    'error' => 'Plot has reached its maximum capacity ('.$plot->occupant_count.'/'.$plot->capacity.' occupied). Cannot add another deceased person.',
                    'code' => 'PLOT_FULL',
                ], 422);
            }
        }

        $contract = DB::transaction(function () use ($contract, $validated, $request) {
            // ── 0. Persist client edits from the renew form (composed free-text
            //    + structured row mapped onto the linked inquiry when present) ──
            $clientAttributes = array_intersect_key($validated, array_flip([
                'full_name', 'address', 'contact_number', 'email',
            ]));
            if ($contract->client && $clientAttributes !== []) {
                $contract->client->update($clientAttributes);
            }
            if ($contract->inquiry_id && ! empty($validated['client'])) {
                $c = $validated['client'];
                $inquiry = Inquiry::find($contract->inquiry_id);
                if ($inquiry) {
                    $inquiry->update(array_filter([
                        'inquirer_last_name' => $c['last_name'] ?? null,
                        'inquirer_first_name' => $c['first_name'] ?? null,
                        'inquirer_middle_initial' => $c['middle_initial'] ?? null,
                        'inquirer_gender' => $c['gender'] ?? null,
                        'contact_number' => $c['contact_number'] ?? null,
                        'email' => $c['email'] ?? null,
                        'informant_address_no' => $c['address_no'] ?? null,
                        'informant_address_street' => $c['street'] ?? null,
                        'informant_address_town' => $c['municipality'] ?? null,
                        'informant_address_brgy' => $c['barangay'] ?? null,
                    ], static fn ($v) => $v !== null));
                }
            }

            // ── 1. Handle deceased records ──
            if (! empty($validated['add_deceased'])) {
                $firstName = $validated['deceased_first_name'] ?? '';
                $lastName = $validated['deceased_last_name'] ?? '';
                $rawMiddle = $validated['deceased_middle_initial'] ?? '';
                $mi = \App\Support\NameFormat::middle($rawMiddle);
                $fullName = $mi !== '' ? "{$firstName} {$mi} {$lastName}" : "{$firstName} {$lastName}";
                $fullName = trim($fullName);
                if ($fullName === '') {
                    $fullName = null;
                }

                // Compute sort_order: max existing + 1
                $maxSort = $contract->deceasedRecords()->max('sort_order') ?? -1;

                DeceasedRecord::create([
                    'id' => 'dr-'.Str::uuid(),
                    'full_name' => $fullName,
                    'first_name' => $firstName,
                    'last_name' => $lastName,
                    'middle_initial' => $rawMiddle ?: null,
                    'gender' => $validated['deceased_gender'] ?? null,
                    'date_of_birth' => $validated['deceased_date_of_birth'] ?? null,
                    'date_of_death' => $validated['deceased_date_of_death'] ?? null,
                    'contract_id' => $contract->id,
                    'sort_order' => $maxSort + 1,
                    'data_status' => DeceasedRecord::deriveStatus(
                        $fullName,
                        $firstName,
                        $lastName,
                        $validated['deceased_date_of_birth'] ?? null,
                        $validated['deceased_date_of_death'] ?? null,
                    )[0],
                    'is_verified' => DeceasedRecord::deriveStatus(
                        $fullName,
                        $firstName,
                        $lastName,
                        $validated['deceased_date_of_birth'] ?? null,
                        $validated['deceased_date_of_death'] ?? null,
                    )[1],
                ]);

                // Refresh to pick up the new record
                $contract->load('deceasedRecords', 'deceasedRecord');
            }

            // ── 3. Record renewal payment ──
            $clientContacts = (isset($validated['client_contact_numbers']) || isset($validated['client_emails']))
                ? array_filter([
                    'contact_numbers' => $validated['client_contact_numbers'] ?? [],
                    'emails' => $validated['client_emails'] ?? [],
                ], static fn (array $v): bool => $v !== [])
                : [];

            $payment = Payment::create([
                'id' => 'pay-'.Str::uuid(),
                'contract_id' => $contract->id,
                'amount' => $validated['payment_amount'],
                'payment_date' => $validated['payment_date'],
                'payment_method' => $validated['payment_method'] ?? 'cash',
                'receipt_number' => $validated['receipt_number'],
                'collected_by' => $validated['collected_by'] ?? $request->user()?->id,
                'informants' => $validated['informants'] ?? null,
                'client_contacts' => $clientContacts !== [] ? $clientContacts : null,
                'notes' => ($validated['notes'] ?? null)
                    ? 'Renewal: '.$validated['notes']
                    : 'Renewal payment',
            ]);

            // Compute payment totals directly (skip autoAdvanceStatus —
            // we control the status transition explicitly below).
            $totalPaid = (float) $contract->payments()->sum('amount');
            $totalAmount = (float) $contract->total_amount + (float) ($contract->additional_fees_total ?? 0);

            // ── 4. Preserve original term dates on first renewal ──
            if (! $contract->original_commencement_date) {
                $contract->original_commencement_date = $contract->commencement_date;
                $contract->original_expiration_date = $contract->expiration_date;
            }

            // ── 5. New term: commence on payment_date; expire 10 years after
            //    max(payment_date, current expiration) so an early renew of
            //    2026→2036 in 2026 becomes 2026→2046 (not the same end year). ──
            $paymentDate = \Carbon\Carbon::parse($validated['payment_date']);
            $currentEnd = $contract->expiration_date
                ? \Carbon\Carbon::parse($contract->expiration_date->toDateString())
                : $paymentDate;
            $newCommencement = $paymentDate->toDateString();
            $newExpiration = $paymentDate->greaterThan($currentEnd)
                ? $paymentDate->copy()->addYears(10)->toDateString()
                : $currentEnd->copy()->addYears(10)->toDateString();

            // ── 6. Update contract for renewal cycle ──
            // workflow_reset_at marks entry into a current-system workflow
            // cycle. import_batch_id is intentionally left intact (provenance).
            $contract->update([
                'contract_type' => 'renewal',
                'commencement_date' => $newCommencement,
                'expiration_date' => $newExpiration,
                'contract_date' => $newCommencement,
                'renewal_count' => $contract->renewal_count + 1,
                'workflow_reset_at' => now(),
                'or_number' => $validated['receipt_number'],
                'date_paid' => $validated['payment_date'],
                'collected_by' => $validated['collected_by'] ?? $request->user()?->id,
                'amount_paid' => $totalPaid,
                'balance_remaining' => max(0, $totalAmount - $totalPaid),
                'status' => Contract::STATUS_PAID,
                'term_status' => 'active',
                // Clear approval/release timestamps for the new renewal cycle
                'approved_by_treasurer_at' => null,
                'approved_by_mayor_at' => null,
                'reapproved_by_treasurer_at' => null,
                'reapproved_by_mayor_at' => null,
            ]);

            $contract->refresh();

            return $contract;
        });

        ActivityLog::record('RENEW_CONTRACT', 'Contracts', "Renewed contract {$contract->contract_number} — new term {$contract->commencement_date} to {$contract->expiration_date}", $request);

        // Email the client a PDF of the renewed contract (the current cycle's
        // document). Runs after the renewal transaction has committed, so an
        // SMTP failure never reverts the renewal.
        $documentEmail = app(ContractDocumentEmailService::class)->send(
            $contract,
            EmailLog::TYPE_CONTRACT_DOCUMENT_RENEWED,
            $request,
        );

        return response()->json([
            'success' => true,
            'message' => 'Contract renewed. Next: Generate Contract → Approval → Release.',
            'data' => $contract->load(['client', 'plot', 'preparedBy', 'deceasedRecord', 'deceasedRecords', 'payments']),
            'document_email' => $documentEmail,
        ]);
    }

    /**
     * Add an additional fee (penalty, surcharge, adjustment) to a contract.
     */
    public function storeFee(Request $request, string $contractId): JsonResponse
    {
        $contract = Contract::find($contractId);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        $data = $request->validate([
            'fee_type' => ['required', 'string', 'in:penalty,surcharge,adjustment,other'],
            'amount' => ['required', 'numeric', 'min:0.01'],
            'description' => ['nullable', 'string', 'max:500'],
        ]);

        $fee = $contract->addFee(
            $data['fee_type'],
            $data['amount'],
            $data['description'] ?? null,
            $request->user()?->id,
        );

        ActivityLog::record('ADD_CONTRACT_FEE', 'Contracts', "Added {$data['fee_type']} fee of ".Money::format($data['amount'])." to contract {$contract->contract_number}", $request);

        return response()->json([
            'success' => true,
            'data' => $fee->load('addedByUser'),
            'contract' => $contract->fresh()->load(['client', 'plot', 'additionalFees']),
        ], 201);
    }

    /**
     * List additional fees for a contract.
     */
    public function indexFees(string $contractId): JsonResponse
    {
        $contract = Contract::find($contractId);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        $fees = $contract->additionalFees()->with('addedByUser')->orderByDesc('created_at')->get();

        return response()->json(['success' => true, 'data' => $fees]);
    }

    /**
     * Delete an additional fee from a contract.
     */
    public function destroyFee(Request $request, string $contractId, string $feeId): JsonResponse
    {
        $contract = Contract::find($contractId);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        $fee = ContractAdditionalFee::where('contract_id', $contractId)->find($feeId);

        if (! $fee) {
            return response()->json(['success' => false, 'error' => 'Fee not found'], 404);
        }

        $fee->delete();

        $contract->additional_fees_total = $contract->additionalFees()->sum('amount');
        $contract->save();
        $contract->refreshPaymentTotals();

        ActivityLog::record('DELETE_CONTRACT_FEE', 'Contracts', "Deleted fee {$feeId} (".Money::format($fee->amount).") from contract {$contract->contract_number}", $request);

        return response()->json(['success' => true, 'contract' => $contract->fresh()->load(['client', 'plot', 'additionalFees'])]);
    }

    private static function combineDeceasedName(array $data): string
    {
        $last = $data['deceased_last_name'] ?? '';
        $first = $data['deceased_first_name'] ?? '';
        $mi = \App\Support\NameFormat::middle($data['deceased_middle_initial'] ?? null);

        if ($last && $first) {
            return $mi !== '' ? "{$first} {$mi} {$last}" : "{$first} {$last}";
        }

        return $data['deceased_name_new'] ?? '';
    }
}
