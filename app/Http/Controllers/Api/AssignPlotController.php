<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Contract;
use App\Models\Plot;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AssignPlotController extends Controller
{
    /**
     * Assign a plot to a contract.
     *
     * Sets assignment_status = 'assigned'. If the contract was in
     * for_plot_assignment status, it transitions to draft. Imported records
     * transition straight to released, since their legacy document is already
     * in effect and the workspace never offers Finalize for that cycle.
     *
     * Uses a DB transaction with a re-check of capacity inside the transaction
     * to prevent race conditions where two concurrent requests could exceed capacity.
     */
    public function assign(Request $request, string $id): JsonResponse
    {
        $contract = Contract::with(['client', 'deceasedRecord', 'plot', 'importBatch'])->find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        if ($contract->plot_id !== null) {
            return response()->json(['success' => false, 'error' => 'This contract already has a plot assigned.'], 422);
        }

        $data = $request->validate([
            'plot_id' => ['required', 'string', 'exists:plots,id'],
        ]);

        $user = $request->user();

        // Use a transaction with locking to prevent race conditions on capacity
        $result = DB::transaction(function () use ($contract, $data, $user) {
            // Re-fetch the contract inside the transaction to get fresh state
            $freshContract = Contract::lockForUpdate()->find($contract->id);

            if ($freshContract->plot_id !== null) {
                return ['success' => false, 'error' => 'This contract already has a plot assigned.', 'code' => 422];
            }

            // Locked, not a plain find(): every assignment path now locks the
            // plot row before re-checking capacity (Task 3, second follow-up
            // session) so two concurrent requests — this one and e.g. an
            // automatic match or a bulk reconciliation run — cannot both
            // pass the check for the same plot.
            $plot = Plot::query()->lockForUpdate()->find($data['plot_id']);

            if (! $plot) {
                return ['success' => false, 'error' => 'Plot not found.', 'code' => 404];
            }

            if ($plot->trashed()) {
                return ['success' => false, 'error' => 'Cannot assign a deleted plot.', 'code' => 422];
            }

            // Re-check capacity inside the transaction, under the one shared
            // rule every assignment path uses (contracts + direct deceased —
            // PlotMatchingService::seedOccupyingCounts()), to prevent race
            // conditions and to stop undercounting an existing direct
            // deceased record's claim on this plot.
            $occupyingCount = \App\Services\PlotMatchingService::seedOccupyingCounts([$plot->id])[$plot->id] ?? 0;

            if ($occupyingCount >= (int) $plot->capacity) {
                return ['success' => false, 'error' => "Plot #{$plot->plot_number} is already at full capacity.", 'code' => 422];
            }

            $freshContract->update([
                'plot_id' => $plot->id,
                'assignment_status' => Contract::ASSIGNMENT_ASSIGNED,
                'assigned_at' => now(),
                'assigned_by' => $user?->id,
            ]);

            // Imported contracts: assign the plot and transition directly to
            // released. The imported data represents a historically complete
            // contract — it does not need payment, generation, or approval.
            if ($freshContract->import_batch_id) {
                // Fill only missing derived fields from the assigned plot.
                if (! $freshContract->ordinance_period) {
                    $date = $freshContract->commencement_date ?? $freshContract->contract_date;
                    if ($date) {
                        $year = \Carbon\Carbon::parse($date)->year;
                        $ordinancePeriod = match (true) {
                            $year < 2002  => 'pre_2002',
                            $year <= 2013 => '2002_2013',
                            default       => '2013_present',
                        };
                        $freshContract->update(['ordinance_period' => $ordinancePeriod]);
                    }
                }

                if (! $freshContract->lot_type && $plot->lot_type) {
                    $lotType = $plot->lot_type === 'family' ? 'family' : 'individual';
                    $freshContract->update(['lot_type' => $lotType]);
                }

                // Transition straight to released — the imported contract is
                // historically complete. Parking it on 'approved' is a dead end:
                // releaseStage() reports 'historical' for this cycle, so no
                // Finalize button ever renders and the record is stuck on
                // approved (still counted as needs-action on the dashboard).
                if ($freshContract->canTransitionTo(Contract::STATUS_RELEASED)) {
                    $freshContract->markReleased();
                    $freshContract->refresh();
                }

                if ($freshContract->commencement_date && $freshContract->expiration_date) {
                    $freshContract->computeTermStatus();
                }
            } else {
                // Normal workflow: transition from for_plot_assignment to draft.
                if ($freshContract->status === Contract::STATUS_FOR_PLOT_ASSIGNMENT) {
                    $freshContract->markDraft();
                    $freshContract->refresh();
                }

                // Auto-derive rental/payment fields from the plot for contracts
                // that were created without plot details (new walk-in workflow).
                $lotType = $plot->lot_kind === 'family' ? 'family' : 'individual';

                if (! $freshContract->ordinance_period) {
                    $date = $freshContract->commencement_date ?? $freshContract->contract_date;
                    if ($date) {
                        $year = \Carbon\Carbon::parse($date)->year;
                        $ordinancePeriod = match (true) {
                            $year < 2002  => 'pre_2002',
                            $year <= 2013 => '2002_2013',
                            default       => '2013_present',
                        };
                        $freshContract->update(['ordinance_period' => $ordinancePeriod]);
                    }
                }

                if (! $freshContract->lot_type) {
                    $freshContract->update(['lot_type' => $lotType]);
                }

                if ((float) $freshContract->total_amount <= 0) {
                    $computed = \App\Services\RentalComputationService::computeLotPrice(
                        $lotType,
                        $plot->actual_width_m,
                        $plot->actual_length_m,
                    );
                    $freshContract->update([
                        'total_amount' => $computed['price'],
                    ]);
                }

                $freshContract->refreshPaymentTotals();

                if ($freshContract->commencement_date && $freshContract->expiration_date) {
                    $freshContract->computeTermStatus();
                }
            }

            return ['success' => true, 'contract_id' => $freshContract->id];
        });

        if (! $result['success']) {
            return response()->json(['success' => false, 'error' => $result['error']], $result['code'] ?? 422);
        }

        $contract = Contract::with(['client', 'deceasedRecord', 'plot', 'importBatch'])->find($result['contract_id']);

        ActivityLog::record(
            'ASSIGN_PLOT',
            'Contracts',
            "Assigned plot {$contract->plot->plot_number} to contract {$contract->contract_number}",
            $request,
        );

        return response()->json([
            'success' => true,
            'data' => $contract,
        ]);
    }

    /**
     * Unassign the current plot from a contract.
     *
     * Resets the assignment columns on the contract. If the contract was
     * auto-approved from for_plot_assignment, reverts its status.
     */
    public function unassign(Request $request, string $id): JsonResponse
    {
        $contract = Contract::with(['client', 'deceasedRecord', 'plot', 'importBatch'])->find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        if ($contract->plot_id === null) {
            return response()->json(['success' => false, 'error' => 'This contract has no plot to unassign.'], 422);
        }

        // A renewal cycle's plot mirrors its chain root; a root already
        // superseded by a newer cycle still carries the chain's one
        // allocation unit. Either way, unassigning here would strand
        // approvals/burial/successors with the plot gone from under them.
        if ($contract->isRenewalCycle() || $contract->hasActiveSuccessor()) {
            return response()->json([
                'success' => false,
                'error' => 'Cannot unassign the plot of a contract that is part of a renewal chain.',
            ], 422);
        }

        // Past payment on a current-workflow cycle: unassigning now would
        // strand its payment/approval history with no plot. Imports keep
        // today's behaviour — this is the "data correction" case for a
        // wrongly auto-matched legacy row.
        if (! $contract->isHistoricalImportCycle()
            && in_array($contract->status, [
                Contract::STATUS_PAID,
                Contract::STATUS_PENDING_APPROVAL,
                Contract::STATUS_APPROVED,
                Contract::STATUS_RELEASED,
            ], true)
        ) {
            return response()->json([
                'success' => false,
                'error' => 'This contract has already been paid — unassigning the plot now would strand its payment and approval history. Cancel the contract instead.',
            ], 422);
        }

        $oldPlotId = $contract->plot_id;
        $oldPlot = Plot::find($oldPlotId);

        // Determine the correct status to revert to.
        // If the contract was auto-released/auto-approved from
        // for_plot_assignment during assignment, or was auto-matched from
        // for_plot_assignment to draft, revert it back so it reappears in
        // the unassigned queue. Without STATUS_RELEASED here an imported
        // record released by assignment would stay 'released' with no plot.
        $shouldRevertToForPlotAssignment = in_array($contract->status, [
                Contract::STATUS_RELEASED,
                Contract::STATUS_APPROVED,
                Contract::STATUS_DRAFT,
                Contract::STATUS_RENTAL_COMPUTED,
            ], true)
            && $contract->assignment_status === Contract::ASSIGNMENT_ASSIGNED;

        $contract->update([
            'plot_id' => null,
            'assignment_status' => null,
            'assigned_at' => null,
            'assigned_by' => null,
            'verified_at' => null,
            'verified_by' => null,
            'status' => $shouldRevertToForPlotAssignment
                ? Contract::STATUS_FOR_PLOT_ASSIGNMENT
                : $contract->status,
        ]);

        ActivityLog::record(
            'UNASSIGN_PLOT',
            'Contracts',
            "Unassigned plot {$oldPlot?->plot_number} from contract {$contract->contract_number}",
            $request,
        );

        return response()->json([
            'success' => true,
            'data' => $contract->fresh(['client', 'deceasedRecord', 'importBatch']),
        ]);
    }
}