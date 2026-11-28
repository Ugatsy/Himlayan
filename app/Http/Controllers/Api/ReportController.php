<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Burial;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Reports Center registers. Each endpoint mirrors one report tab's filter
 * model server-side: filtered pagination for the preview, SQL aggregates for
 * the summary cards, and `per_page=all` for CSV/Excel export (the client
 * re-fetches with the same filters instead of holding the whole table).
 */
class ReportController extends Controller
{
    /**
     * Contract Register — read-only deed-contract book. Filter semantics
     * match the old client-side filter in ContractRegisterReport exactly
     * (payment status derived from amount_paid/balance_remaining, dates on
     * coalesce(date_paid, contract_date), section/plot through the relation).
     */
    public function contracts(Request $request): JsonResponse
    {
        [$page, $perPage] = $this->pageParams($request);

        $query = Contract::query()
            ->with([
                'client' => fn ($q) => $q->select([
                    'id', 'first_name', 'last_name', 'middle_name', 'full_name',
                    'contact_number', 'email', 'address', 'address_no', 'street', 'barangay', 'municipality',
                ]),
                'plot' => fn ($q) => $q->select([
                    'id', 'plot_number', 'section', 'lot_type', 'actual_width_m', 'actual_length_m',
                ]),
                'deceasedRecord' => fn ($q) => $q->select(['id', 'contract_id', 'full_name', 'date_of_birth', 'date_of_death']),
            ])
            ->orderByDesc('created_at')
            ->orderByDesc('id');

        $this->applyContractFilters($query, $request);

        // Reorder the aggregate clones: MySQL's ONLY_FULL_GROUP_BY rejects
        // COUNT/SUM selects that still carry an ORDER BY on bare columns.
        $total = (clone $query)->reorder()->count();
        $summary = (clone $query)->reorder()->selectRaw(
            'count(*) as total_rows, coalesce(sum(coalesce(total_amount, 0) + coalesce(additional_fees_total, 0)), 0) as total_due, '
            . 'coalesce(sum(amount_paid), 0) as total_paid, coalesce(sum(balance_remaining), 0) as balance'
        )->first();

        $rows = $this->slice($query, $page, $perPage)
            ->get()
            ->map(fn (Contract $c) => $this->contractRow($c))
            ->values();

        return response()->json([
            'success' => true,
            'data' => $rows,
            'meta' => $this->meta($page, $perPage, $total),
            'summary' => [
                'total' => (int) ($summary->total_rows ?? 0),
                'total_due' => (float) ($summary->total_due ?? 0),
                'total_paid' => (float) ($summary->total_paid ?? 0),
                'balance' => (float) ($summary->balance ?? 0),
            ],
        ]);
    }

