<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Contract;
use App\Models\DeceasedRecord;
use App\Services\PlotMatchingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Phase 6 of docs/automatic-plot-matching-implementation.md: bulk
 * reconciliation of EXISTING unassigned records (contracts imported before
 * their grave was plotted, and standalone historical deceased records)
 * against plots that may have been drawn since — without re-uploading the
 * original XLSX. Reuses PlotMatchingService's batch matchers exactly as
 * ImportController's preview/confirm pair does; this is not a second
 * matching engine.
 */
class ReconciliationController extends Controller
{
    /**
     * Read-only dry run over every pending record system-wide — no writes.
     */
    public function preview(Request $request): JsonResponse
    {
        return response()->json($this->run(dryRun: true));
    }

    /**
     * Same matching pass, persisted. Revalidates the actual database state
     * itself (each write re-checks capacity under a row lock inside its own
     * transaction — see PlotMatchingService::linkContractToPlot()) rather
     * than trusting a prior preview's snapshot. Idempotent: a record stops
     * being "pending" once matched, so running this twice in a row finds
     * nothing left to do the second time.
     */
    public function confirm(Request $request): JsonResponse
    {
        $result = $this->run(dryRun: false);

        ActivityLog::record(
            'RECONCILE_PLOT_MATCHES',
            'Contracts',
            sprintf(
                'Bulk reconciliation: %d contract(s) and %d standalone deceased record(s) linked to existing plots.',
                $result['summary']['matched_contracts'],
                $result['summary']['matched_deceased'],
            ),
            $request,
        );

        return response()->json($result);
    }

    /**
     * @return array{success: bool, summary: array<string, int>, rows: array<int, array<string, mixed>>}
     */
    private function run(bool $dryRun): array
    {
        $sharedCounts = [];

        $pendingContracts = Contract::query()
            ->whereNull('plot_id')
            ->where('status', Contract::STATUS_FOR_PLOT_ASSIGNMENT)
            ->whereNotNull('legacy_plot_location')
            ->get();

        $pendingStandaloneDeceased = DeceasedRecord::query()
            ->whereNull('plot_id')
            ->whereNull('contract_id')
            ->whereNotNull('legacy_plot_location')
            ->get();

        $contractResults = PlotMatchingService::matchPendingContractsBatch($pendingContracts, $dryRun, $sharedCounts);
        $deceasedResults = PlotMatchingService::matchStandaloneDeceasedRecordsBatch($pendingStandaloneDeceased, $dryRun, $sharedCounts);

        $summary = [
            'total_candidates' => count($contractResults) + count($deceasedResults),
            'matched_contracts' => 0,
            'matched_deceased' => 0,
            'unmatched' => 0,
            'ambiguous' => 0,
            'capacity_conflicts' => 0,
            'invalid_reference' => 0,
        ];

        $rows = [];

        foreach ($contractResults as $result) {
            $rows[] = [
                'record_type' => 'contract',
                'id' => $result['contract_id'],
                'original_lot_reference' => $result['legacy_plot_location'],
                'deceased_name' => $result['deceased_name'],
                'matched_plot_number' => $result['plot_number'] ?? null,
                'capacity' => $result['capacity'] ?? null,
                'current_capacity_used' => $result['used_capacity_before'] ?? null,
                'projected_capacity_used' => $result['used_capacity_after'] ?? null,
                'result' => $result['result'],
                'reason' => $result['reason'] ?? null,
            ];

            $this->tally($summary, $result['result'], 'matched_contracts');
        }

        foreach ($deceasedResults as $result) {
            $rows[] = [
                'record_type' => 'deceased_only',
                'id' => $result['deceased_record_id'],
                'original_lot_reference' => $result['legacy_plot_location'],
                'deceased_name' => $result['deceased_name'],
                'matched_plot_number' => $result['plot_number'] ?? null,
                'capacity' => $result['capacity'] ?? null,
                'current_capacity_used' => $result['used_capacity_before'] ?? null,
                'projected_capacity_used' => $result['used_capacity_after'] ?? null,
                'result' => $result['result'],
                'reason' => $result['reason'] ?? null,
            ];

            $this->tally($summary, $result['result'], 'matched_deceased');
        }

        return [
            'success' => true,
            'preview' => $dryRun,
            'summary' => $summary,
            'rows' => $rows,
        ];
    }

    /**
     * @param  array<string, int>  $summary
     */
    private function tally(array &$summary, string $result, string $matchedKey): void
    {
        match ($result) {
            'MATCHED' => $summary[$matchedKey]++,
            'UNMATCHED' => $summary['unmatched']++,
            'AMBIGUOUS' => $summary['ambiguous']++,
            'CAPACITY_EXCEEDED' => $summary['capacity_conflicts']++,
            'INVALID_REFERENCE' => $summary['invalid_reference']++,
            default => null,
        };
    }
}
