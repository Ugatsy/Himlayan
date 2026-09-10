<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Contract;
use App\Models\Plot;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class AssignPlotController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $query = Contract::with(['client', 'deceasedRecord'])
            ->whereNull('plot_id')
            ->orderByDesc('created_at');

        if ($search = $request->query('search')) {
            $query->where(function ($q) use ($search) {
                $q->where('contract_number', 'ilike', "%{$search}%")
                    ->orWhere('or_number', 'ilike', "%{$search}%")
                    ->orWhere('location', 'ilike', "%{$search}%")
                    ->orWhere('deceased_name_new', 'ilike', "%{$search}%")
                    ->orWhereHas('client', function ($cq) use ($search) {
                        $cq->where('full_name', 'ilike', "%{$search}%");
                    })
                    ->orWhereHas('deceasedRecord', function ($dq) use ($search) {
                        $dq->where('full_name', 'ilike', "%{$search}%");
                    });
            });
        }

        if ($status = $request->query('status')) {
            $query->where('status', $status);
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

    public function assign(Request $request, string $id): JsonResponse
    {
        $contract = Contract::find($id);

        if (! $contract) {
            return response()->json(['success' => false, 'error' => 'Contract not found'], 404);
        }

        if ($contract->plot_id !== null) {
            return response()->json(['success' => false, 'error' => 'This contract already has a plot assigned.'], 422);
        }

        $data = $request->validate([
            'plot_id' => ['required', 'string', 'exists:plots,id'],
        ]);

        $plot = Plot::find($data['plot_id']);

        if (! $plot) {
            return response()->json(['success' => false, 'error' => 'Plot not found.'], 404);
        }

        if ($plot->computed_status === 'full') {
            return response()->json(['success' => false, 'error' => "Plot #{$plot->plot_number} is already at full capacity."], 422);
        }

        if ($plot->trashed()) {
            return response()->json(['success' => false, 'error' => 'Cannot assign a deleted plot.'], 422);
        }

        $contract->update(['plot_id' => $plot->id]);

        // Transition status from for_plot_assignment to draft after plot is assigned
        if ($contract->status === Contract::STATUS_FOR_PLOT_ASSIGNMENT) {
            $contract->markDraft();
        }

        ActivityLog::record(
            'ASSIGN_PLOT',
            'Contracts',
            "Assigned plot {$plot->plot_number} to contract {$contract->contract_number}",
            $request,
        );

        return response()->json([
            'success' => true,
            'data' => $contract->load(['client', 'plot', 'deceasedRecord']),
        ]);
    }
}