    /**
     * Burial History + Financial/Lot-Rental Ledger — one endpoint, two filter
     * dialects (`report=history|ledger`): the date field, the status filter,
     * and the OR-number column differ, everything else is shared. Ordering
     * matches the map sidebar / MTO ledger read.
     */
    public function burials(Request $request): JsonResponse
    {
        [$page, $perPage] = $this->pageParams($request);
        $dialect = $request->input('report') === 'ledger' ? 'ledger' : 'history';

        $query = Burial::query();
        if ($dialect === 'ledger') {
            $query->fromSub($this->ledgerEntries(), 'burials');
        }
        $query->with(['plot' => fn ($q) => $q->select(['id', 'plot_number', 'section'])])
            ->orderByRaw("coalesce(section, '') asc")
            ->orderByRaw(
                DB::getDriverName() === 'pgsql'
                    ? "nullif(ledger_number, '')::integer asc"
                    : "CAST(nullif(ledger_number, '') AS UNSIGNED) asc"
            )
            ->orderBy('created_at')
            ->orderBy('id');

        $this->applyBurialFilters($query, $request, $dialect);

        $total = (clone $query)->reorder()->count();
        $summary = (clone $query)->reorder()->selectRaw($dialect === 'ledger'
            ? 'count(*) as total_rows, '
                . 'sum(case when coalesce(amount_paid, 0) > 0 then 1 else 0 end) as with_payment, '
                . 'coalesce(sum(case when coalesce(amount_paid, 0) > 0 then amount_paid else 0 end), 0) as total_paid'
            : "count(*) as total_rows, "
                . "sum(case when burial_status = 'completed' then 1 else 0 end) as completed, "
                . "sum(case when burial_status = 'scheduled' then 1 else 0 end) as scheduled, "
                . "count(distinct nullif(coalesce(nullif(burials.section, ''), "
                . "(select plots.section from plots where plots.id = burials.plot_id and plots.deleted_at is null)), '')) as sections"
        )->first();

        $rows = $this->slice($query, $page, $perPage)
            ->get()
            ->map(fn (Burial $b) => $this->burialRow($b))
            ->values();

        $summaryPayload = $dialect === 'ledger'
            ? [
                'total' => (int) ($summary->total_rows ?? 0),
                'with_payment' => (int) ($summary->with_payment ?? 0),
                'total_paid' => (float) ($summary->total_paid ?? 0),
                'without_payment' => (int) ($summary->total_rows ?? 0) - (int) ($summary->with_payment ?? 0),
            ]
            : [
                'total' => (int) ($summary->total_rows ?? 0),
                'completed' => (int) ($summary->completed ?? 0),
                'scheduled' => (int) ($summary->scheduled ?? 0),
                'sections' => (int) ($summary->sections ?? 0),
            ];

        return response()->json([
            'success' => true,
            'data' => $rows,
            'meta' => $this->meta($page, $perPage, $total),
            'summary' => $summaryPayload,
        ]);
    }

    private function ledgerEntries(): QueryBuilder
    {
        // A snapshot can supply context for multiple receipts, but never their money.
        $snapshot = DB::table('burials as snapshot')
            ->select('snapshot.id')
            ->whereColumn('snapshot.contract_id', 'contracts.id')
            ->orderByRaw("case when snapshot.burial_status = 'completed' then 0 else 1 end")
            ->orderByDesc('snapshot.created_at')->orderByDesc('snapshot.id')->limit(1);

        $context = [
            'ledger_number', 'burial_date', 'burial_status', 'death_certificate_number',
            'notes', 'tomb_lot_no', 'tomb_lot_letter', 'tomb_size', 'informant_name',
            'informant_address_no', 'informant_address_street', 'informant_address_brgy',
            'informant_address_town', 'remarks', 'section',
        ];
        $receipts = DB::table('payments')
            ->join('contracts', 'contracts.id', '=', 'payments.contract_id')
            ->leftJoin('burials as b', fn ($join) => $join->where('b.id', '=', $snapshot))
            ->selectRaw('payments.id, payments.created_at, coalesce(b.plot_id, contracts.plot_id) as plot_id, '
                .'date(payments.payment_date) as date_paid, payments.receipt_number, payments.amount as amount_paid, '
                .'coalesce(b.deceased_name, contracts.deceased_name_old) as deceased_name, '
                .'coalesce(b.deceased_name_new, contracts.deceased_name_new) as deceased_name_new, '
                .'coalesce(b.date_of_birth, contracts.born_on_new) as date_of_birth, '
                .'coalesce(b.date_of_death, contracts.died_on_old) as date_of_death, '
                .'coalesce(b.date_of_death_new, contracts.died_on_new) as date_of_death_new, '
                .'b.term_begin, b.term_end')
            ->addSelect(array_map(fn (string $column) => "b.$column", $context));

        // Keep legacy ledger entries only where there are no receipt records for the contract.
        $legacy = DB::table('burials as b')->select([
            'id', 'created_at', 'plot_id', 'date_paid', 'receipt_number', 'amount_paid',
            'deceased_name', 'deceased_name_new', 'date_of_birth', 'date_of_death',
            'date_of_death_new', 'term_begin', 'term_end', ...$context,
        ])->whereNotExists(fn ($q) => $q->selectRaw('1')->from('payments')
            ->whereColumn('payments.contract_id', 'b.contract_id'));

        return $receipts->unionAll($legacy);
    }

