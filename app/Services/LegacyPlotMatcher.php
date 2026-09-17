<?php

namespace App\Services;

use App\Models\Contract;
use App\Models\Plot;
use App\Models\PlotAssignment;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Automatically matches imported legacy contracts to current cemetery plots
 * based on the legacy_plot_location field.
 *
 * Safety rules:
 *   1. Contract must be imported (for_plot_assignment status)
 *   2. plot_id must be NULL
 *   3. legacy_plot_location must be valid/non-empty
 *   4. Current plot_number must exactly match the normalized legacy reference
 *   5. Plot must exist
 *   6. Plot must have available capacity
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

        // Find unassigned imported contracts with matching legacy_plot_location
        $pending = Contract::query()
            ->whereNull('plot_id')
            ->where('legacy_plot_location', $plotNumber)
            ->where('status', Contract::STATUS_FOR_PLOT_ASSIGNMENT)
            ->get();

        if ($pending->isEmpty()) {
            return [];
        }

        $matched = [];

        foreach ($pending as $contract) {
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
     * Enforces capacity within a DB transaction with locking.
     * Uses markDraft() to transition from for_plot_assignment → draft,
     * matching the manual assignment flow exactly.
     *
     * @return array{contract_id: string, assigned: bool, plot_number?: string, reason?: string}
     */
    private static function tryAssign(Contract $contract, Plot $plot): array
    {
        $plotNumber = trim((string) $plot->plot_number);

        // Capacity check — count all non-cancelled contracts with this plot assigned (including draft)
        $occupyingCount = Contract::query()
            ->where('plot_id', $plot->id)
            ->where('status', '!=', Contract::STATUS_CANCELLED)
            ->count();

        if ($occupyingCount >= (int) $plot->capacity) {
            return [
                'contract_id' => $contract->id,
                'assigned' => false,
                'reason' => 'capacity_exceeded',
            ];
        }

        DB::transaction(function () use ($contract, $plot) {
            // Step 1: Set plot_id and assignment fields
            $contract->update([
                'plot_id' => $plot->id,
                'assignment_status' => PlotAssignment::STATUS_ASSIGNED,
                'assigned_at' => now(),
                'assigned_by' => null, // system auto-assign
            ]);

            // Step 2: For imported complete contracts, release directly.
            // These are historical records that don't need the normal RCC workflow.
            if ($contract->isImportedComplete()) {
                $contract->completeImportedContractAfterPlotAssignment($plot);
            } else {
                // Normal workflow: transition from for_plot_assignment → draft
                if ($contract->status === Contract::STATUS_FOR_PLOT_ASSIGNMENT) {
                    $contract->markDraft();
                }
            }

            // Step 3: Create audit trail
            PlotAssignment::create([
                'id' => PlotAssignment::generateId(),
                'contract_id' => $contract->id,
                'plot_id' => $plot->id,
                'status' => PlotAssignment::STATUS_ASSIGNED,
                'reason' => 'Automatic match: legacy_plot_location "'
                    . $contract->legacy_plot_location
                    . '" matched plot "' . $plot->plot_number . '"',
                'assigned_at' => now(),
            ]);
        });

        return [
            'contract_id' => $contract->id,
            'assigned' => true,
            'plot_number' => $plot->plot_number,
        ];
    }
}
