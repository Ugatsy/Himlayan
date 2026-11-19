<?php

namespace App\Services;

use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Models\Plot;

/**
 * Single source of truth for plot occupancy. Three call sites used to derive
 * this independently (the `computed_status` PHP accessor, the SQL scope used
 * by filters/reports, and the two observers that write the cached
 * `plots.status` column) and only the PHP accessor accounted for a direct
 * (contract-less) deceased record at all. This service is what all of them
 * now delegate to.
 *
 * Occupancy unit: "used capacity" is qualifying_contract_count +
 * occupying_direct_deceased_count. Each qualifying contract (status not
 * draft/cancelled/for_plot_assignment) is one allocation unit regardless of
 * how many deceased records are attached to it (a contract may itself bundle
 * several deceased, e.g. a family interment under one lease — that is not
 * double capacity). Each *direct* (contract-less) deceased record
 * (deceased_records.plot_id set, contract_id null) that counts as
 * "occupying" — see directDeceasedCountSql()'s docblock for exactly which
 * ones qualify (Task 1, fourth follow-up session: a manually created one
 * always does; an imported one needs historical_occupancy_confirmed) —
 * physically occupies one space exactly like a qualifying contract does: a
 * capacity-1 plot with one occupying direct deceased record and zero
 * contracts is "full", not merely "occupied with 0 used". Deceased records
 * attached *through* a contract are never added again here (they ride on
 * that contract's single allocation unit) — see summary()'s `deceased_count`
 * for the separate "how many people" display metric, which (unlike
 * used_capacity) counts every associated record regardless of confirmation.
 * docs/automatic-plot-matching-implementation.md §0.2/§1 point B.
 */
class PlotOccupancyService
{
    /**
     * A contract counts toward occupancy when it is any non-draft/cancelled/
     * for_plot_assignment status, OR when it is a `draft` **imported**
     * contract flagged `historical_occupancy_confirmed`.
     *
     * The automatic matchers (LegacyPlotMatcher/PlotMatchingService) leave a
     * matched imported contract in `draft` (they never auto-advance
     * payment/approval/release), so without this carve-out a historical
     * grave would display "available" purely because nobody has re-approved
     * its paperwork. The importer sets the flag on every row that names a
     * deceased (ImportController::insertChunk()); a payment-only row, a
     * manually created draft and a reservation never carry it.
     *
     * A date of death is NOT required: historical registers routinely lack
     * one, and a missing date stays null rather than blocking occupancy.
     *
     * Applied identically wherever a Contract query builder exists
     * (Plot::occupyingContracts() relation, recomputeCachedStatus()) via
     * applyOccupyingContractScope(); activeContractCountSql()'s own
     * correlated-subquery string mirrors it for callers (wherePlotStatus(),
     * ReportController::occupancy()) that cannot use a query builder. Keep
     * the two in sync if this rule ever changes.
     */
    public static function applyOccupyingContractScope($query): void
    {
        // A renewal cycle is a new contract on the SAME burial space as its
        // predecessor: the chain is one allocation unit, carried by its root.
        $query->whereNull('renewed_from_contract_id')->where(function ($q) {
            $q->whereNotIn('status', [
                Contract::STATUS_DRAFT,
                Contract::STATUS_CANCELLED,
                Contract::STATUS_FOR_PLOT_ASSIGNMENT,
            ])->orWhere(function ($q2) {
                $q2->where('status', Contract::STATUS_DRAFT)
                    ->whereNotNull('import_batch_id')
                    ->where('historical_occupancy_confirmed', true);
            });
        });
    }

    /**
     * SQL fragment: count of contracts on this plot row that count toward
     * occupancy. Correlated subquery, usable in selectRaw()/whereRaw().
     * String-based mirror of applyOccupyingContractScope() — see that
     * method's docblock for the historical-draft carve-out this includes.
     */
    public static function activeContractCountSql(): string
    {
        return '(SELECT COUNT(*) FROM contracts WHERE contracts.plot_id = plots.id'
            .' AND contracts.renewed_from_contract_id IS NULL AND ('
            .'contracts.status NOT IN (\''.Contract::STATUS_DRAFT.'\', \''
            .Contract::STATUS_CANCELLED.'\', \''.Contract::STATUS_FOR_PLOT_ASSIGNMENT.'\')'
            .' OR (contracts.status = \''.Contract::STATUS_DRAFT.'\' AND contracts.import_batch_id IS NOT NULL'
            .' AND contracts.historical_occupancy_confirmed = '.self::sqlTrue().')'
            .'))';
    }

    /**
     * Boolean literal portable across SQLite/MySQL/Postgres. PostgreSQL
     * does not implicitly cast an integer when comparing a boolean column.
     */
    private static function sqlTrue(): string
    {
        return 'TRUE';
    }