    /**
     * Deceased Register — searchable person registry with contract/plot
     * context. Ordering matches DeceasedRecordController::index.
     */
    public function deceased(Request $request): JsonResponse
    {
        [$page, $perPage] = $this->pageParams($request);

        $query = DeceasedRecord::query()
            ->with([
                'plot' => fn ($p) => $p->select(['id', 'plot_number', 'section', 'lot_type']),
                'contract' => fn ($q) => $q->select([
                    'id', 'client_id', 'plot_id', 'contract_number',
                ])->with([
                    'client' => fn ($c) => $c->select([
                        'id', 'first_name', 'last_name', 'middle_name', 'full_name', 'contact_number',
                    ]),
                    'plot' => fn ($p) => $p->select(['id', 'plot_number', 'section', 'lot_type']),
                ]),
                'inquiry' => fn ($q) => $q->select(['id', 'full_name']),
            ])
            ->orderByDesc('date_of_death')
            ->orderByDesc('created_at');

        $this->applyDeceasedFilters($query, $request);

        $total = (clone $query)->reorder()->count();
        $summary = (clone $query)->reorder()->selectRaw(
            'count(*) as total_rows, '
            . 'sum(case when contract_id is not null then 1 else 0 end) as with_contract, '
            . "sum(case when lower(coalesce(gender, '')) = 'male' then 1 else 0 end) as male, "
            . "sum(case when lower(coalesce(gender, '')) = 'female' then 1 else 0 end) as female"
        )->first();

        $rows = $this->slice($query, $page, $perPage)
            ->get()
            ->map(fn (DeceasedRecord $r) => $this->deceasedRow($r))
            ->values();

        return response()->json([
            'success' => true,
            'data' => $rows,
            'meta' => $this->meta($page, $perPage, $total),
            'summary' => [
                'total' => (int) ($summary->total_rows ?? 0),
                'with_contract' => (int) ($summary->with_contract ?? 0),
                'male' => (int) ($summary->male ?? 0),
                'female' => (int) ($summary->female ?? 0),
            ],
        ]);
    }

    /**
     * Plot & Occupancy — inventory with live contract-derived occupancy.
     * Filter semantics match the old client filter in OccupancyReport
     * exactly: computed status via wherePlotStatus, case-insensitive exact
     * section, plot substring, search over plot_number/section/notes/name,
     * date range on created_at. Occupancy is computed in SQL through
     * PlotOccupancyService's SQL helpers — the Plot accessors each fire a
     * query per row. Used capacity is qualifying contracts PLUS direct
     * (contract-less) deceased records — each direct record is a real,
     * unpapered burial that occupies one space, not merely a flag that
     * flips availability — matching PlotOccupancyService::usedCapacity().
     */
    public function occupancy(Request $request): JsonResponse
    {
        [$page, $perPage] = $this->pageParams($request);

        $countSql = Plot::activeContractCountSql();
        $directSql = \App\Services\PlotOccupancyService::directDeceasedCountSql();
        $usedSql = "({$countSql} + {$directSql})";

        $query = Plot::query()
            ->selectRaw("plots.*, ({$countSql}) as active_contract_count, ({$directSql}) as direct_deceased_count")
            ->orderBy('plot_number')
            ->orderBy('id');

        $this->applyOccupancyFilters($query, $request);

        // Reorder + replace the row columns: aggregate clones must not carry
        // the select or the ORDER BY (MySQL ONLY_FULL_GROUP_BY).
        $total = (clone $query)->reorder()->count();
        // Aggregate projected counts so strict MySQL does not treat nested
        // correlated occupancy subqueries as ungrouped outer columns.
        $summaryRows = (clone $query)->reorder()->select('plots.capacity')
            ->selectRaw("{$usedSql} as used_capacity");
        $summary = DB::query()->fromSub($summaryRows, 'occupancy_rows')->selectRaw(
            'count(*) as total_rows, '
            . 'sum(case when used_capacity = 0 then 1 else 0 end) as available, '
            . 'sum(case when used_capacity > 0 and used_capacity < coalesce(capacity, 0) then 1 else 0 end) as occupied, '
            . 'sum(case when used_capacity >= coalesce(capacity, 0) then 1 else 0 end) as full'
        )->first();

        $rows = $this->slice($query, $page, $perPage)
            ->get()
            ->map(fn (Plot $p) => $this->occupancyRow($p))
            ->values();

        // Section dropdown options — whole inventory, unfiltered (matches the
        // old uniqueSections() over every loaded plot).
        $sections = Plot::query()
            ->whereNotNull('section')
            ->where('section', '!=', '')
            ->distinct()
            ->orderBy('section')
            ->pluck('section');

        return response()->json([
            'success' => true,
            'data' => $rows,
            'meta' => $this->meta($page, $perPage, $total),
            'summary' => [
                'total' => (int) ($summary->total_rows ?? 0),
                'available' => (int) ($summary->available ?? 0),
                'occupied' => (int) ($summary->occupied ?? 0),
                'full' => (int) ($summary->full ?? 0),
            ],
            'sections' => $sections,
        ]);
    }

