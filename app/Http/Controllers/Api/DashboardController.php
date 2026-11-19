<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Burial;
use App\Models\Contract;
use App\Models\Inquiry;
use App\Models\Payment;
use App\Models\Plot;
use Illuminate\Http\JsonResponse;

/**
 * Legacy shared dashboard payload.
 *
 * Superseded by the role-separated endpoints:
 *   GET /api/admin/dashboard  (role:super_admin)
 *   GET /api/cemetery-admin/dashboard    (role:cemetery_admin)
 *
 * Retained only so existing consumers do not 404 mid-deploy. The route now
 * carries an explicit `role:super_admin,cemetery_admin` gate. Previously it was gated by
 * `feature_for_role:dashboard` alone, which resolved to
 * Setting::get('role.{role}.dashboard', '1') — a fail-open default that is
 * unseeded and unwritable for the engineer role, so any engineer session
 * could read organisation-wide revenue and raw audit rows. Do not add
 * consumers here; use the role-specific endpoints.
 */
class DashboardController extends Controller
{
    public function show(): JsonResponse
    {
        $totalPlots = Plot::count();
        // Compute occupancy from live contract relationships, not the cached plots.status column.
        $availablePlots = Plot::whereAvailable()->count();
        $occupiedPlots = Plot::whereOccupied()->count();
        $fullPlots = Plot::whereFull()->count();
        $totalRevenue = (float) Payment::sum('amount');

        $occupancyRate = $totalPlots > 0
            ? (int) round((($occupiedPlots + $fullPlots) / $totalPlots) * 100)
            : 0;

        return response()->json([
            'success' => true,
            'data' => [
                'totalPlots' => $totalPlots,
                'availablePlots' => $availablePlots,
                'occupiedPlots' => $occupiedPlots,
                'fullPlots' => $fullPlots,
                'occupancyRate' => $occupancyRate,
                'totalRevenue' => $totalRevenue,
                'pendingInquiries' => Inquiry::where('status', 'pending')->count(),
                'activeContracts' => Contract::whereNotIn('status', ['draft', 'cancelled'])->count(),
                'completedBurials' => Burial::where('burial_status', 'completed')->count(),
                'scheduledBurials' => Burial::where('burial_status', 'scheduled')->count(),
                'recentActivity' => \App\Models\ActivityLog::orderByDesc('created_at')->limit(10)->get(),
            ],
        ]);
    }
}