    /**
     * SQL fragment: count of `draft` imported contracts on this plot row
     * that count toward occupancy under the historical carve-out above —
     * the auditable "why" behind a full/occupied status that
     * activeContractCountSql() alone does not distinguish from an ordinary
     * approved/released contract. Used by summary() for transparency.
     */
    public static function historicallyConfirmedDraftCountSql(): string
    {
        return '(SELECT COUNT(*) FROM contracts WHERE contracts.plot_id = plots.id'
            .' AND contracts.status = \''.Contract::STATUS_DRAFT.'\' AND contracts.import_batch_id IS NOT NULL'
            .' AND contracts.historical_occupancy_confirmed = '.self::sqlTrue().')';
    }

    /**
     * SQL fragment: count of direct (contract-less) deceased records on this
     * plot row that count toward occupancy — each one is a real occupied
     * space, not merely a flag.
     *
     * Task 1, fourth follow-up session: mirrors the contract-side rule. A
     * MANUALLY created direct record (import_batch_id NULL — an authorized
     * Cemetery Admin user affirmatively recording a burial via DeceasedRecordController)
     * is unconditionally trusted. An IMPORTED standalone deceased row
     * (record_type: 'deceased_only') additionally requires
     * `historical_occupancy_confirmed` — an arbitrary imported name and
     * death date is not, by itself, proof of physical interment, exactly
     * like the contract-side rule. This does NOT affect which direct
     * deceased records are *listed* for a plot (directDeceasedCountSql()'s
     * callers are occupancy-only; display reads Plot::directDeceasedRecords()
     * directly, unfiltered) — an unconfirmed imported record is still shown,
     * just does not yet claim a capacity slot.
     */
    public static function directDeceasedCountSql(): string
    {
        return '(SELECT COUNT(*) FROM deceased_records WHERE deceased_records.plot_id = plots.id'
            .' AND deceased_records.contract_id IS NULL'
            .' AND (deceased_records.import_batch_id IS NULL OR deceased_records.historical_occupancy_confirmed = '.self::sqlTrue().'))';
    }

    /**
     * @deprecated kept only so any external caller using the old name still
     * resolves to the same (count, not boolean) subquery. Prefer
     * directDeceasedCountSql().
     */
    public static function hasDirectDeceasedSql(): string
    {
        return self::directDeceasedCountSql();
    }

    /**
     * SQL fragment: total used capacity (qualifying contracts + direct
     * deceased records) on this plot row.
     */
    public static function usedCapacitySql(): string
    {
        return '('.self::activeContractCountSql().' + '.self::directDeceasedCountSql().')';
    }

    /**
     * Filter a Plot query by computed occupancy status. Derived from live
     * contract relationships plus direct deceased records, never the cached
     * plots.status column.
     */
    public static function wherePlotStatus($query, string $status): void
    {
        $usedSql = self::usedCapacitySql();

        match ($status) {
            'available' => $query->whereRaw("{$usedSql} = 0"),
            'occupied' => $query->whereRaw("{$usedSql} > 0 AND {$usedSql} < plots.capacity"),
            'full' => $query->whereRaw("{$usedSql} >= plots.capacity"),
            default => null,
        };
    }

    /**
     * PHP-side computed status for one plot. Prefers already-loaded
     * relations (occupyingContractsWithDeceased / directDeceasedRecordsEagerLoad)
     * to avoid N+1 queries when called from a list response.
     */
    public static function computeStatus(Plot $plot): string
    {
        return self::statusFromUsedCapacity(self::usedCapacity($plot), (int) $plot->capacity);
    }

    /**
     * Used capacity for one plot (qualifying contracts + occupying direct
     * deceased records), preferring already-loaded relations to avoid N+1
     * queries.
     */
    public static function usedCapacity(Plot $plot): int
    {
        $contracts = $plot->relationLoaded('occupyingContractsWithDeceased')
            ? $plot->getRelation('occupyingContractsWithDeceased')
            : $plot->occupyingContracts()->select('id')->get();

        $directDeceasedCount = $plot->relationLoaded('directDeceasedRecordsEagerLoad')
            ? $plot->getRelation('directDeceasedRecordsEagerLoad')->filter(fn ($r) => self::directDeceasedRecordIsOccupying($r))->count()
            : $plot->directDeceasedRecords()->where(function ($q) {
                $q->whereNull('import_batch_id')->orWhere('historical_occupancy_confirmed', true);
            })->count();

        return $contracts->count() + $directDeceasedCount;
    }

    /**
     * True when a direct deceased record counts toward occupancy — see
     * directDeceasedCountSql()'s docblock for the rule.
     */
    private static function directDeceasedRecordIsOccupying(DeceasedRecord $record): bool
    {
        return $record->import_batch_id === null || (bool) $record->historical_occupancy_confirmed;
    }

    private static function statusFromUsedCapacity(int $used, int $capacity): string
    {
        if ($used === 0) {
            return 'available';
        }

        if ($used >= $capacity) {
            return 'full';
        }

        return 'occupied';
    }