    /**
     * @return array{0: int, 1: int|null} [page, perPage|null-for-all]
     */
    private function pageParams(Request $request): array
    {
        $page = max(1, (int) $request->input('page', 1));
        $raw = (string) $request->input('per_page', '25');
        if ($raw === 'all') {
            return [$page, null];
        }

        return [$page, min(100, max(1, (int) $raw))];
    }

    /**
     * @template TModel of \Illuminate\Database\Eloquent\Model
     *
     * @param  Builder<TModel>  $query
     * @return Builder<TModel>
     */
    private function slice(Builder $query, int $page, ?int $perPage): Builder
    {
        if ($perPage === null) {
            return $query;
        }

        return $query->skip(($page - 1) * $perPage)->take($perPage);
    }

    /** @return array<string, mixed> */
    private function meta(int $page, ?int $perPage, int $total): array
    {
        return [
            'current_page' => $page,
            'per_page' => $perPage ?? $total,
            'total' => $total,
            'last_page' => $perPage === null ? 1 : max(1, (int) ceil($total / $perPage)),
        ];
    }

    /** Case-insensitive "contains" against a nullable text column. */
    private function likeWhere(Builder $query, string $column, string $like): void
    {
        $query->orWhereRaw("lower(coalesce({$column}, '')) like ?", [$like]);
    }

