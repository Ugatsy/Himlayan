<?php

namespace App\Services;

use App\Models\Contract;
use App\Models\Burial;
use App\Models\DeceasedRecord;
use App\Models\Plot;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Automatically matches imported or plot-detached contracts to current cemetery plots
 * based on the legacy_plot_location field.
 *
 * Safety rules:
 *   1. Contract awaits its first plot, or was detached by plot deletion
 *   2. plot_id must be NULL
 *   3. legacy_plot_location must be valid/non-empty
 *   4. Current plot_number must exactly match the normalized legacy reference
 *   5. Plot must exist
 *   6. Plot must have available capacity
 *   7. The plot's number must be unique among active plots system-wide —
 *      shares PlotMatchingService's ambiguity policy (see
 *      docs/automatic-plot-matching-implementation.md §1.A); this is the one
 *      authoritative "is this safe to guess" rule, consulted by every
 *      automatic entry point (this class, ContractObserver::relinkByPlotNumber(),
 *      and PlotMatchingService's own block_id/cemetery_id trigger) so none of
 *      them can silently link a contract to the wrong one of two same-numbered
 *      plots.
 *
 * If any condition fails, the record is left for manual assignment.
 */
class LegacyPlotMatcher
{
    /**
     * Find and auto-assign imported contracts whose legacy_plot_location
     * matches the given plot's plot_number.
     *
     * @return array<int, array{contract_id: string, assigned: bool, plot_number?: string, reason?: string}>
     */
    public static function matchPendingContracts(Plot $plot): array
    {
        $plotNumber = trim((string) $plot->plot_number);

        if ($plotNumber === '') {
            return [];
        }

        // Do not match placeholder plot numbers
        $invalid = ['undefined', 'n/a', 'unknown', 'na', '-', 'none', 'n a'];
        if (in_array(strtolower($plotNumber), $invalid, true)) {
            return [];
        }

        // Match the same normalized reference in both creation orders.
        // An exact SQL comparison would miss lower-case/spaced XLSX values
        // only when the Engineer draws the plot after the import.
        $normalized = PlotMatchingService::normalizePlotNumber($plotNumber);
        $pending = Contract::query()
            ->awaitingPlotMatch()
            ->whereNotNull('legacy_plot_location')
            ->get()
            ->filter(fn (Contract $c) => PlotMatchingService::matchesReference($plot, $c->legacy_plot_location));

        if ($pending->isEmpty()) {
            return [];
        }

        // Refuse to guess when this number is not unique among active plots
        // system-wide (Case F — neither contracts nor deceased_records carry
        // a cemetery/block identifier of their own to disambiguate with).
        $normalized = PlotMatchingService::normalizePlotNumber($plot->plot_number);
        if (($plot->lot_view ?? $plot->lot_type) !== 'apartment' && $normalized !== null && PlotMatchingService::activePlotsSharingNumber($normalized)->count() > 1) {
            return $pending
                ->map(fn (Contract $c) => [
                    'contract_id' => $c->id,
                    'assigned' => false,
                    'reason' => 'ambiguous_plot_number',
                ])
                ->values()
                ->all();
        }

        $matched = [];

        foreach ($pending as $contract) {
            $reference = PlotMatchingService::normalizePlotNumber($contract->legacy_plot_location);
            if (PlotMatchingService::activePlotsSharingNumber($reference)->count() > 1) {
                $matched[] = ['contract_id' => $contract->id, 'assigned' => false, 'reason' => 'ambiguous_plot_number'];
                continue;
            }
            $result = self::tryAssign($contract, $plot);
            $matched[] = $result;
        }

        Log::info("LegacyPlotMatcher: matched " . count($matched) . " contract(s) to plot {$plotNumber}", [
            'plot_id' => $plot->id,
            'matched' => array_map(fn ($m) => $m['contract_id'], $matched),
        ]);

        return $matched;
    }

    /**
     * Attempt to assign a single contract to a plot.
     *
     * Enforces capacity inside a DB transaction, locking the plot row and
     * re-counting against PlotMatchingService::seedOccupyingCounts() (the
     * one shared capacity rule every assignment path now uses — Task 3,
     * second follow-up session) before writing, so two concurrent callers
     * targeting the same plot cannot both pass the check. Uses markDraft()
     * to transition from for_plot_assignment → draft, matching the manual
     * assignment flow exactly.
     *
     * @return array{contract_id: string, assigned: bool, plot_number?: string, reason?: string}
     */
    private static function tryAssign(Contract $contract, Plot $plot): array
    {
        $linked = DB::transaction(function () use ($contract, $plot): bool {
            $lockedPlot = Plot::query()->lockForUpdate()->find($plot->id);

            if (! $lockedPlot) {
                return false;
            }

            $freshContract = Contract::query()->awaitingPlotMatch()->lockForUpdate()->find($contract->id);
            if (! $freshContract
                || ! PlotMatchingService::matchesReference($lockedPlot, $freshContract->legacy_plot_location)) {
                return false;
            }
            $contract = $freshContract;

            $occupyingCount = PlotMatchingService::seedOccupyingCounts([$lockedPlot->id])[$lockedPlot->id] ?? 0;

            if ($occupyingCount >= (int) $lockedPlot->capacity || ! PlotMatchingService::hasStackCapacity($lockedPlot, $contract->legacy_plot_location)) {
                return false;
            }

            // Step 1: Set plot_id and assignment fields
            $contract->update([
                'plot_id' => $plot->id,
                'assignment_status' => Contract::ASSIGNMENT_ASSIGNED,
                'assigned_at' => now(),
                'assigned_by' => null, // system auto-assign
            ]);

            // Do NOT auto-release imported contracts. Plot assignment is a
            // data correction, not a lifecycle transition. The workspace
            // service evaluates actual data state without replaying history.
            if ($contract->status === Contract::STATUS_FOR_PLOT_ASSIGNMENT) {
                $contract->markDraft();
            }

            DeceasedRecord::query()->where('contract_id', $contract->id)
                ->whereNull('plot_id')->update(['plot_id' => $plot->id]);
            Burial::query()->where('contract_id', $contract->id)
                ->whereNull('plot_id')->update(['plot_id' => $plot->id]);

            return true;
        });

        if (! $linked) {
            return [
                'contract_id' => $contract->id,
                'assigned' => false,
                'reason' => 'capacity_exceeded',
            ];
        }

        return [
            'contract_id' => $contract->id,
            'assigned' => true,
            'plot_number' => $plot->plot_number,
        ];
    }
}
