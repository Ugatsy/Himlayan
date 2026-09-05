<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Burial;
use App\Models\Contract;
use App\Models\Inquiry;
use App\Models\Payment;
use App\Models\Plot;
use Illuminate\Http\JsonResponse;

class DashboardController extends Controller
{
    public function show(): JsonResponse
    {
        $totalPlots = Plot::count();
        // Compute occupancy from live contract relationships, not the cached plots.status column.
        $availablePlots = Plot::whereDoesntHave('occupyingContracts')->count();
        $occupiedPlots = Plot::whereHas('occupyingContracts', function ($q) {
            $q->whereRaw(
                '(SELECT COUNT(*) FROM contracts WHERE contracts.plot_id = plots.id AND contracts.status NOT IN (?, ?)) < plots.capacity',
                [Contract::STATUS_DRAFT, Contract::STATUS_CANCELLED]
            );
        })->count();
        $totalRevenue = (float) Payment::sum('amount');

        $occupancyRate = $totalPlots > 0
            ? (int) round(($occupiedPlots / $totalPlots) * 100)
            : 0;

        return response()->json([
            'success' => true,
            'data' => [
                'totalPlots' => $totalPlots,
                'availablePlots' => $availablePlots,
                'occupiedPlots' => $occupiedPlots,
                'occupancyRate' => $occupancyRate,
                'totalRevenue' => $totalRevenue,
                'pendingInquiries' => Inquiry::where('status', 'pending')->count(),
                'activeContracts' => Contract::whereNotIn('status', ['draft', 'cancelled'])->count(),
                'completedBurials' => Burial::where('burial_status', 'completed')->count(),
                'scheduledBurials' => Burial::where('burial_status', 'scheduled')->count(),
                'recentActivity' => ActivityLog::orderByDesc('created_at')->limit(10)->get(),
            ],
        ]);
    }
}