    private function applyContractFilters(Builder $query, Request $request): void
    {
        $status = trim((string) $request->input('status', ''));
        if ($status !== '' && $status !== 'all') {
            $query->where('status', $status);
        }

        $type = trim((string) $request->input('contract_type', ''));
        if ($type !== '' && $type !== 'all') {
            $query->where('contract_type', $type);
        }

        $payment = trim((string) $request->input('payment', ''));
        $credited = fn (Builder $q) => $q->whereNotNull('renewed_from_contract_id')
            ->whereRaw('coalesce(prepaid_credit_amount, 0) > 0')
            ->whereRaw('coalesce(total_amount, 0) + coalesce(additional_fees_total, 0) = 0')
            ->whereRaw('coalesce(balance_remaining, 0) = 0');
        match ($payment) {
            'paid' => $query->whereRaw('coalesce(balance_remaining, 0) <= 0')
                ->where(fn (Builder $q) => $q->where('amount_paid', '>', 0)->orWhere($credited)),
            'outstanding' => $query->where('amount_paid', '>', 0)
                ->whereRaw('coalesce(balance_remaining, 0) > 0'),
            'unpaid' => $query->whereRaw('coalesce(amount_paid, 0) <= 0')->whereNot($credited),
            default => null,
        };

        $section = trim((string) $request->input('section', ''));
        if ($section !== '') {
            $query->whereHas('plot', fn (Builder $p) => $p->whereRaw(
                "lower(coalesce(section, '')) = ?",
                [strtolower($section)]
            ));
        }

        $plot = trim((string) $request->input('plot', ''));
        if ($plot !== '') {
            $query->whereHas('plot', fn (Builder $p) => $p->whereRaw(
                "lower(coalesce(plot_number, '')) like ?",
                ['%' . mb_strtolower($plot) . '%']
            ));
        }

        $orNumber = trim((string) $request->input('or_number', ''));
        if ($orNumber !== '') {
            $query->whereRaw("lower(coalesce(or_number, '')) like ?", ['%' . mb_strtolower($orNumber) . '%']);
        }

        $from = trim((string) $request->input('date_from', ''));
        if ($from !== '') {
            $query->whereRaw('coalesce(date_paid, contract_date) >= ?', [$from]);
        }
        $to = trim((string) $request->input('date_to', ''));
        if ($to !== '') {
            $query->whereRaw('coalesce(date_paid, contract_date) <= ?', [$to]);
        }

        $search = trim((string) $request->input('q', ''));
        if ($search !== '') {
            $like = '%' . mb_strtolower($search) . '%';
            $query->where(function (Builder $q) use ($like) {
                foreach (['contract_number', 'deceased_name_new', 'deceased_name_old', 'or_number', 'status'] as $column) {
                    $this->likeWhere($q, $column, $like);
                }
                // The closure bodies below must start with an ANDed nested
                // group: a leading orWhereRaw inside whereHas compiles as
                // `fk = ? or (like …)` and makes the EXISTS always true.
                $q->orWhereHas('client', function (Builder $c) use ($like) {
                    $c->where(function (Builder $w) use ($like) {
                        foreach (['first_name', 'last_name', 'full_name'] as $column) {
                            $this->likeWhere($w, $column, $like);
                        }
                    });
                });
                $q->orWhereHas('plot', function (Builder $p) use ($like) {
                    $p->where(fn (Builder $w) => $this->likeWhere($w, 'plot_number', $like));
                });
            });
        }
    }

    private function applyBurialFilters(Builder $query, Request $request, string $dialect): void
    {
        $from = trim((string) $request->input('date_from', ''));
        $to = trim((string) $request->input('date_to', ''));
        $dateExpr = $dialect === 'ledger' ? 'coalesce(date_paid, burial_date)' : 'burial_date';
        if ($from !== '') {
            $query->whereRaw("date({$dateExpr}) >= ?", [$from]);
        }
        if ($to !== '') {
            $query->whereRaw("date({$dateExpr}) <= ?", [$to]);
        }

        $status = trim((string) $request->input('status', ''));
        if ($status !== '' && $status !== 'all') {
            if ($dialect === 'ledger') {
                if ($status === 'paid') {
                    $query->whereRaw('coalesce(amount_paid, 0) > 0');
                } elseif ($status === 'outstanding') {
                    $query->whereRaw('coalesce(amount_paid, 0) <= 0');
                }
            } else {
                $query->where('burial_status', $status);
            }
        }

        $section = trim((string) $request->input('section', ''));
        if ($section !== '') {
            $like = strtolower($section);
            $query->where(function (Builder $q) use ($like) {
                $q->whereRaw("lower(coalesce(section, '')) = ?", [$like])
                    ->orWhere(function (Builder $inner) use ($like) {
                        $inner->where(fn (Builder $w) => $w->whereNull('section')->orWhere('section', ''))
                            ->whereHas('plot', fn (Builder $p) => $p->whereRaw(
                                "lower(coalesce(section, '')) = ?",
                                [$like]
                            ));
                    });
            });
        }

        $plot = trim((string) $request->input('plot', ''));
        if ($plot !== '') {
            $like = '%' . mb_strtolower($plot) . '%';
            $query->where(function (Builder $q) use ($like) {
                $q->whereRaw("lower(coalesce(tomb_lot_no, '')) like ?", [$like])
                    ->orWhereHas('plot', fn (Builder $p) => $p->whereRaw(
                        "lower(coalesce(plot_number, '')) like ?",
                        [$like]
                    ));
            });
        }

        $orNumber = trim((string) $request->input('or_number', ''));
        if ($orNumber !== '' && $dialect === 'ledger') {
            $query->whereRaw("lower(coalesce(receipt_number, '')) like ?", ['%' . mb_strtolower($orNumber) . '%']);
        }

        $search = trim((string) $request->input('q', ''));
        if ($search !== '') {
            $like = '%' . mb_strtolower($search) . '%';
            $query->where(function (Builder $q) use ($like) {
                foreach ([
                    'deceased_name', 'deceased_name_new', 'ledger_number', 'death_certificate_number',
                    'section', 'tomb_lot_no', 'receipt_number', 'informant_name',
                ] as $column) {
                    $this->likeWhere($q, $column, $like);
                }
            });
        }
    }

