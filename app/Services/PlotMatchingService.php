<?php

namespace App\Services;

use App\Models\Contract;
use App\Models\Burial;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use App\Events\PlotWorkspaceChanged;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Additive, more capable sibling of LegacyPlotMatcher (see
 * docs/automatic-plot-matching-implementation.md §0.3-0.4 for why this does
 * not replace it). LegacyPlotMatcher stays the engine behind plot_number
 * changes, with its 23 pinned tests untouched; this service is the new entry
 * point for triggers that previously did no matching at all (block_id /
 * cemetery_id changes — see PlotController::persistPlotUpdate()), and for
 * import/reconciliation (Phase 5/6), which both need the inverse direction:
 * given many pending contracts/deceased records, find each one's plot,
 * batched to avoid a query per row.
 *
 * The ambiguity rule is the one authoritative policy, shared by every
 * automatic entry point (this service, LegacyPlotMatcher,
 * ContractObserver::relinkByPlotNumber()): refuse to link when the plot's
 * normalized number is not unique among active plots system-wide, since
 * neither contracts nor deceased_records carry a cemetery/block identifier
 * of their own to disambiguate with (Case F in the brief — "require
 * sufficient information, do not guess").
 *
 * The single-plot methods' output rows share LegacyPlotMatcher's shape
 * (contract_id, assigned, plot_number?, reason?) so PlotController can merge
 * both matchers' results into one `auto_matched` array without the caller
 * needing to know which matcher produced which row. The batch methods return
 * a richer row shape tailored to the import preview UI (see
 * matchPendingContractsBatch()'s docblock) — new call sites, no existing
 * consumer to stay compatible with.
 */
class PlotMatchingService
{
    /**
     * Placeholder values that must never be treated as a real lot reference.
     * Mirrors LegacyPlotMatcher's list so the two matchers agree.
     */
    private const INVALID_PLOT_NUMBERS = ['undefined', 'n/a', 'unknown', 'na', '-', 'none', 'n a'];

    /**
     * Normalize a lot reference for comparison: trims, collapses whitespace
     * around hyphens and elsewhere, and uppercases. Deliberately does NOT
     * strip leading zeros or other significant characters — "A-01" and
     * "A-001" stay distinct unless a cemetery numbering convention says
     * otherwise (brief §7.2).
     */
    public static function normalizePlotNumber(?string $raw): ?string
    {
        $value = trim((string) $raw);

        if ($value === '') {
            return null;
        }

        $value = preg_replace('/\s*-\s*/', '-', $value);
        $value = preg_replace('/\s+/', ' ', $value);

        return mb_strtoupper($value);
    }

    public static function isInvalidPlaceholder(string $normalized): bool
    {
        return in_array(mb_strtolower($normalized), self::INVALID_PLOT_NUMBERS, true);
    }

    /** Exact apartment stack references share their structure's plot_id. */
    public static function referenceNumbers(Plot $plot): array
    {
        $numbers = [$plot->plot_number];
        if (($plot->lot_view ?? $plot->lot_type) === 'apartment') {
            foreach ($plot->stacks as $stack) {
                $numbers[] = $stack->space_number;
            }
        }

        return array_values(array_unique(array_filter(
            array_map(self::normalizePlotNumber(...), $numbers), fn (?string $number): bool => $number !== null,
        )));
    }

    public static function matchesReference(Plot $plot, ?string $reference): bool
    {
        return in_array(self::normalizePlotNumber($reference), self::referenceNumbers($plot), true);
    }

    public static function stackForReference(Plot $plot, ?string $reference): ?\App\Models\ApartmentStack
    {
        if (($plot->lot_view ?? $plot->lot_type) !== 'apartment') {
            return null;
        }

        return $plot->stacks->first(fn ($stack) => self::normalizePlotNumber($stack->space_number) === self::normalizePlotNumber($reference));
    }

    public static function stackUsedCapacity(Plot $plot, \App\Models\ApartmentStack $stack): int
    {
        $reference = self::normalizePlotNumber($stack->space_number);
        $contracts = $plot->contracts()->where('status', '!=', Contract::STATUS_CANCELLED)->get()
            ->filter(fn (Contract $contract) => self::normalizePlotNumber($contract->legacy_plot_location ?? $contract->space_number) === $reference)->count();
        $direct = $plot->directDeceasedRecords()->get()
            ->filter(fn (DeceasedRecord $record) => self::normalizePlotNumber($record->legacy_plot_location) === $reference)->count();

        return max($stack->occupiedCount(), $contracts + $direct);
    }

    public static function hasStackCapacity(Plot $plot, ?string $reference): bool
    {
        $stack = self::stackForReference($plot, $reference);

        return $stack === null || self::stackUsedCapacity($plot, $stack) < $stack->capacity;
    }

    /**
     * Active (non-soft-deleted) plots whose normalized plot_number matches.
     * Done in PHP after a narrow fetch rather than in SQL, since normalization
     * is not stored — acceptable at cemetery scale; revisit if this ever
     * needs to run over tens of thousands of plots per call.
     */
    public static function activePlotsSharingNumber(string $normalizedNumber): Collection
    {
        return Plot::query()
            ->with('stacks')
            ->select(['id', 'plot_number', 'lot_view', 'lot_type'])
            ->get()
            ->filter(fn (Plot $p) => self::matchesReference($p, $normalizedNumber))
            ->values();
    }

    /**
     * Every active plot, grouped by normalized plot_number, in one query.
     * The batch methods use this instead of calling activePlotsSharingNumber()
     * per row, which would be one query per candidate.
     *
     * @return array<string, Collection<int, Plot>>
     */
    private static function activePlotsGroupedByNumber(): array
    {
        $grouped = [];

        foreach (Plot::query()->with('stacks')->select(['id', 'plot_number', 'capacity', 'lot_view', 'lot_type'])->get() as $plot) {
            $normalized = self::normalizePlotNumber($plot->plot_number);

            if ($normalized === null || self::isInvalidPlaceholder($normalized)) {
                continue;
            }

            foreach (self::referenceNumbers($plot) as $reference) {
                $grouped[$reference] ??= collect();
                $grouped[$reference]->push($plot);
            }
        }

        return $grouped;
    }

    /** Reconcile an edited standalone Tomb/Lot reference using the existing matcher. */
    public static function syncStandaloneReference(DeceasedRecord $record): array
    {
        return DB::transaction(function () use ($record): array {
            $record->refresh();
            if ($record->contract_id !== null) {
                return [];
            }

            $oldPlotId = $record->plot_id;
            $plot = $oldPlotId === null ? null : Plot::find($oldPlotId);
            $reference = self::normalizePlotNumber($record->legacy_plot_location);
            if ($plot && $reference !== null && self::matchesReference($plot, $reference)) {
                return [];
            }

            if ($oldPlotId !== null) {
                $record->update(['plot_id' => null]);
            }
            $results = self::matchStandaloneDeceasedRecordsBatch(collect([$record]));
            $record->refresh();
            if ($oldPlotId !== null && $oldPlotId !== $record->plot_id) {
                $results[0]['unlinked'] = true;
            }

            $affectedIds = array_unique(array_filter([$oldPlotId, $record->plot_id]));
            DB::afterCommit(function () use ($affectedIds): void {
                foreach (Plot::whereIn('id', $affectedIds)->get() as $affected) {
                    event(PlotWorkspaceChanged::forPlot($affected, PlotWorkspaceChanged::UPDATED));
                }
            });

            return $results;
        });
    }

    /** Records with an explicit lot reference must no longer occupy a differently numbered plot. */
    public static function syncStandaloneReferencesForPlot(Plot $plot): array
    {
        $results = [];
        foreach ($plot->directDeceasedRecords()->whereNotNull('legacy_plot_location')->get() as $record) {
            $results = array_merge($results, self::syncStandaloneReference($record));
        }

        return $results;
    }

    // ── Single-plot direction (Engineer save trigger) ──────────────────────

    /**
     * Find and link eligible unassigned, imported contracts whose
     * legacy_plot_location matches this plot's number, refusing to guess
     * when the number is not unique system-wide.
     *
     * @return array<int, array{contract_id: string, assigned: bool, plot_number?: string, reason?: string}>
     */
    public static function matchContractsForPlot(Plot $plot): array
    {
        $normalized = self::normalizePlotNumber($plot->plot_number);

        if ($normalized === null || self::isInvalidPlaceholder($normalized)) {
            return [];
        }

        $candidates = Contract::query()
            ->awaitingPlotMatch()
            ->whereNotNull('legacy_plot_location')
            ->get()
            ->filter(fn (Contract $c) => self::matchesReference($plot, $c->legacy_plot_location));

        if ($candidates->isEmpty()) {
            return [];
        }

        if (($plot->lot_view ?? $plot->lot_type) !== 'apartment' && self::activePlotsSharingNumber($normalized)->count() > 1) {
            return $candidates
                ->map(fn (Contract $c) => [
                    'contract_id' => $c->id,
                    'assigned' => false,
                    'reason' => 'ambiguous_plot_number',
                ])
                ->values()
                ->all();
        }

        return $candidates
            ->map(fn (Contract $c) => self::tryLinkContract($c, $plot))
            ->values()
            ->all();
    }

    /**
     * @return array{contract_id: string, assigned: bool, plot_number?: string, reason?: string}
     */
    private static function tryLinkContract(Contract $contract, Plot $plot): array
    {
        if (self::activePlotsSharingNumber(self::normalizePlotNumber($contract->legacy_plot_location))->count() > 1) {
            return ['contract_id' => $contract->id, 'assigned' => false, 'reason' => 'ambiguous_plot_number'];
        }
        // Uses the same combined (contracts + direct deceased) capacity gate
        // as the batch matchers — see seedOccupyingCounts()'s docblock
        // (Task 2: one entry point must not bypass another's capacity rule).
        $occupyingCount = self::seedOccupyingCounts([$plot->id])[$plot->id] ?? 0;

        if ($occupyingCount >= (int) $plot->capacity) {
            return [
                'contract_id' => $contract->id,
                'assigned' => false,
                'reason' => 'capacity_exceeded',
            ];
        }

        if (! self::linkContractToPlot($contract, $plot, $failureReason)) {
            // Lost a race to a concurrent writer between the count above and
            // the locked re-check inside linkContractToPlot().
            return [
                'contract_id' => $contract->id,
                'assigned' => false,
                'reason' => $failureReason,
            ];
        }

        return [
            'contract_id' => $contract->id,
            'assigned' => true,
            'plot_number' => $plot->plot_number,
        ];
    }

    /**
     * Find and link eligible unassigned, standalone (contract-less)
     * historical deceased records whose legacy_plot_location matches this
     * plot's number — the deceased-centric sibling of matchContractsForPlot()
     * for the Engineer save-trigger direction (Task 3).
     *
     * @return array<int, array{deceased_record_id: string, assigned: bool, plot_number?: string, reason?: string}>
     */
    public static function matchStandaloneDeceasedForPlot(Plot $plot): array
    {
        $normalized = self::normalizePlotNumber($plot->plot_number);

        if ($normalized === null || self::isInvalidPlaceholder($normalized)) {
            return [];
        }

        $candidates = DeceasedRecord::query()
            ->whereNull('plot_id')
            ->whereNull('contract_id')
            ->whereNotNull('legacy_plot_location')
            ->get()
            ->filter(fn (DeceasedRecord $r) => self::matchesReference($plot, $r->legacy_plot_location));

        if ($candidates->isEmpty()) {
            return [];
        }

        if (($plot->lot_view ?? $plot->lot_type) !== 'apartment' && self::activePlotsSharingNumber($normalized)->count() > 1) {
            return $candidates
                ->map(fn (DeceasedRecord $r) => [
                    'deceased_record_id' => $r->id,
                    'assigned' => false,
                    'reason' => 'ambiguous_plot_number',
                ])
                ->values()
                ->all();
        }

        return $candidates
            ->map(fn (DeceasedRecord $r) => self::tryLinkStandaloneDeceased($r, $plot))
            ->values()
            ->all();
    }

    /**
     * @return array{deceased_record_id: string, assigned: bool, plot_number?: string, reason?: string}
     */
    private static function tryLinkStandaloneDeceased(DeceasedRecord $record, Plot $plot): array
    {
        if (self::activePlotsSharingNumber(self::normalizePlotNumber($record->legacy_plot_location))->count() > 1) {
            return ['deceased_record_id' => $record->id, 'assigned' => false, 'reason' => 'ambiguous_plot_number'];
        }
        $occupyingCount = self::seedOccupyingCounts([$plot->id])[$plot->id] ?? 0;

        if ($occupyingCount >= (int) $plot->capacity) {
            return [
                'deceased_record_id' => $record->id,
                'assigned' => false,
                'reason' => 'capacity_exceeded',
            ];
        }

        if (! self::linkStandaloneDeceasedToPlot($record, $plot, $failureReason)) {
            return [
                'deceased_record_id' => $record->id,
                'assigned' => false,
                'reason' => $failureReason,
            ];
        }

        return [
            'deceased_record_id' => $record->id,
            'assigned' => true,
            'plot_number' => $plot->plot_number,
        ];
    }

    /**
     * The actual write: assigns the contract to the plot and keeps its
     * deceased records' effective plot consistent, without any
     * lifecycle/approval side effects.
     *
     * Re-verifies capacity itself, under a lock on the plot row, before
     * writing — the caller's own check (against a plain, unlocked count) is
     * only an optimization to avoid writing work that would obviously fail;
     * this is the actual safety boundary against two concurrent requests
     * (e.g. a running import and a bulk reconciliation, or two reconciliation
     * requests) both targeting the same plot. Returns false, writing
     * nothing, if that re-check fails — see Task 2/6 in
     * docs/automatic-plot-matching-implementation.md. Assignment and legacy
     * matching also acquire the plot lock. The source row is locked and
     * revalidated here so an already assigned or edited record cannot be
     * overwritten using a stale batch snapshot.
     */
    private static function linkContractToPlot(Contract $contract, Plot $plot, ?string &$failureReason = null): bool
    {
        $failureReason = 'capacity_exceeded';

        return DB::transaction(function () use ($contract, $plot, &$failureReason): bool {
            $lockedPlot = Plot::query()->lockForUpdate()->find($plot->id);

            if (! $lockedPlot) {
                $failureReason = 'plot_no_longer_available';
                return false;
            }

            $freshContract = Contract::query()->awaitingPlotMatch()->lockForUpdate()->find($contract->id);
            if (! $freshContract
                || ! self::matchesReference($lockedPlot, $freshContract->legacy_plot_location)) {
                $failureReason = 'record_no_longer_pending';
                return false;
            }
            $contract = $freshContract;

            $occupyingCount = self::seedOccupyingCounts([$lockedPlot->id])[$lockedPlot->id] ?? 0;

            if ($occupyingCount >= (int) $lockedPlot->capacity || ! self::hasStackCapacity($lockedPlot, $contract->legacy_plot_location)) {
                return false;
            }

            $contract->update([
                'plot_id' => $plot->id,
                'assignment_status' => Contract::ASSIGNMENT_ASSIGNED,
                'assigned_at' => now(),
                'assigned_by' => null,
            ]);

            // Never auto-release: plot assignment is a data correction, not a
            // lifecycle transition (mirrors LegacyPlotMatcher::tryAssign()).
            if ($contract->status === Contract::STATUS_FOR_PLOT_ASSIGNMENT) {
                $contract->markDraft();
            }

            // Keep the "effective plot resolves through contract or direct
            // link" policy DeceasedRecordController already applies on
            // manual CRUD consistent for the automated paths too — only
            // where it is not already (deliberately) set to something else.
            DeceasedRecord::query()
                ->where('contract_id', $contract->id)
                ->whereNull('plot_id')
                ->update(['plot_id' => $plot->id]);
            Burial::query()->where('contract_id', $contract->id)
                ->whereNull('plot_id')->update(['plot_id' => $plot->id]);

            if ($contract->commencement_date && $contract->expiration_date) {
                $contract->computeTermStatus();
            }

            return true;
        });
    }

    /**
     * The actual write for a standalone deceased record — see
     * linkContractToPlot()'s docblock for the locking rationale.
     */
    private static function linkStandaloneDeceasedToPlot(DeceasedRecord $record, Plot $plot, ?string &$failureReason = null): bool
    {
        $failureReason = 'capacity_exceeded';

        return DB::transaction(function () use ($record, $plot, &$failureReason): bool {
            $lockedPlot = Plot::query()->lockForUpdate()->find($plot->id);

            if (! $lockedPlot) {
                $failureReason = 'plot_no_longer_available';
                return false;
            }

            $freshRecord = DeceasedRecord::query()->lockForUpdate()->find($record->id);
            if (! $freshRecord || $freshRecord->plot_id !== null || $freshRecord->contract_id !== null
                || ! self::matchesReference($lockedPlot, $freshRecord->legacy_plot_location)) {
                $failureReason = 'record_no_longer_pending';
                return false;
            }
            $record = $freshRecord;

            $occupyingCount = self::seedOccupyingCounts([$lockedPlot->id])[$lockedPlot->id] ?? 0;

            if ($occupyingCount >= (int) $lockedPlot->capacity || ! self::hasStackCapacity($lockedPlot, $record->legacy_plot_location)) {
                return false;
            }

            $record->update(['plot_id' => $plot->id]);

            return true;
        });
    }

    // ── Shared capacity ledger (Task 2: mixed contract/deceased imports) ───

    /**
     * Seed a running occupancy counter for the given plot ids from REAL
     * database state — qualifying-for-the-capacity-gate contracts (any
     * status except cancelled, the same conservative "don't over-book a
     * pending draft either" standard) PLUS existing direct deceased
     * records. Both record types draw from one counter so a contract row
     * and a standalone-deceased row in the same import that target the
     * same plot cannot both be classified eligible when only one slot
     * remains — see docs/automatic-plot-matching-implementation.md Task 2.
     *
     * Public (not just used internally) so every other assignment path —
     * LegacyPlotMatcher::tryAssign(), AssignPlotController::assign(),
     * ContractObserver::relinkByPlotNumber() — reuses this exact capacity
     * rule instead of each maintaining its own, narrower count (Task 3,
     * second follow-up session: "do not create a second matching/capacity
     * engine").
     *
     * @param  array<int, string>  $plotIds
     * @return array<string, int>
     */
    public static function seedOccupyingCounts(array $plotIds): array
    {
        if ($plotIds === []) {
            return [];
        }

        $contractCounts = Contract::query()
            ->whereIn('plot_id', $plotIds)
            ->where('status', '!=', Contract::STATUS_CANCELLED)
            // a renewal cycle shares its predecessor's slot
            ->whereNull('renewed_from_contract_id')
            ->selectRaw('plot_id, count(*) as c')
            ->groupBy('plot_id')
            ->pluck('c', 'plot_id')
            ->all();

        $directCounts = DeceasedRecord::query()
            ->whereIn('plot_id', $plotIds)
            ->whereNull('contract_id')
            ->selectRaw('plot_id, count(*) as c')
            ->groupBy('plot_id')
            ->pluck('c', 'plot_id')
            ->all();

        $counts = [];
        foreach ($plotIds as $plotId) {
            $counts[$plotId] = ($contractCounts[$plotId] ?? 0) + ($directCounts[$plotId] ?? 0);
        }

        return $counts;
    }

    /**
     * Seed (or extend) a shared counter in place for exactly the unique
     * (non-ambiguous) candidate plots named by $plotsByNumber, skipping any
     * plot id already present — so calling this a second time with a
     * different row set (e.g. the deceased batch run right after the
     * contract batch, sharing the caller's counter) only queries for plots
     * the first call never touched.
     *
     * @param  array<string, Collection<int, Plot>>  $plotsByNumber
     * @param  array<string, int>  $occupyingCounts
     */
    private static function extendSharedCounts(array $plotsByNumber, array &$occupyingCounts): void
    {
        $toSeed = [];

        foreach ($plotsByNumber as $plots) {
            if ($plots->count() !== 1) {
                continue;
            }

            $plotId = $plots->first()->id;

            if (! array_key_exists($plotId, $occupyingCounts)) {
                $toSeed[] = $plotId;
            }
        }

        if ($toSeed !== []) {
            $occupyingCounts += self::seedOccupyingCounts($toSeed);
        }
    }

    // ── Batch, contract-centric direction (import / reconciliation) ────────

    /**
     * Match many pending, unassigned contracts against existing plots in one
     * pass — one query for all candidate plots, one for their current
     * occupancy, then an in-memory loop, so an N-row import costs O(1)
     * queries for preview. Confirmation adds per-record locked rechecks and
     * writes. Used by ImportController (newly-inserted
     * contracts from this batch) and the future bulk-reconciliation endpoint
     * (all pending contracts system-wide, when $contracts is omitted).
     *
     * $dryRun computes the same classification and projected capacity
     * without writing anything — the import preview's contract, and why
     * `assigned` means "would be assigned" rather than "was assigned" in
     * that mode. Capacity bookkeeping during a dry run is still simulated in
     * memory across rows, so two rows in the same preview that target the
     * same capacity-1 plot correctly show one MATCHED and one
     * CAPACITY_EXCEEDED rather than both claiming the slot.
     *
     * $sharedCounts: pass the SAME array (by reference) into both this
     * method and matchStandaloneDeceasedRecordsBatch() when processing one
     * mixed import/reconciliation batch, so a contract row and a
     * standalone-deceased row targeting the same plot share one running
     * tally instead of each seeing "0 used" independently (Task 2). Omit it
     * (the default) for an isolated call — a fresh local counter is used and
     * discarded, exactly as before.
     *
     * @param  Collection<int, Contract>|null  $contracts  Defaults to every
     *     pending (plot_id null, status for_plot_assignment, legacy_plot_location
     *     set) contract system-wide.
     * @param  array<string, int>  $sharedCounts  Pass the same array variable
     *     into both batch methods to share it; omit for an isolated call,
     *     which uses (and discards) a fresh local counter.
     * @return array<int, array{
     *     contract_id: string,
     *     legacy_plot_location: ?string,
     *     deceased_name: ?string,
     *     result: string,
     *     assigned: bool,
     *     plot_id?: string,
     *     plot_number?: string,
     *     capacity?: int,
     *     used_capacity_before?: int,
     *     used_capacity_after?: int,
     *     reason?: string,
     * }>
     */
    public static function matchPendingContractsBatch(
        ?Collection $contracts = null,
        bool $dryRun = false,
        array &$sharedCounts = [],
    ): array {
        $contracts ??= Contract::query()
            ->awaitingPlotMatch()
            ->whereNotNull('legacy_plot_location')
            ->get();

        if ($contracts->isEmpty()) {
            return [];
        }

        $plotsByNumber = self::activePlotsGroupedByNumber();

        self::extendSharedCounts($plotsByNumber, $sharedCounts);

        $results = [];

        foreach ($contracts as $contract) {
            $results[] = self::matchOneContractBatched($contract, $plotsByNumber, $sharedCounts, $dryRun);
        }

        return $results;
    }

    /**
     * @param  array<string, Collection<int, Plot>>  $plotsByNumber
     * @param  array<string, int>  $occupyingCounts  Mutated as rows are
     *     (simulated or actually) linked, keyed by plot id.
     */
    private static function matchOneContractBatched(
        Contract $contract,
        array $plotsByNumber,
        array &$occupyingCounts,
        bool $dryRun,
    ): array {
        $row = [
            'contract_id' => $contract->id,
            'legacy_plot_location' => $contract->legacy_plot_location,
            'deceased_name' => $contract->deceased_name_new,
        ];

        $normalized = self::normalizePlotNumber($contract->legacy_plot_location);

        if ($normalized === null || self::isInvalidPlaceholder($normalized)) {
            return $row + ['result' => 'INVALID_REFERENCE', 'assigned' => false, 'reason' => 'invalid_reference'];
        }

        $candidates = $plotsByNumber[$normalized] ?? collect();

        if ($candidates->isEmpty()) {
            return $row + ['result' => 'UNMATCHED', 'assigned' => false, 'reason' => 'unmatched'];
        }

        if ($candidates->count() > 1) {
            return $row + ['result' => 'AMBIGUOUS', 'assigned' => false, 'reason' => 'ambiguous_plot_number'];
        }

        $plot = $candidates->first();
        $capacity = (int) $plot->capacity;
        $before = $occupyingCounts[$plot->id] ?? 0;
        $stack = self::stackForReference($plot, $normalized);
        $stackKey = $stack ? 'stack:'.$stack->id : null;
        if ($stackKey !== null && ! array_key_exists($stackKey, $occupyingCounts)) {
            $occupyingCounts[$stackKey] = self::stackUsedCapacity($plot, $stack);
        }
        $stackFull = $stack !== null && $occupyingCounts[$stackKey] >= $stack->capacity;

        if ($before >= $capacity || $stackFull) {
            return $row + [
                'result' => 'CAPACITY_EXCEEDED',
                'assigned' => false,
                'reason' => 'capacity_exceeded',
                'plot_id' => $plot->id,
                'plot_number' => $plot->plot_number,
                'capacity' => $capacity,
                'used_capacity_before' => $before,
                'used_capacity_after' => $before,
            ];
        }

        if (! $dryRun && ! self::linkContractToPlot($contract, $plot, $failureReason)) {
            $actual = self::seedOccupyingCounts([$plot->id])[$plot->id] ?? 0;
            $occupyingCounts[$plot->id] = $actual;

            return $row + [
                'result' => $failureReason === 'capacity_exceeded' ? 'CAPACITY_EXCEEDED' : 'UNMATCHED',
                'assigned' => false,
                'reason' => $failureReason,
                'plot_id' => $plot->id,
                'plot_number' => $plot->plot_number,
                'capacity' => $capacity,
                'used_capacity_before' => $actual,
                'used_capacity_after' => $actual,
            ];
        }

        $occupyingCounts[$plot->id] = $before + 1;
        if ($stackKey !== null) {
            $occupyingCounts[$stackKey]++;
        }

        return $row + [
            'result' => 'MATCHED',
            'assigned' => true,
            'plot_id' => $plot->id,
            'plot_number' => $plot->plot_number,
            'capacity' => $capacity,
            'used_capacity_before' => $before,
            'used_capacity_after' => $before + 1,
        ];
    }

    // ── Batch, deceased-centric direction (standalone historical records) ──

    /**
     * Mirrors matchPendingContractsBatch() for standalone (contract-less)
     * deceased records — deceased_records.plot_id IS NULL, contract_id IS
     * NULL, legacy_plot_location IS NOT NULL. Never matches by name alone;
     * a record with no legacy_plot_location is not a valid candidate and is
     * not included by the default query.
     *
     * $sharedCounts: see matchPendingContractsBatch()'s docblock — pass the
     * same array into both methods when processing one mixed batch (Task 2).
     *
     * @param  Collection<int, DeceasedRecord>|null  $records
     * @param  array<string, int>  $sharedCounts
     * @return array<int, array{
     *     deceased_record_id: string,
     *     legacy_plot_location: ?string,
     *     deceased_name: ?string,
     *     result: string,
     *     assigned: bool,
     *     plot_id?: string,
     *     plot_number?: string,
     *     capacity?: int,
     *     used_capacity_before?: int,
     *     used_capacity_after?: int,
     *     reason?: string,
     * }>
     */
    public static function matchStandaloneDeceasedRecordsBatch(
        ?Collection $records = null,
        bool $dryRun = false,
        array &$sharedCounts = [],
    ): array {
        $records ??= DeceasedRecord::query()
            ->whereNull('plot_id')
            ->whereNull('contract_id')
            ->whereNotNull('legacy_plot_location')
            ->get();

        if ($records->isEmpty()) {
            return [];
        }

        $plotsByNumber = self::activePlotsGroupedByNumber();

        self::extendSharedCounts($plotsByNumber, $sharedCounts);

        $results = [];

        foreach ($records as $record) {
            $results[] = self::matchOneDeceasedRecordBatched($record, $plotsByNumber, $sharedCounts, $dryRun);
        }

        return $results;
    }

    /**
     * @param  array<string, Collection<int, Plot>>  $plotsByNumber
     * @param  array<string, int>  $occupyingCounts
     */
    private static function matchOneDeceasedRecordBatched(
        DeceasedRecord $record,
        array $plotsByNumber,
        array &$occupyingCounts,
        bool $dryRun,
    ): array {
        $row = [
            'deceased_record_id' => $record->id,
            'legacy_plot_location' => $record->legacy_plot_location,
            'deceased_name' => $record->full_name,
        ];

        $normalized = self::normalizePlotNumber($record->legacy_plot_location);

        if ($normalized === null || self::isInvalidPlaceholder($normalized)) {
            return $row + ['result' => 'INVALID_REFERENCE', 'assigned' => false, 'reason' => 'invalid_reference'];
        }

        $candidates = $plotsByNumber[$normalized] ?? collect();

        if ($candidates->isEmpty()) {
            return $row + ['result' => 'UNMATCHED', 'assigned' => false, 'reason' => 'unmatched'];
        }

        if ($candidates->count() > 1) {
            return $row + ['result' => 'AMBIGUOUS', 'assigned' => false, 'reason' => 'ambiguous_plot_number'];
        }

        $plot = $candidates->first();
        $capacity = (int) $plot->capacity;
        $before = $occupyingCounts[$plot->id] ?? 0;
        $stack = self::stackForReference($plot, $normalized);
        $stackKey = $stack ? 'stack:'.$stack->id : null;
        if ($stackKey !== null && ! array_key_exists($stackKey, $occupyingCounts)) {
            $occupyingCounts[$stackKey] = self::stackUsedCapacity($plot, $stack);
        }
        $stackFull = $stack !== null && $occupyingCounts[$stackKey] >= $stack->capacity;

        if ($before >= $capacity || $stackFull) {
            return $row + [
                'result' => 'CAPACITY_EXCEEDED',
                'assigned' => false,
                'reason' => 'capacity_exceeded',
                'plot_id' => $plot->id,
                'plot_number' => $plot->plot_number,
                'capacity' => $capacity,
                'used_capacity_before' => $before,
                'used_capacity_after' => $before,
            ];
        }

        if (! $dryRun && ! self::linkStandaloneDeceasedToPlot($record, $plot, $failureReason)) {
            $actual = self::seedOccupyingCounts([$plot->id])[$plot->id] ?? 0;
            $occupyingCounts[$plot->id] = $actual;

            return $row + [
                'result' => $failureReason === 'capacity_exceeded' ? 'CAPACITY_EXCEEDED' : 'UNMATCHED',
                'assigned' => false,
                'reason' => $failureReason,
                'plot_id' => $plot->id,
                'plot_number' => $plot->plot_number,
                'capacity' => $capacity,
                'used_capacity_before' => $actual,
                'used_capacity_after' => $actual,
            ];
        }

        $occupyingCounts[$plot->id] = $before + 1;
        if ($stackKey !== null) {
            $occupyingCounts[$stackKey]++;
        }

        return $row + [
            'result' => 'MATCHED',
            'assigned' => true,
            'plot_id' => $plot->id,
            'plot_number' => $plot->plot_number,
            'capacity' => $capacity,
            'used_capacity_before' => $before,
            'used_capacity_after' => $before + 1,
        ];
    }
}
