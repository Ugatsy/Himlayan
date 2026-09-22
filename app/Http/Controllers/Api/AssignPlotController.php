<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Contract;
use App\Models\Plot;
use App\Models\PlotAssignment;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AssignPlotController extends Controller
{
    /**
     * List contracts for the plot-assignment management page.
     *
     * Supports:
     *   - assignment_status filter (unassigned | assigned | verified)
     *   - search across contract #, location, deceased name, client name, import batch
     *   - import_batch_id filter
     *   - legacy_location filter (has_value | blank | undefined)
     */
    public function index(Request $request): JsonResponse
    {
        $query = Contract::with(['client', 'deceasedRecord', 'plot', 'importBatch'])
            ->orderByDesc('created_at');

        // Assignment status filter
        if ($status = $request->query('assignment_status')) {
            if ($status === 'unassigned') {
                $query->whereNull('assignment_status')
                    ->whereNull('plot_id');
            } else {
                $query->where('assignment_status', $status);
            }
        } else {
            // Default: show only unassigned (no assignment_status OR plot_id is null)
            $query->where(function ($q) {
                $q->whereNull('assignment_status')
                    ->orWhereNull('plot_id');
            });
        }

        // Import batch filter
        if ($batchId = $request->query('import_batch_id')) {
            $query->where('import_batch_id', $batchId);
        }

        // Legacy location filter
        if ($locFilter = $request->query('legacy_location')) {
            match ($locFilter) {
                'has_value' => $query->whereNotNull('legacy_plot_location')->where('legacy_plot_location', '!=', ''),
                'blank' => $query->where(function ($q) {
                    $q->whereNull('legacy_plot_location')->orWhere('legacy_plot_location', '');
                }),
                default => null,
            };
        }

        // Search
        if ($search = $request->query('search')) {
            $query->where(function ($q) use ($search) {
                $q->where('contract_number', 'ilike', "%{$search}%")
                    ->orWhere('or_number', 'ilike', "%{$search}%")
                    ->orWhere('location', 'ilike', "%{$search}%")
                    ->orWhere('legacy_plot_location', 'ilike', "%{$search}%")
                    ->orWhere('deceased_name_new', 'ilike', "%{$search}%")
                    ->orWhereHas('client', function ($cq) use ($search) {
                        $cq->where('full_name', 'ilike', "%{$search}%");
                    })
                    ->orWhereHas('deceasedRecord', function ($dq) use ($search) {
                        $dq->where('full_name', 'ilike', "%{$search}%");
                    })
                    ->orWhereHas('importBatch', function ($iq) use ($search) {
                        $iq->where('source_file', 'ilike', "%{$search}%");
                    });
            });
        }

        $contracts = $query->paginate($request->query('per_page', 25));

        return response()->json([
            'success' => true,
            'data' => $contracts->items(),
            'meta' => [
                'current_page' => $contracts->currentPage(),
                'last_page' => $contracts->lastPage(),
                'per_page' => $contracts->perPage(),
                'total' => $contracts->total(),
            ],
        ]);
    }

    /**
     * Assign a plot to a contract.
     *
     * Creates a PlotAssignment history record and sets assignment_status = 'assigned'.
     * If the contract was in for_plot_assignment status, it transitions to draft.
     * For imported records with complete data, it further transitions to rental_computed.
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
            'reason' => ['nullable', 'string', 'max:255'],
        ]);

        $user = $request->user();

        // Use a transaction with locking to prevent race conditions on capacity
        $result = DB::transaction(function () use ($contract, $data, $user) {
            // Re-fetch the contract inside the transaction to get fresh state
            $freshContract = Contract::lockForUpdate()->find($contract->id);

            if ($freshContract->plot_id !== null) {
                return ['success' => false, 'error' => 'This contract already has a plot assigned.', 'code' => 422];
            }

            $plot = Plot::find($data['plot_id']);

            if (! $plot) {
                return ['success' => false, 'error' => 'Plot not found.', 'code' => 404];
            }

            if ($plot->trashed()) {
                return ['success' => false, 'error' => 'Cannot assign a deleted plot.', 'code' => 422];
            }

            // Re-check capacity inside the transaction to prevent race conditions
            // Count all non-cancelled contracts with this plot assigned (including draft)
            $occupyingCount = Contract::query()
                ->where('plot_id', $plot->id)
                ->where('status', '!=', Contract::STATUS_CANCELLED)
                ->count();

            if ($occupyingCount >= (int) $plot->capacity) {
                return ['success' => false, 'error' => "Plot #{$plot->plot_number} is already at full capacity.", 'code' => 422];
            }

            $freshContract->update([
                'plot_id' => $plot->id,
                'assignment_status' => PlotAssignment::STATUS_ASSIGNED,
                'assigned_at' => now(),
                'assigned_by' => $user?->id,
            ]);

            // Imported contracts: assign the plot and transition directly to
            // approved. The imported data represents a historically complete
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

                // Transition to approved — the imported contract is historically
                // complete and only needs release.
                if ($freshContract->canTransitionTo(Contract::STATUS_APPROVED)) {
                    $freshContract->markApproved();
                    $freshContract->refresh();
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

            // Record assignment history
            PlotAssignment::create([
                'id' => PlotAssignment::generateId(),
                'contract_id' => $freshContract->id,
                'plot_id' => $plot->id,
                'status' => PlotAssignment::STATUS_ASSIGNED,
                'reason' => $data['reason'] ?? null,
                'assigned_by' => $user?->id,
                'assigned_at' => now(),
            ]);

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
     * Verify that a contract's current plot assignment is physically correct.
     */
    public function verify(Request $request, string $id): JsonResponse
    {
        $contract = Contract::with(['client', 'deceasedRecord', 'plot', 'importBatch'])->find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        if ($contract->plot_id === null) {
            return response()->json(['success' => false, 'error' => 'This contract has no plot assigned to verify.'], 422);
        }

        if ($contract->assignment_status === PlotAssignment::STATUS_VERIFIED) {
            return response()->json(['success' => false, 'error' => 'This assignment is already verified.'], 422);
        }

        $user = $request->user();

        $contract->update([
            'assignment_status' => PlotAssignment::STATUS_VERIFIED,
            'verified_at' => now(),
            'verified_by' => $user?->id,
        ]);

        // Update the latest plot_assignment record for this contract
        PlotAssignment::where('contract_id', $contract->id)
            ->where('plot_id', $contract->plot_id)
            ->whereNull('unassigned_at')
            ->latest('assigned_at')
            ->update([
                'status' => PlotAssignment::STATUS_VERIFIED,
                'verified_at' => now(),
                'verified_by' => $user?->id,
            ]);

        ActivityLog::record(
            'VERIFY_PLOT_ASSIGNMENT',
            'Contracts',
            "Verified plot assignment for contract {$contract->contract_number}",
            $request,
        );

        return response()->json([
            'success' => true,
            'data' => $contract->fresh(['client', 'plot', 'deceasedRecord', 'importBatch']),
        ]);
    }

    /**
     * Unassign the current plot from a contract.
     *
     * Preserves the old assignment in history and resets the contract.
     * If the contract was auto-approved from for_plot_assignment, reverts status.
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

        $data = $request->validate([
            'reason' => ['nullable', 'string', 'max:255'],
        ]);

        $oldPlotId = $contract->plot_id;
        $oldPlot = Plot::find($oldPlotId);

        $user = $request->user();

        // Close the active assignment history record
        PlotAssignment::where('contract_id', $contract->id)
            ->where('plot_id', $oldPlotId)
            ->whereNull('unassigned_at')
            ->latest('assigned_at')
            ->update([
                'status' => PlotAssignment::STATUS_UNASSIGNED,
                'unassigned_by' => $user?->id,
                'unassigned_at' => now(),
            ]);

        // Create an unassign history record
        PlotAssignment::create([
            'id' => PlotAssignment::generateId(),
            'contract_id' => $contract->id,
            'plot_id' => $oldPlotId,
            'status' => PlotAssignment::STATUS_UNASSIGNED,
            'reason' => $data['reason'] ?? null,
            'unassigned_by' => $user?->id,
            'unassigned_at' => now(),
        ]);

        // Determine the correct status to revert to.
        // If the contract was auto-approved from for_plot_assignment during assignment,
        // or was auto-matched from for_plot_assignment to draft, revert it back
        // so it reappears in the unassigned queue.
        $shouldRevertToForPlotAssignment = in_array($contract->status, [
                Contract::STATUS_APPROVED,
                Contract::STATUS_DRAFT,
                Contract::STATUS_RENTAL_COMPUTED,
            ], true)
            && $contract->assignment_status === PlotAssignment::STATUS_ASSIGNED;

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

    /**
     * Get the assignment history for a specific contract.
     */
    public function history(string $id): JsonResponse
    {
        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        $assignments = PlotAssignment::with(['plot', 'assignedByUser', 'unassignedByUser', 'verifiedByUser'])
            ->where('contract_id', $id)
            ->orderByDesc('created_at')
            ->get();

        return response()->json([
            'success' => true,
            'data' => $assignments,
        ]);
    }

    /**
     * Get assignment statistics for the management dashboard.
     *
     * Returns counts by assignment_status and import-batch-level breakdowns.
     */
    public function stats(Request $request): JsonResponse
    {
        $baseQuery = Contract::query();

        // Optional import_batch_id filter
        if ($batchId = $request->query('import_batch_id')) {
            $baseQuery->where('import_batch_id', $batchId);
        }

        $total = (clone $baseQuery)->count();

        $unassigned = (clone $baseQuery)
            ->whereNull('assignment_status')
            ->whereNull('plot_id')
            ->count();

        $assigned = (clone $baseQuery)
            ->where('assignment_status', PlotAssignment::STATUS_ASSIGNED)
            ->count();

        $verified = (clone $baseQuery)
            ->where('assignment_status', PlotAssignment::STATUS_VERIFIED)
            ->count();

        // Import batch breakdown
        $batches = \App\Models\ImportBatch::withCount([
            'contracts as unassigned_count' => function ($q) {
                $q->whereNull('assignment_status')->whereNull('plot_id');
            },
            'contracts as assigned_count' => function ($q) {
                $q->where('assignment_status', PlotAssignment::STATUS_ASSIGNED);
            },
            'contracts as verified_count' => function ($q) {
                $q->where('assignment_status', PlotAssignment::STATUS_VERIFIED);
            },
        ])->orderByDesc('created_at')->get();

        return response()->json([
            'success' => true,
            'data' => [
                'total' => $total,
                'unassigned' => $unassigned,
                'assigned' => $assigned,
                'verified' => $verified,
                'batches' => $batches,
            ],
        ]);
    }
}