    private function applyDeceasedFilters(Builder $query, Request $request): void
    {
        $gender = trim((string) $request->input('gender', ''));
        if ($gender !== '' && $gender !== 'all') {
            $query->whereRaw('lower(coalesce(gender, \'\' )) = ?', [strtolower($gender)]);
        }

        $from = trim((string) $request->input('date_from', ''));
        if ($from !== '') {
            $query->where('date_of_death', '>=', $from);
        }
        $to = trim((string) $request->input('date_to', ''));
        if ($to !== '') {
            $query->where('date_of_death', '<=', $to);
        }

        $section = trim((string) $request->input('section', ''));
        $plot = trim((string) $request->input('plot', ''));
        if ($section !== '' || $plot !== '') {
            $this->whereDeceasedPlot($query, function (Builder $p) use ($section, $plot) {
                if ($section !== '') {
                    $p->whereRaw("lower(coalesce(section, '')) = ?", [strtolower($section)]);
                }
                if ($plot !== '') {
                    $p->whereRaw("lower(coalesce(plot_number, '')) like ?", ['%' . mb_strtolower($plot) . '%']);
                }
            });
        }

        $search = trim((string) $request->input('q', ''));
        if ($search !== '') {
            $like = '%' . mb_strtolower($search) . '%';
            $query->where(function (Builder $q) use ($like) {
                foreach (['full_name', 'first_name', 'last_name'] as $column) {
                    $this->likeWhere($q, $column, $like);
                }
                // Same leading-orWhere guard as the contracts search: every
                // whereHas closure body starts with an ANDed nested group.
                $q->orWhereHas('contract', function (Builder $c) use ($like) {
                    $c->where(function (Builder $w) use ($like) {
                        $this->likeWhere($w, 'contract_number', $like);
                        $w->orWhereHas('client', function (Builder $client) use ($like) {
                            $client->where(function (Builder $inner) use ($like) {
                                foreach (['first_name', 'last_name', 'full_name'] as $column) {
                                    $this->likeWhere($inner, $column, $like);
                                }
                            });
                        });
                    });
                });
                $q->orWhereHas('inquiry', function (Builder $i) use ($like) {
                    $i->where(fn (Builder $w) => $this->likeWhere($w, 'full_name', $like));
                });
                $q->orWhere(fn (Builder $w) => $this->whereDeceasedPlot($w, fn (Builder $p) =>
                    $p->whereRaw("lower(coalesce(plot_number, '')) like ?", [$like])));
            });
        }
    }

    private function whereDeceasedPlot(Builder $query, \Closure $matches): void
    {
        $query->where(fn (Builder $q) => $q->whereHas('contract.plot', $matches)
            ->orWhere(fn (Builder $direct) => $direct->whereDoesntHave('contract.plot')->whereHas('plot', $matches)));
    }