    /**
     * Recompute and persist the cached plots.status column for one plot,
     * querying fresh (no reliance on eager-loaded relations, since this runs
     * from observers reacting to a Contract/DeceasedRecord write elsewhere).
     * Writes without re-firing Plot's own observer (withoutEvents) so
     * ContractObserver/DeceasedRecordObserver cannot recurse into PlotObserver.
     */
    public static function recomputeCachedStatus(Plot $plot): void
    {
        $occupyingCount = Contract::query()
            ->where('plot_id', $plot->id)
            ->tap(fn ($q) => self::applyOccupyingContractScope($q))
            ->count();

        $directDeceasedCount = DeceasedRecord::query()
            ->where('plot_id', $plot->id)
            ->whereNull('contract_id')
            ->where(function ($q) {
                $q->whereNull('import_batch_id')->orWhere('historical_occupancy_confirmed', true);
            })
            ->count();

        $status = self::statusFromUsedCapacity($occupyingCount + $directDeceasedCount, (int) $plot->capacity);

        if ($plot->status !== $status) {
            Plot::withoutEvents(fn () => $plot->update(['status' => $status]));
        }
    }

    /**
     * Structured occupancy summary for a single plot, for UI consumption
     * (Engineer relationship panel, Cemetery Admin/Admin tables). Distinguishes
     * physical/legal concepts per the business rules: a deceased person is
     * never double-counted when linked through both a contract and a direct
     * plot_id, and a held-but-not-yet-occupying contract (draft) is reported
     * separately from one that actually consumes a space.
     *
     * @return array{plot_id: string, deceased_count: int, qualifying_contract_count: int, historically_confirmed_draft_count: int, direct_deceased_count: int, occupying_direct_deceased_count: int, occupied_spaces: int, allocated_or_reserved_spaces: int, used_capacity: int, remaining_capacity: int, capacity: int, computed_status: string}
     */
    public static function summary(Plot $plot): array
    {
        $qualifyingContractCount = $plot->relationLoaded('occupyingContractsWithDeceased')
            ? $plot->getRelation('occupyingContractsWithDeceased')->count()
            : $plot->occupyingContracts()->count();

        // Auditable breakdown: how many of the qualifying contracts above are
        // only counted because of the historical-draft carve-out (an
        // imported contract still sitting in `draft`), as opposed to an ordinarily-advanced contract.
        $historicallyConfirmedDraftCount = Contract::query()
            ->where('plot_id', $plot->id)
            ->where('status', Contract::STATUS_DRAFT)
            ->whereNotNull('import_batch_id')
            ->where('historical_occupancy_confirmed', true)
            ->count();

        $heldContractCount = $plot->heldContracts()->count();

        // Total direct (contract-less) deceased records *associated* with
        // this plot, for display — includes an unconfirmed imported record,
        // which is still a real, legitimately linked association even
        // before it counts toward capacity (see occupyingDirectDeceasedCount
        // below for the capacity-counting subset).
        $directDeceasedRecords = $plot->relationLoaded('directDeceasedRecordsEagerLoad')
            ? $plot->getRelation('directDeceasedRecordsEagerLoad')
            : $plot->directDeceasedRecords()->get();
        $directDeceasedCount = $directDeceasedRecords->count();

        // The capacity-counting subset — manually created (import_batch_id
        // null) or explicitly confirmed. See
        // directDeceasedCountSql()'s docblock (Task 1, fourth follow-up
        // session).
        $occupyingDirectDeceasedCount = $directDeceasedRecords
            ->filter(fn ($r) => self::directDeceasedRecordIsOccupying($r))
            ->count();

        // Deceased linked through a qualifying contract, counted once each
        // regardless of whether deceased_records.plot_id also happens to be
        // set to this plot (it is kept in sync, not a second occupant).
        $contractLinkedDeceasedCount = DeceasedRecord::query()
            ->whereIn('contract_id', $plot->contracts()->pluck('id'))
            ->count();

        $capacity = (int) $plot->capacity;

        // used_capacity: one unit per qualifying contract (the allocation
        // unit, however many deceased ride on it) plus one unit per
        // occupying direct deceased record (each a real, unpapered physical
        // interment that has cleared the verification bar above).
        $usedCapacity = $qualifyingContractCount + $occupyingDirectDeceasedCount;

        return [
            'plot_id' => $plot->id,
            'deceased_count' => $contractLinkedDeceasedCount + $directDeceasedCount,
            'qualifying_contract_count' => $qualifyingContractCount,
            'historically_confirmed_draft_count' => $historicallyConfirmedDraftCount,
            'direct_deceased_count' => $directDeceasedCount,
            'occupying_direct_deceased_count' => $occupyingDirectDeceasedCount,
            'occupied_spaces' => $usedCapacity,
            'allocated_or_reserved_spaces' => max(0, $heldContractCount - $qualifyingContractCount),
            'used_capacity' => $usedCapacity,
            'remaining_capacity' => max(0, $capacity - $usedCapacity),
            'capacity' => $capacity,
            'computed_status' => self::statusFromUsedCapacity($usedCapacity, $capacity),
        ];
    }
}