    private function applyOccupancyFilters(Builder $query, Request $request): void
    {
        $status = trim((string) $request->input('status', ''));
        if ($status !== '' && $status !== 'all') {
            $query->wherePlotStatus($status);
        }

        $lotType = trim((string) $request->input('lot_type', ''));
        if ($lotType !== '' && $lotType !== 'all') {
            $query->where('lot_type', $lotType === 'individual' ? 'single' : $lotType);
        }

        $section = trim((string) $request->input('section', ''));
        if ($section !== '') {
            $query->whereRaw("lower(coalesce(section, '')) = ?", [strtolower($section)]);
        }

        $plot = trim((string) $request->input('plot', ''));
        if ($plot !== '') {
            $query->whereRaw("lower(coalesce(plot_number, '')) like ?", ['%' . mb_strtolower($plot) . '%']);
        }

        $from = trim((string) $request->input('date_from', ''));
        if ($from !== '') {
            $query->whereDate('updated_at', '>=', $from);
        }
        $to = trim((string) $request->input('date_to', ''));
        if ($to !== '') {
            $query->whereDate('updated_at', '<=', $to);
        }

        $search = trim((string) $request->input('q', ''));
        if ($search !== '') {
            $like = '%' . mb_strtolower($search) . '%';
            $query->where(function (Builder $q) use ($like) {
                foreach (['plot_number', 'section', 'notes', 'name'] as $column) {
                    $this->likeWhere($q, $column, $like);
                }
            });
        }
    }

    /** @return array<string, mixed> */
    private function contractRow(Contract $c): array
    {
        return [
            'id' => $c->id,
            'contract_number' => $c->contract_number,
            'status' => $c->status,
            'contract_type' => $c->contract_type,
            'lot_type' => $c->lot_type,
            'or_number' => $c->or_number,
            'date_paid' => $c->date_paid?->toDateString(),
            'contract_date' => $c->contract_date?->toDateString(),
            'commencement_date' => $c->commencement_date?->toDateString(),
            'expiration_date' => $c->expiration_date?->toDateString(),
            'total_amount' => $c->total_amount,
            'total_due' => round((float) $c->total_amount + (float) $c->additional_fees_total, 2),
            'amount_paid' => $c->amount_paid,
            'balance_remaining' => $c->balance_remaining,
            'deceased_name_new' => $c->deceased_name_new,
            'deceased_name_old' => $c->deceased_name_old,
            'born_on_new' => $c->born_on_new?->toDateString(),
            'died_on_new' => $c->died_on_new?->toDateString(),
            'died_on_old' => $c->died_on_old?->toDateString(),
            'dimension' => $c->dimension,
            'lot_area' => $c->lot_area,
            'client' => $c->client === null ? null : [
                'id' => $c->client->id,
                'first_name' => $c->client->first_name,
                'last_name' => $c->client->last_name,
                'middle_name' => $c->client->middle_name,
                'full_name' => $c->client->full_name,
                'contact_number' => $c->client->contact_number,
                'email' => $c->client->email,
                'address' => $c->client->address,
                'address_no' => $c->client->address_no,
                'street' => $c->client->street,
                'barangay' => $c->client->barangay,
                'municipality' => $c->client->municipality,
            ],
            'plot' => $c->plot === null ? null : [
                'id' => $c->plot->id,
                'plot_number' => $c->plot->plot_number,
                'section' => $c->plot->section,
                'lot_type' => $c->plot->lot_type,
                'actual_width_m' => $c->plot->actual_width_m,
                'actual_length_m' => $c->plot->actual_length_m,
            ],
            'deceased_record' => $c->deceasedRecord === null ? null : [
                'full_name' => $c->deceasedRecord->full_name,
                'date_of_birth' => $c->deceasedRecord->date_of_birth?->toDateString(),
                'date_of_death' => $c->deceasedRecord->date_of_death?->toDateString(),
            ],
        ];
    }

    /** @return array<string, mixed> */
    private function burialRow(Burial $b): array
    {
        return [
            'id' => $b->id,
            'burial_date' => $b->burial_date?->toDateString(),
            'burial_status' => $b->burial_status,
            'deceased_name' => $b->deceased_name,
            'deceased_name_new' => $b->deceased_name_new,
            'date_of_birth' => $b->date_of_birth?->toDateString(),
            'date_of_death' => $b->date_of_death?->toDateString(),
            'date_of_death_new' => $b->date_of_death_new?->toDateString(),
            'section' => $b->section,
            'tomb_lot_no' => $b->tomb_lot_no,
            'tomb_lot_letter' => $b->tomb_lot_letter,
            'tomb_size' => $b->tomb_size,
            'ledger_number' => $b->ledger_number,
            'death_certificate_number' => $b->death_certificate_number,
            'notes' => $b->notes,
            'date_paid' => $b->date_paid?->toDateString(),
            'receipt_number' => $b->receipt_number,
            'amount_paid' => $b->amount_paid,
            'term_begin' => $b->term_begin,
            'term_end' => $b->term_end,
            'informant_name' => $b->informant_name,
            'informant_address_no' => $b->informant_address_no,
            'informant_address_street' => $b->informant_address_street,
            'informant_address_brgy' => $b->informant_address_brgy,
            'informant_address_town' => $b->informant_address_town,
            'remarks' => $b->remarks,
            'plot' => $b->plot === null ? null : [
                'id' => $b->plot->id,
                'plot_number' => $b->plot->plot_number,
                'section' => $b->plot->section,
            ],
        ];
    }

    /** @return array<string, mixed> */
    private function deceasedRow(DeceasedRecord $r): array
    {
        return [
            'id' => $r->id,
            'full_name' => $r->full_name,
            'first_name' => $r->first_name,
            'last_name' => $r->last_name,
            'middle_initial' => $r->middle_initial,
            'gender' => $r->gender,
            'date_of_birth' => $r->date_of_birth?->toDateString(),
            'date_of_death' => $r->date_of_death?->toDateString(),
            'contract_id' => $r->contract_id,
            'plot_id' => $r->plot_id,
            'legacy_plot_location' => $r->legacy_plot_location,
            'import_batch_id' => $r->import_batch_id,
            'plot' => $r->plot === null ? null : [
                'id' => $r->plot->id, 'plot_number' => $r->plot->plot_number,
                'section' => $r->plot->section, 'lot_type' => $r->plot->lot_type,
            ],
            'inquiry_id' => $r->inquiry_id,
            'created_at' => $r->created_at?->toIso8601String(),
            'contract' => $r->contract === null ? null : [
                'id' => $r->contract->id,
                'contract_number' => $r->contract->contract_number,
                'client' => $r->contract->client === null ? null : [
                    'id' => $r->contract->client->id,
                    'full_name' => $r->contract->client->full_name,
                    'first_name' => $r->contract->client->first_name,
                    'last_name' => $r->contract->client->last_name,
                    'middle_name' => $r->contract->client->middle_name,
                    'contact_number' => $r->contract->client->contact_number,
                ],
                'plot' => $r->contract->plot === null ? null : [
                    'id' => $r->contract->plot->id,
                    'plot_number' => $r->contract->plot->plot_number,
                    'section' => $r->contract->plot->section,
                    'lot_type' => $r->contract->plot->lot_type,
                ],
            ],
            'inquiry' => $r->inquiry === null ? null : [
                'id' => $r->inquiry->id,
                'full_name' => $r->inquiry->full_name,
            ],
        ];
    }

    /**
     * Occupancy is derived from the `active_contract_count` and
     * `direct_deceased_count` subquery columns selected by occupancy() — same
     * used-capacity rule as PlotOccupancyService::usedCapacity(), without its
     * per-row query. Each direct deceased record is one used space, exactly
     * like a qualifying contract, not merely an availability flag.
     *
     * @return array<string, mixed>
     */
    private function occupancyRow(Plot $p): array
    {
        $active = (int) ($p->active_contract_count ?? 0);
        $directDeceased = (int) ($p->direct_deceased_count ?? 0);
        $used = $active + $directDeceased;
        $capacity = (int) $p->capacity;
        $status = $used === 0
            ? 'available'
            : (($used >= $capacity) ? 'full' : 'occupied');

        return [
            'id' => $p->id,
            'plot_number' => $p->plot_number,
            'section' => $p->section,
            'lot_type' => $p->lot_type,
            'status' => $p->status,
            'computed_status' => $status,
            'capacity' => $p->capacity,
            'occupant_count' => $used,
            'remaining_capacity' => max(0, $capacity - $used),
            'created_at' => $p->created_at,
            'updated_at' => $p->updated_at?->toDateString(),
        ];
    }
}
